import { AsyncLocalStorage } from "node:async_hooks";

import bcrypt from "bcryptjs";
import type { FastifyRequest } from "fastify";

import { loadSessionFromRequest } from "../modules/auth/service.js";
import type { SessionPayload } from "../modules/auth/schemas.js";
import { can, type Permission, type Role } from "./rbac.js";
import { fail } from "./errors.js";

export type { SessionPayload } from "../modules/auth/schemas.js";

const requestStorage = new AsyncLocalStorage<{ request: FastifyRequest }>();

export function enterRequestContext(request: FastifyRequest): void {
  requestStorage.enterWith({ request });
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(
  password: string,
  passwordHash: string,
): Promise<boolean> {
  return bcrypt.compare(password, passwordHash);
}

export async function getSession(): Promise<SessionPayload | null> {
  const store = requestStorage.getStore();
  if (!store) return null;
  return loadSessionFromRequest(store.request);
}

export async function requireSession(): Promise<SessionPayload> {
  const session = await getSession();
  if (!session) {
    fail("UNAUTHORIZED", "Authentication required", 401);
  }
  return session;
}

export async function requireCan(permission: Permission): Promise<SessionPayload> {
  const session = await requireSession();
  if (!can(session.user.role as Role, permission)) {
    fail("FORBIDDEN", "You do not have permission", 403);
  }
  return session;
}