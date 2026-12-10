import "./env";

import crypto from "node:crypto";

import type { FastifyInstance } from "fastify";
import Fastify from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { db } from "../../src/lib/db";
import { AppError } from "../../src/lib/errors";
import { hashPassword, requireCan } from "../../src/lib/auth";
import authRoutes from "../../src/routes/auth/routes";

const GENERIC = "Invalid username or password";

type ErrorBody = { error: { code: string; message: string } };
type SessionBody = {
  user: {
    id: string;
    username: string;
    fullName: string;
    role: string;
    passwordHash?: string;
  };
  shop: { id: string; name: string };
  permissions: string[];
};

function cookieHeader(headers: Record<string, unknown>): string {
  const raw = headers["set-cookie"];
  if (Array.isArray(raw)) return raw.join("\n");
  return typeof raw === "string" ? raw : "";
}

function sessionToken(header: string): string | undefined {
  const match = /(?:^|\n)st_session=([^;\n]*)/.exec(header);
  if (!match || match[1] === "") return undefined;
  return decodeURIComponent(match[1]);
}

function tokenHash(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

describe("auth session", () => {
  const suffix = crypto.randomBytes(4).toString("hex");
  const ownerPassword = "owner-secret-1";
  const changePassword = "change-secret-1";
  const changedPassword = "change-secret-2";
  const techPassword = "tech-secret-1";
  const inactivePassword = "inactive-secret-1";
  const deletedPassword = "deleted-secret-1";
  const ratePassword = "rate-secret-1";
  let shopId = "";
  let app: FastifyInstance;

  beforeAll(async () => {
    app = Fastify();
    app.setErrorHandler((error, _request, reply) => {
      if (error instanceof AppError) {
        return reply.status(error.status).send({
          error: {
            code: error.code,
            message: error.message,
            details: error.details,
          },
        });
      }
      return reply.status(500).send({
        error: { code: "BAD_STATE", message: "Internal server error" },
      });
    });
    await app.register(authRoutes);
    app.get("/_test/accounts", async () => {
      await requireCan("accounts.view");
      return { ok: true };
    });

    const shop = await db.shop.create({
      data: { name: `ST-003 ${suffix}` },
    });
    shopId = shop.id;
    const users = [
      ["own", "Ada Owner", "OWNER", ownerPassword, true, null],
      ["pwd", "Password User", "OWNER", changePassword, true, null],
      ["tech", "Tech One", "TECHNICIAN", techPassword, true, null],
      ["off", "Inactive User", "FRONT_DESK", inactivePassword, false, null],
      ["gone", "Deleted User", "FRONT_DESK", deletedPassword, true, new Date()],
      ["rate", "Rate User", "FRONT_DESK", ratePassword, true, null],
    ] as const;
    for (const [name, fullName, role, password, isActive, deletedAt] of users) {
      await db.user.create({
        data: {
          shopId,
          username: `${name}-${suffix}`,
          fullName,
          role,
          isActive,
          deletedAt,
          passwordHash: await hashPassword(password),
        },
      });
    }
  }, 60_000);

  afterAll(async () => {
    if (shopId) {
      await db.auditEvent.deleteMany({ where: { shopId } });
      await db.session.deleteMany({ where: { user: { shopId } } });
      await db.user.deleteMany({ where: { shopId } });
      await db.shop.delete({ where: { id: shopId } }).catch(() => undefined);
    }
    if (app) await app.close();
    await db.$disconnect();
  });

  async function login(username: string, password: string) {
    return app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { username, password },
    });
  }

  it("lets an owner log in with a hashed session and a login audit", async () => {
    const username = `own-${suffix}`;
    const response = await login(username, ownerPassword);
    expect(response.statusCode).toBe(200);
    const header = cookieHeader(response.headers);
    const token = sessionToken(header);
    expect(token).toBeTruthy();
    expect(header).toMatch(/HttpOnly/i);
    expect(header).toMatch(/SameSite=Lax/i);
    expect(header).toMatch(/Path=\//);
    expect(header).toMatch(/Max-Age=43200/);
    if (process.env.NODE_ENV === "production") {
      expect(header).toMatch(/Secure/i);
    } else {
      expect(header).not.toMatch(/Secure/i);
    }

    const body = response.json() as SessionBody;
    expect(body.user).toMatchObject({
      username,
      fullName: "Ada Owner",
      role: "OWNER",
    });
    expect(body.user.passwordHash).toBeUndefined();
    expect(body.shop.name).toBe(`ST-003 ${suffix}`);
    expect(body.permissions).toContain("dashboard.view");
    expect(body.permissions).toContain("accounts.view");

    const row = await db.session.findUniqueOrThrow({
      where: { tokenHash: tokenHash(token!) },
    });
    expect(row.tokenHash).not.toBe(token);
    expect(await db.session.findFirst({ where: { tokenHash: token! } })).toBeNull();
    const ttl = row.expiresAt.getTime() - Date.now();
    expect(ttl).toBeGreaterThan(11 * 60 * 60 * 1000);
    expect(ttl).toBeLessThan(13 * 60 * 60 * 1000);

    const audits = await db.auditEvent.findMany({
      where: { shopId, action: "USER_LOGIN", actorUserId: body.user.id },
    });
    expect(audits.length).toBeGreaterThan(0);
    expect(JSON.stringify(audits)).not.toContain(ownerPassword);
  });

  it("rejects an unknown user and a wrong password without a cookie", async () => {
    for (const attempt of [
      { username: `missing-${suffix}`, password: ownerPassword },
      { username: `own-${suffix}`, password: "not-the-password" },
    ]) {
      const response = await login(attempt.username, attempt.password);
      expect(response.statusCode).toBe(401);
      const body = response.json() as ErrorBody;
      expect(body.error.code).toBe("UNAUTHORIZED");
      expect(body.error.message).toBe(GENERIC);
      expect(sessionToken(cookieHeader(response.headers))).toBeUndefined();
    }
  });

  it("rejects inserted deactivated and deleted users", async () => {
    for (const attempt of [
      { username: `off-${suffix}`, password: inactivePassword },
      { username: `gone-${suffix}`, password: deletedPassword },
    ]) {
      const response = await login(attempt.username, attempt.password);
      expect(response.statusCode).toBe(401);
      const body = response.json() as ErrorBody;
      expect(body.error.code).toBe("UNAUTHORIZED");
      expect(body.error.message).toBe(GENERIC);
      expect(sessionToken(cookieHeader(response.headers))).toBeUndefined();
    }
    const users = await db.user.findMany({
      where: { shopId, username: { in: [`off-${suffix}`, `gone-${suffix}`] } },
      include: { sessions: true },
    });
    expect(users).toHaveLength(2);
    expect(users.every((user) => user.sessions.length === 0)).toBe(true);
  });

  it("treats logout and expiry as logged out", async () => {
    const first = await login(`own-${suffix}`, ownerPassword);
    const token = sessionToken(cookieHeader(first.headers));
    expect(token).toBeTruthy();

    const logout = await app.inject({
      method: "POST",
      url: "/api/auth/logout",
      headers: { cookie: `st_session=${token}` },
    });
    expect(logout.statusCode).toBe(200);
    expect(logout.json()).toEqual({ ok: true });
    const cleared = cookieHeader(logout.headers);
    expect(cleared).toMatch(/st_session=/);
    expect(cleared).toMatch(/Max-Age=0/i);
    const row = await db.session.findUniqueOrThrow({
      where: { tokenHash: tokenHash(token!) },
    });
    expect(row.revokedAt).not.toBeNull();

    const afterLogout = await app.inject({
      method: "GET",
      url: "/api/auth/session",
      headers: { cookie: `st_session=${token}` },
    });
    expect(afterLogout.statusCode).toBe(401);
    expect((afterLogout.json() as ErrorBody).error).toMatchObject({
      code: "UNAUTHORIZED",
      message: "Authentication required",
    });

    const second = await login(`tech-${suffix}`, techPassword);
    const techToken = sessionToken(cookieHeader(second.headers));
    await db.session.update({
      where: { tokenHash: tokenHash(techToken!) },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const expired = await app.inject({
      method: "GET",
      url: "/api/auth/session",
      headers: { cookie: `st_session=${techToken}` },
    });
    expect(expired.statusCode).toBe(401);
    expect((expired.json() as ErrorBody).error.message).toBe("Authentication required");
  });

  it("changes the password and writes an audit row without the password", async () => {
    const username = `pwd-${suffix}`;
    const signedIn = await login(username, changePassword);
    const token = sessionToken(cookieHeader(signedIn.headers));
    const response = await app.inject({
      method: "POST",
      url: "/api/auth/password",
      headers: { cookie: `st_session=${token}` },
      payload: { oldPassword: changePassword, newPassword: changedPassword },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ ok: true });

    const user = await db.user.findFirstOrThrow({
      where: { shopId, username },
    });
    const audits = await db.auditEvent.findMany({
      where: { shopId, action: "USER_PASSWORD_CHANGED", actorUserId: user.id },
    });
    expect(audits.length).toBeGreaterThan(0);
    const serialized = JSON.stringify(audits);
    expect(serialized).not.toContain(changePassword);
    expect(serialized).not.toContain(changedPassword);

    const oldLogin = await login(username, changePassword);
    expect(oldLogin.statusCode).toBe(401);
    expect(sessionToken(cookieHeader(oldLogin.headers))).toBeUndefined();
    const newLogin = await login(username, changedPassword);
    expect(newLogin.statusCode).toBe(200);
  });

  it("hides accounts.view from a technician session", async () => {
    const response = await login(`tech-${suffix}`, techPassword);
    expect(response.statusCode).toBe(200);
    const body = response.json() as SessionBody;
    expect(body.permissions).not.toContain("accounts.view");
    expect(body.permissions).toContain("dashboard.view");
    const token = sessionToken(cookieHeader(response.headers));

    const denied = await app.inject({
      method: "GET",
      url: "/_test/accounts",
      headers: { cookie: `st_session=${token}` },
    });
    expect(denied.statusCode).toBe(403);
    expect((denied.json() as ErrorBody).error.code).toBe("FORBIDDEN");

    const owner = await login(`own-${suffix}`, ownerPassword);
    const ownerToken = sessionToken(cookieHeader(owner.headers));
    const allowed = await app.inject({
      method: "GET",
      url: "/_test/accounts",
      headers: { cookie: `st_session=${ownerToken}` },
    });
    expect(allowed.statusCode).toBe(200);
    expect(allowed.json()).toEqual({ ok: true });
  });

  it("rate-limits the 11th failure for a username", async () => {
    const username = `rate-${suffix}`;
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const response = await login(username, "wrong-password");
      expect(response.statusCode).toBe(401);
    }
    const blocked = await login(username, "wrong-password");
    expect(blocked.statusCode).toBe(401);
    const body = blocked.json() as ErrorBody;
    expect(body.error.code).toBe("UNAUTHORIZED");
    expect(body.error.message).toBe(GENERIC);
    expect(sessionToken(cookieHeader(blocked.headers))).toBeUndefined();
    const user = await db.user.findFirstOrThrow({
      where: { shopId, username },
      include: { sessions: true },
    });
    expect(user.sessions).toHaveLength(0);
  }, 60_000);
});
