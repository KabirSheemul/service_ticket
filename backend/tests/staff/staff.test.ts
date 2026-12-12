import "../auth/env";

import crypto from "node:crypto";

import type { FastifyInstance } from "fastify";
import Fastify from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hashPassword } from "../../src/lib/auth";
import { db } from "../../src/lib/db";
import { AppError } from "../../src/lib/errors";
import authRoutes from "../../src/routes/auth/routes";
import staffRoutes from "../../src/routes/staff/routes";

type ErrorBody = { error: { code: string; message: string } };

type StaffRole = "OWNER" | "MANAGER" | "FRONT_DESK" | "TECHNICIAN";

type StaffBody = {
  id: string;
  fullName: string;
  username: string;
  role: StaffRole;
  isActive: boolean;
  passwordHash?: string;
};

type StaffList = { staff: StaffBody[] };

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

describe("staff", () => {
  const suffix = crypto.randomBytes(4).toString("hex");
  const password = "staff-secret-1";
  let shopId = "";
  let ownerId = "";
  let app: FastifyInstance;
  const cookies: Record<string, string> = {};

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
    await app.register(staffRoutes);

    const shop = await db.shop.create({ data: { name: `ST-005 ${suffix}` } });
    shopId = shop.id;

    const users = [
      ["owner-login", "Owner", "OWNER"],
      ["manager-login", "Manager", "MANAGER"],
      ["desk-login", "Desk", "FRONT_DESK"],
    ] as const;
    for (const [name, fullName, role] of users) {
      const user = await db.user.create({
        data: {
          shopId,
          username: `${name}-${suffix}`,
          fullName,
          role,
          passwordHash: await hashPassword(password),
        },
      });
      if (role === "OWNER") ownerId = user.id;
    }
    for (const [key, loginName] of [
      ["owner", "owner-login"],
      ["manager", "manager-login"],
      ["desk", "desk-login"],
    ] as const) {
      const response = await app.inject({
        method: "POST",
        url: "/api/auth/login",
        payload: { username: `${loginName}-${suffix}`, password },
      });
      expect(response.statusCode).toBe(200);
      const token = sessionToken(cookieHeader(response.headers));
      expect(token).toBeTruthy();
      cookies[key] = `st_session=${token}`;
    }
  }, 60_000);

  afterAll(async () => {
    if (shopId) {
      await db.auditEvent.deleteMany({ where: { shopId } });
      await db.session.deleteMany({ where: { user: { shopId } } });
      await db.user.updateMany({ where: { shopId }, data: { createdById: null } });
      await db.user.deleteMany({ where: { shopId } });
      await db.shop.deleteMany({ where: { id: shopId } });
    }
    if (app) await app.close();
    await db.$disconnect();
  });

  function postStaff(cookie: string, body: Record<string, unknown>) {
    return app.inject({
      method: "POST",
      url: "/api/staff",
      headers: { cookie },
      payload: body,
    });
  }

  function patchStaff(cookie: string, id: string, body: Record<string, unknown>) {
    return app.inject({
      method: "PATCH",
      url: `/api/staff/${id}`,
      headers: { cookie },
      payload: body,
    });
  }

  async function login(username: string, nextPassword: string) {
    const response = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { username, password: nextPassword },
    });
    return {
      response,
      token: sessionToken(cookieHeader(response.headers)),
    };
  }

  it("lets the owner create a manager, front desk, and technician", async () => {
    const roles = ["MANAGER", "FRONT_DESK", "TECHNICIAN"] as const;
    for (const role of roles) {
      const username = `${role.toLowerCase()}-${suffix}`;
      const response = await postStaff(cookies.owner, {
        fullName: role,
        username,
        role,
        temporaryPassword: `init-${role}-${suffix}`,
      });
      expect(response.statusCode).toBe(200);
      const body = response.json() as StaffBody;
      expect(body).toMatchObject({ fullName: role, username, role, isActive: true });
      expect(body.passwordHash).toBeUndefined();
      expect(JSON.stringify(body)).not.toContain("passwordHash");
    }

    const list = await app.inject({
      method: "GET",
      url: "/api/staff",
      headers: { cookie: cookies.owner },
    });
    expect(list.statusCode).toBe(200);
    const staff = (list.json() as StaffList).staff;
    for (const role of roles) {
      const row = staff.find((item) => item.username === `${role.toLowerCase()}-${suffix}`);
      expect(row).toMatchObject({ fullName: role, role, isActive: true });
      expect(row?.passwordHash).toBeUndefined();
    }
  });

  it("lets a manager create a technician and returns 403 for an owner", async () => {
    const created = await postStaff(cookies.manager, {
      fullName: "Tech",
      username: `mgr-tech-${suffix}`,
      role: "TECHNICIAN",
      temporaryPassword: `init-tech-${suffix}`,
    });
    expect(created.statusCode).toBe(200);
    expect((created.json() as StaffBody).role).toBe("TECHNICIAN");

    const ownerAttempt = `owner-attempt-${suffix}`;
    const denied = await postStaff(cookies.manager, {
      fullName: "New owner",
      username: ownerAttempt,
      role: "OWNER",
      temporaryPassword: `init-owner-${suffix}`,
    });
    expect(denied.statusCode).toBe(403);
    expect((denied.json() as ErrorBody).error.code).toBe("FORBIDDEN");
    const leaked = await db.user.findFirst({ where: { shopId, username: ownerAttempt } });
    expect(leaked).toBeNull();

    const techId = (created.json() as StaffBody).id;
    const promoted = await patchStaff(cookies.manager, techId, { role: "OWNER" });
    expect(promoted.statusCode).toBe(403);
    expect((promoted.json() as ErrorBody).error.code).toBe("FORBIDDEN");
    const row = await db.user.findUnique({ where: { id: techId } });
    expect(row?.role).toBe("TECHNICIAN");
  });

  it("lets the owner promote a technician to owner and audits the role change", async () => {
    const username = `promote-owner-${suffix}`;
    const initialPassword = `init-promote-${suffix}`;
    const created = await postStaff(cookies.owner, {
      fullName: "Promote me",
      username,
      role: "TECHNICIAN",
      temporaryPassword: initialPassword,
    });
    expect(created.statusCode).toBe(200);
    const id = (created.json() as StaffBody).id;

    const promoted = await patchStaff(cookies.owner, id, { role: "OWNER" });
    expect(promoted.statusCode).toBe(200);
    expect((promoted.json() as StaffBody).role).toBe("OWNER");

    const audit = await db.auditEvent.findFirst({
      where: { shopId, entityId: id, action: "USER_UPDATED" },
      orderBy: { createdAt: "desc" },
    });
    expect(audit).not.toBeNull();
    const blob = JSON.stringify(audit);
    expect(blob).toContain("OWNER");
    expect(blob).not.toContain("passwordHash");
    expect(blob).not.toContain(initialPassword);
  });

  it("blocks login and revokes sessions after deactivation", async () => {
    const username = `deactivate-${suffix}`;
    const initialPassword = `init-deactivate-${suffix}`;
    const created = await postStaff(cookies.owner, {
      fullName: "Deactivate",
      username,
      role: "TECHNICIAN",
      temporaryPassword: initialPassword,
    });
    expect(created.statusCode).toBe(200);
    const id = (created.json() as StaffBody).id;

    const signedIn = await login(username, initialPassword);
    expect(signedIn.response.statusCode).toBe(200);
    expect(signedIn.token).toBeTruthy();

    const deactivated = await patchStaff(cookies.owner, id, { isActive: false });
    expect(deactivated.statusCode).toBe(200);
    expect((deactivated.json() as StaffBody).isActive).toBe(false);

    const denied = await login(username, initialPassword);
    expect(denied.response.statusCode).toBe(401);

    const stale = await app.inject({
      method: "GET",
      url: "/api/staff",
      headers: { cookie: `st_session=${signedIn.token}` },
    });
    expect(stale.statusCode).toBe(401);

    const sessions = await db.session.findMany({ where: { userId: id } });
    expect(sessions.length).toBeGreaterThan(0);
    expect(sessions.every((row) => row.revokedAt !== null)).toBe(true);

    const list = await app.inject({
      method: "GET",
      url: "/api/staff",
      headers: { cookie: cookies.owner },
    });
    const row = (list.json() as StaffList).staff.find((item) => item.id === id);
    expect(row?.isActive).toBe(false);
  });

  it("accepts a temporary password on the next login", async () => {
    const username = `reset-${suffix}`;
    const initialPassword = `init-reset-${suffix}`;
    const temporaryPassword = `temp-reset-${suffix}`;
    const created = await postStaff(cookies.owner, {
      fullName: "Reset",
      username,
      role: "FRONT_DESK",
      temporaryPassword: initialPassword,
    });
    expect(created.statusCode).toBe(200);
    const id = (created.json() as StaffBody).id;

    const updated = await patchStaff(cookies.owner, id, { temporaryPassword });
    expect(updated.statusCode).toBe(200);

    const next = await login(username, temporaryPassword);
    expect(next.response.statusCode).toBe(200);
    const previous = await login(username, initialPassword);
    expect(previous.response.statusCode).toBe(401);
  });

  it("writes create, deactivate, and reset audit rows without the password", async () => {
    const username = `audit-${suffix}`;
    const initialPassword = `init-audit-${suffix}`;
    const temporaryPassword = `temp-audit-${suffix}`;
    const created = await postStaff(cookies.owner, {
      fullName: "Audit",
      username,
      role: "TECHNICIAN",
      temporaryPassword: initialPassword,
    });
    expect(created.statusCode).toBe(200);
    const id = (created.json() as StaffBody).id;

    expect((await patchStaff(cookies.owner, id, { temporaryPassword })).statusCode).toBe(200);
    expect((await patchStaff(cookies.owner, id, { isActive: false })).statusCode).toBe(200);

    const rows = await db.auditEvent.findMany({ where: { shopId, entityId: id } });
    const actions = rows.map((row) => row.action);
    expect(actions).toEqual(
      expect.arrayContaining(["USER_CREATED", "USER_DEACTIVATED", "USER_PASSWORD_RESET"]),
    );
    const blob = JSON.stringify(rows);
    expect(blob).not.toContain(initialPassword);
    expect(blob).not.toContain(temporaryPassword);
    expect(blob).not.toContain("passwordHash");
  });

  it("returns 403 when a manager edits or deactivates an owner", async () => {
    const renamed = await patchStaff(cookies.manager, ownerId, { fullName: "Taken" });
    expect(renamed.statusCode).toBe(403);
    expect((renamed.json() as ErrorBody).error.code).toBe("FORBIDDEN");

    const deactivated = await patchStaff(cookies.manager, ownerId, { isActive: false });
    expect(deactivated.statusCode).toBe(403);
    expect((deactivated.json() as ErrorBody).error.code).toBe("FORBIDDEN");

    const row = await db.user.findUnique({ where: { id: ownerId } });
    expect(row?.fullName).toBe("Owner");
    expect(row?.isActive).toBe(true);
  });

  it("returns 403 when the signed-in user deactivates themselves", async () => {
    const response = await patchStaff(cookies.owner, ownerId, { isActive: false });
    expect(response.statusCode).toBe(403);
    expect((response.json() as ErrorBody).error.code).toBe("FORBIDDEN");
    const row = await db.user.findUnique({ where: { id: ownerId } });
    expect(row?.isActive).toBe(true);
  });

  it("returns CONFLICT for a duplicate username", async () => {
    const username = `dup-${suffix}`;
    const first = await postStaff(cookies.owner, {
      fullName: "First",
      username,
      role: "TECHNICIAN",
      temporaryPassword: `init-dup-a-${suffix}`,
    });
    expect(first.statusCode).toBe(200);
    const second = await postStaff(cookies.owner, {
      fullName: "Second",
      username,
      role: "FRONT_DESK",
      temporaryPassword: `init-dup-b-${suffix}`,
    });
    expect(second.statusCode).toBe(409);
    expect((second.json() as ErrorBody).error.code).toBe("CONFLICT");
  });

  it("reactivates a user and writes USER_ACTIVATED", async () => {
    const username = `reactivate-${suffix}`;
    const initialPassword = `init-reactivate-${suffix}`;
    const created = await postStaff(cookies.owner, {
      fullName: "Reactivate",
      username,
      role: "TECHNICIAN",
      temporaryPassword: initialPassword,
    });
    const id = (created.json() as StaffBody).id;
    expect((await patchStaff(cookies.owner, id, { isActive: false })).statusCode).toBe(200);
    const restored = await patchStaff(cookies.owner, id, { isActive: true });
    expect(restored.statusCode).toBe(200);
    expect((restored.json() as StaffBody).isActive).toBe(true);

    const audit = await db.auditEvent.findFirst({
      where: { shopId, entityId: id, action: "USER_ACTIVATED" },
    });
    expect(audit).not.toBeNull();
    const signedIn = await login(username, initialPassword);
    expect(signedIn.response.statusCode).toBe(200);
  });

  it("requires staff.manage on the staff routes", async () => {
    const anonymous = await app.inject({ method: "GET", url: "/api/staff" });
    expect(anonymous.statusCode).toBe(401);
    expect((anonymous.json() as ErrorBody).error.code).toBe("UNAUTHORIZED");

    const desk = await app.inject({
      method: "GET",
      url: "/api/staff",
      headers: { cookie: cookies.desk },
    });
    expect(desk.statusCode).toBe(403);
    expect((desk.json() as ErrorBody).error.code).toBe("FORBIDDEN");
  });
});
