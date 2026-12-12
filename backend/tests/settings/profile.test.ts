import "../auth/env";

import crypto from "node:crypto";

import type { FastifyInstance } from "fastify";
import Fastify from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hashPassword } from "../../src/lib/auth";
import { db } from "../../src/lib/db";
import { AppError } from "../../src/lib/errors";
import authRoutes from "../../src/routes/auth/routes";
import policiesRoutes from "../../src/routes/settings/policies/route";
import profileRoutes from "../../src/routes/settings/profile/route";

type ErrorBody = { error: { code: string; message: string } };

type ProfileBody = {
  name: string;
  phone: string | null;
  altPhone: string | null;
  address: string | null;
  logoUrl: string | null;
  slipFooterEn: string | null;
  slipFooterBn: string | null;
};

type PoliciesBody = {
  allowCreditDelivery: boolean;
  allowWalkinWithoutPhone: boolean;
  stockDeductOn: "ON_ADD" | "ON_DELIVER";
  technicianCanCollectPay: boolean;
  imeiRequiredMode: "WARN" | "REQUIRED" | "OFF";
  defaultPromiseHours: number;
  unclaimedAfterDays: number;
  messageTemplates?: unknown;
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

describe("shop settings profile and policies", () => {
  const suffix = crypto.randomBytes(4).toString("hex");
  const password = "settings-secret-1";
  let shopId = "";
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
    await app.register(profileRoutes);
    await app.register(policiesRoutes);

    const shop = await db.shop.create({
      data: {
        name: `ST-008 ${suffix}`,
        phone: "01710000000",
        address: "Dhaka, Bangladesh",
      },
    });
    shopId = shop.id;
    await db.shopSettings.create({
      data: { shopId, allowCreditDelivery: true },
    });

    const users = [
      ["owner-login", "Owner", "OWNER"],
      ["manager-login", "Manager", "MANAGER"],
      ["desk-login", "Desk", "FRONT_DESK"],
    ] as const;
    for (const [name, fullName, role] of users) {
      await db.user.create({
        data: {
          shopId,
          username: `${name}-${suffix}`,
          fullName,
          role,
          passwordHash: await hashPassword(password),
        },
      });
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
      await db.shopSettings.deleteMany({ where: { shopId } });
      await db.shop.deleteMany({ where: { id: shopId } });
    }
    if (app) await app.close();
    await db.$disconnect();
  });

  function send(
    method: "GET" | "PATCH",
    url: string,
    cookie: string,
    payload?: Record<string, unknown>,
  ) {
    return app.inject({
      method,
      url,
      headers: { cookie },
      ...(payload ? { payload } : {}),
    });
  }

  it("lets the owner change the shop phone and read it back", async () => {
    const phone = `019${suffix}`;
    const patched = await send("PATCH", "/api/settings/profile", cookies.owner, { phone });
    expect(patched.statusCode).toBe(200);
    expect((patched.json() as ProfileBody).phone).toBe(phone);

    const loaded = await send("GET", "/api/settings/profile", cookies.owner);
    expect(loaded.statusCode).toBe(200);
    expect(loaded.json() as ProfileBody).toMatchObject({
      name: `ST-008 ${suffix}`,
      phone,
      address: "Dhaka, Bangladesh",
    });
  });

  it("lets the owner turn credit delivery off and keeps the row", async () => {
    const patched = await send("PATCH", "/api/settings/policies", cookies.owner, {
      allowCreditDelivery: false,
    });
    expect(patched.statusCode).toBe(200);
    const body = patched.json() as PoliciesBody;
    expect(body.allowCreditDelivery).toBe(false);
    expect(body.messageTemplates).toBeUndefined();

    const loaded = await send("GET", "/api/settings/policies", cookies.owner);
    expect(loaded.statusCode).toBe(200);
    expect((loaded.json() as PoliciesBody).allowCreditDelivery).toBe(false);

    const row = await db.shopSettings.findUniqueOrThrow({ where: { shopId } });
    expect(row.allowCreditDelivery).toBe(false);

    const audit = await db.auditEvent.findFirst({
      where: { shopId, action: "SETTINGS_CHANGED", entityType: "shop_settings" },
      orderBy: { createdAt: "desc" },
    });
    expect(audit?.entityId).toBe(shopId);
    expect(audit?.beforeJson).toMatchObject({ allowCreditDelivery: true });
    expect(audit?.afterJson).toMatchObject({ allowCreditDelivery: false });
    const payload = JSON.stringify({ before: audit?.beforeJson, after: audit?.afterJson });
    expect(payload).not.toContain("messageTemplates");
    expect(payload).not.toContain("password");
  });

  it("lets a manager patch the phone and read policies, and blocks policy edits", async () => {
    const before = await db.shopSettings.findUniqueOrThrow({ where: { shopId } });
    const phone = `018${suffix}`;
    const patched = await send("PATCH", "/api/settings/profile", cookies.manager, { phone });
    expect(patched.statusCode).toBe(200);
    expect((patched.json() as ProfileBody).phone).toBe(phone);

    const read = await send("GET", "/api/settings/policies", cookies.manager);
    expect(read.statusCode).toBe(200);
    expect((read.json() as PoliciesBody).allowCreditDelivery).toBe(before.allowCreditDelivery);

    const denied = await send("PATCH", "/api/settings/policies", cookies.manager, {
      allowCreditDelivery: !before.allowCreditDelivery,
    });
    expect(denied.statusCode).toBe(403);
    expect((denied.json() as ErrorBody).error.code).toBe("FORBIDDEN");

    const row = await db.shopSettings.findUniqueOrThrow({ where: { shopId } });
    expect(row.allowCreditDelivery).toBe(before.allowCreditDelivery);
  });

  it("returns 403 when front desk reads or patches profile and policies", async () => {
    const reads = ["/api/settings/profile", "/api/settings/policies"] as const;
    for (const url of reads) {
      const read = await send("GET", url, cookies.desk);
      expect(read.statusCode).toBe(403);
      expect((read.json() as ErrorBody).error.code).toBe("FORBIDDEN");
    }

    const profileWrite = await send("PATCH", "/api/settings/profile", cookies.desk, {
      phone: "01000000000",
    });
    expect(profileWrite.statusCode).toBe(403);
    expect((profileWrite.json() as ErrorBody).error.code).toBe("FORBIDDEN");

    const policyWrite = await send("PATCH", "/api/settings/policies", cookies.desk, {
      allowCreditDelivery: false,
    });
    expect(policyWrite.statusCode).toBe(403);
    expect((policyWrite.json() as ErrorBody).error.code).toBe("FORBIDDEN");
  });
});
