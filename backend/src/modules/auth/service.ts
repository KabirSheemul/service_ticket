import crypto from "node:crypto";

import bcrypt from "bcryptjs";
import type { FastifyReply, FastifyRequest } from "fastify";

import { writeAudit } from "../../lib/audit.js";
import { db } from "../../lib/db.js";
import { fail } from "../../lib/errors.js";
import { can, permissions, type Role } from "../../lib/rbac.js";

import {
  clearLoginFailures,
  isLoginRateLimited,
  recordLoginFailure,
} from "./rate-limit.js";
import type { ChangePasswordBody, LoginBody, SessionPayload } from "./schemas.js";

export const SESSION_COOKIE = "st_session";
const SESSION_MAX_AGE_SEC = 12 * 60 * 60;

const GENERIC_LOGIN_MESSAGE = "Invalid username or password";

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) {
      out[trimmed] = "";
      continue;
    }
    const name = trimmed.slice(0, eq);
    const value = trimmed.slice(eq + 1);
    out[name] = decodeURIComponent(value);
  }
  return out;
}

export function sessionTokenFromRequest(request: FastifyRequest): string | undefined {
  const cookies = parseCookies(request.headers.cookie);
  const token = cookies[SESSION_COOKIE];
  return token === "" ? undefined : token;
}

export function hashSessionToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function sessionExpiresAt(): Date {
  return new Date(Date.now() + SESSION_MAX_AGE_SEC * 1000);
}

function buildPermissions(role: Role): string[] {
  return permissions.filter((permission) => can(role, permission));
}

export function toSessionPayload(
  user: {
    id: string;
    username: string;
    fullName: string;
    role: string;
  },
  shop: { id: string; name: string },
): SessionPayload {
  return {
    user: {
      id: user.id,
      username: user.username,
      fullName: user.fullName,
      role: user.role,
    },
    shop: { id: shop.id, name: shop.name },
    permissions: buildPermissions(user.role as Role),
  };
}

export async function loadSessionFromRequest(
  request: FastifyRequest,
): Promise<SessionPayload | null> {
  const token = sessionTokenFromRequest(request);
  if (!token) return null;
  const tokenHash = hashSessionToken(token);
  const now = new Date();
  const row = await db.session.findFirst({
    where: {
      tokenHash,
      revokedAt: null,
      expiresAt: { gt: now },
      user: {
        isActive: true,
        deletedAt: null,
      },
    },
    include: {
      user: { include: { shop: true } },
    },
  });
  if (!row) return null;
  return toSessionPayload(row.user, row.user.shop);
}

function cookieFlags(): string {
  const secure =
    process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `HttpOnly; SameSite=Lax; Path=/${secure}`;
}

export function setSessionCookie(reply: FastifyReply, token: string): void {
  reply.header(
    "Set-Cookie",
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; Max-Age=${SESSION_MAX_AGE_SEC}; ${cookieFlags()}`,
  );
}

export function clearSessionCookie(reply: FastifyReply): void {
  reply.header(
    "Set-Cookie",
    `${SESSION_COOKIE}=; Max-Age=0; ${cookieFlags()}`,
  );
}

function rejectLogin(): never {
  fail("UNAUTHORIZED", GENERIC_LOGIN_MESSAGE, 401);
}

export async function login(
  request: FastifyRequest,
  reply: FastifyReply,
  body: LoginBody,
): Promise<SessionPayload> {
  const username = body.username.trim();
  if (isLoginRateLimited(username)) {
    rejectLogin();
  }

  const user = await db.user.findFirst({
    where: { username, deletedAt: null },
    include: { shop: true },
  });

  const validUser =
    user &&
    user.isActive &&
    (await bcrypt.compare(body.password, user.passwordHash));

  if (!validUser) {
    recordLoginFailure(username);
    rejectLogin();
  }

  clearLoginFailures(username);

  const rawToken = crypto.randomBytes(32).toString("base64url");
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = sessionExpiresAt();
  const userAgent =
    typeof request.headers["user-agent"] === "string"
      ? request.headers["user-agent"]
      : undefined;
  const ip =
    typeof request.ip === "string" && request.ip.length > 0
      ? request.ip
      : undefined;

  await db.$transaction(async (tx) => {
    await tx.session.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt,
        userAgent,
        ip,
      },
    });
    await writeAudit(tx, {
      shopId: user.shopId,
      actorUserId: user.id,
      action: "USER_LOGIN",
      entityType: "user",
      entityId: user.id,
    });
  });

  setSessionCookie(reply, rawToken);
  return toSessionPayload(user, user.shop);
}

export async function logout(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  const token = sessionTokenFromRequest(request);
  if (token) {
    const tokenHash = hashSessionToken(token);
    await db.session.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
  clearSessionCookie(reply);
}

export async function changePassword(
  session: SessionPayload,
  body: ChangePasswordBody,
): Promise<void> {
  const user = await db.user.findUniqueOrThrow({
    where: { id: session.user.id },
  });

  if (!(await bcrypt.compare(body.oldPassword, user.passwordHash))) {
    fail("UNAUTHORIZED", GENERIC_LOGIN_MESSAGE, 401);
  }

  const passwordHash = await bcrypt.hash(body.newPassword, 10);

  await db.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: { passwordHash },
    });
    await writeAudit(tx, {
      shopId: user.shopId,
      actorUserId: user.id,
      action: "USER_PASSWORD_CHANGED",
      entityType: "user",
      entityId: user.id,
    });
  });
}