import "../auth/env";

import crypto from "node:crypto";

import type { FastifyInstance } from "fastify";
import Fastify from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hashPassword } from "../../src/lib/auth";
import { db } from "../../src/lib/db";
import { AppError } from "../../src/lib/errors";
import { buildWaUrl, normalizeWaPhone } from "../../src/modules/notify/phone";
import {
  DEFAULT_TEMPLATES,
  renderTemplate,
} from "../../src/modules/notify/template";
import authRoutes from "../../src/routes/auth/routes";
import messageRoutes from "../../src/routes/settings/messages/route";
import whatsappRoutes from "../../src/routes/tickets/[id]/whatsapp/route";

type ErrorBody = { error: { code: string; message: string } };

type TemplatesBody = {
  received: string;
  estimate: string;
  ready: string;
  overdue: string;
};

type WaBody = { url: string | null; text: string; reason?: string };

const MISSING_PHONE = "This customer has no phone number.";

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

describe("message template render", () => {
  it("includes the claim code and due amount and leaves unknown braces", () => {
    expect(DEFAULT_TEMPLATES.ready).toContain("{claim}");
    expect(DEFAULT_TEMPLATES.ready).toContain("{due}");

    const rendered = renderTemplate(DEFAULT_TEMPLATES.ready, {
      customer: "Ada",
      ticket: "T-1",
      claim: "C-9",
      device: "Nokia 110",
      due: "80.00",
      promise: "—",
      shop: "Shop",
      phone: "01700000000",
    });
    expect(rendered).toContain("C-9");
    expect(rendered).toContain("80.00");
    expect(rendered).not.toContain("{claim}");
    expect(rendered).not.toContain("{due}");

    expect(renderTemplate("Hi {customer} {nope}", { customer: "Ada" })).toBe(
      "Hi Ada {nope}",
    );
    expect(renderTemplate("Due {due} {claim}", { due: "80.00" })).toBe(
      "Due 80.00 {claim}",
    );
  });

  it("builds an encoded wa.me link and returns null for an empty phone", () => {
    expect(normalizeWaPhone("01711111111")).toBe("8801711111111");
    expect(normalizeWaPhone("01711 111111")).toBe("8801711111111");
    expect(normalizeWaPhone("8801711111111")).toBe("8801711111111");
    expect(normalizeWaPhone("")).toBeNull();
    expect(normalizeWaPhone("   ")).toBeNull();
    expect(normalizeWaPhone(null)).toBeNull();

    expect(buildWaUrl("01711111111", "Due 80.00")).toBe(
      "https://wa.me/8801711111111?text=Due%2080.00",
    );
    expect(buildWaUrl("8801711111111", "Hello")).toBe(
      "https://wa.me/8801711111111?text=Hello",
    );
    expect(buildWaUrl("", "Hello")).toBeNull();
    expect(buildWaUrl("   ", "Hello")).toBeNull();
    expect(buildWaUrl(null, "Hello")).toBeNull();
  });
});

describe("whatsapp templates API", () => {
  const suffix = crypto.randomBytes(4).toString("hex");
  const password = "whatsapp-secret-1";
  const claimCode = `C23${suffix}`;
  const emptyClaim = `E23${suffix}`;
  let shopId = "";
  let managerId = "";
  let phoneTicketId = "";
  let emptyTicketId = "";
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
    await app.register(messageRoutes);
    await app.register(whatsappRoutes);

    const shop = await db.shop.create({
      data: { name: `ST-023 ${suffix}`, phone: "01700000000" },
    });
    shopId = shop.id;

    const users = [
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
      if (role === "MANAGER") managerId = user.id;
    }
    for (const [key, loginName] of [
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

    const withPhone = await db.customer.create({
      data: {
        shopId,
        name: `Ada ${suffix}`,
        phonePrimary: "01711111111",
      },
    });
    const withoutPhone = await db.customer.create({
      data: { shopId, name: `No Phone ${suffix}`, phonePrimary: null },
    });
    const phoneTicket = await db.ticket.create({
      data: {
        shopId,
        ticketNo: `T-${suffix}`,
        claimCode,
        ticketType: "SERVICE_HARDWARE",
        title: "Screen",
        customerId: withPhone.id,
        createdById: managerId,
        brandName: "Nokia",
        modelName: "110",
        dueTotal: "80.00",
      },
    });
    const emptyTicket = await db.ticket.create({
      data: {
        shopId,
        ticketNo: `E-${suffix}`,
        claimCode: emptyClaim,
        ticketType: "SERVICE_HARDWARE",
        title: "Battery",
        customerId: withoutPhone.id,
        createdById: managerId,
        dueTotal: "10.00",
      },
    });
    phoneTicketId = phoneTicket.id;
    emptyTicketId = emptyTicket.id;
  }, 60_000);

  afterAll(async () => {
    if (shopId) {
      await db.ticket.deleteMany({ where: { shopId } });
      await db.customer.deleteMany({ where: { shopId } });
      await db.auditEvent.deleteMany({ where: { shopId } });
      await db.session.deleteMany({ where: { user: { shopId } } });
      await db.user.deleteMany({ where: { shopId } });
      await db.shopSettings.deleteMany({ where: { shopId } });
      await db.shop.deleteMany({ where: { id: shopId } });
    }
    if (app) await app.close();
    await db.$disconnect();
  });

  function asRole(role: "manager" | "desk") {
    return { cookie: cookies[role] };
  }

  it("returns default templates that include claim and due placeholders", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/settings/messages",
      headers: asRole("manager"),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as TemplatesBody;
    expect(body.ready).toContain("{claim}");
    expect(body.ready).toContain("{due}");
    expect(body.received).toEqual(expect.any(String));
    expect(body.estimate).toEqual(expect.any(String));
    expect(body.overdue).toEqual(expect.any(String));
  });

  it("lets front desk open the ticket action and blocks template edits", async () => {
    const before = await app.inject({
      method: "GET",
      url: "/api/settings/messages",
      headers: asRole("manager"),
    });
    const stored = before.json() as TemplatesBody;

    const deskGet = await app.inject({
      method: "GET",
      url: "/api/settings/messages",
      headers: asRole("desk"),
    });
    expect(deskGet.statusCode).toBe(403);
    expect((deskGet.json() as ErrorBody).error.code).toBe("FORBIDDEN");

    const deskPatch = await app.inject({
      method: "PATCH",
      url: "/api/settings/messages",
      headers: asRole("desk"),
      payload: { ready: "Desk edit {claim}" },
    });
    expect(deskPatch.statusCode).toBe(403);
    expect((deskPatch.json() as ErrorBody).error.code).toBe("FORBIDDEN");

    const after = await app.inject({
      method: "GET",
      url: "/api/settings/messages",
      headers: asRole("manager"),
    });
    expect(after.json()).toEqual(stored);

    const opened = await app.inject({
      method: "GET",
      url: `/api/tickets/${phoneTicketId}/whatsapp?template=ready`,
      headers: asRole("desk"),
    });
    expect(opened.statusCode).toBe(200);
    const body = opened.json() as WaBody;
    expect(body.url?.startsWith("https://wa.me/8801711111111?text=")).toBe(true);
    expect(body.text).toContain(claimCode);
    expect(body.text).toContain("80.00");
  });

  it("audits a manager template change", async () => {
    const ready = "Claim {claim}. Due {due}.";
    const auditsBefore = await db.auditEvent.count({
      where: { shopId, action: "SETTINGS_CHANGED", entityType: "shop_settings" },
    });

    const response = await app.inject({
      method: "PATCH",
      url: "/api/settings/messages",
      headers: asRole("manager"),
      payload: { ready },
    });
    expect(response.statusCode).toBe(200);
    expect((response.json() as TemplatesBody).ready).toBe(ready);

    const saved = await db.shopSettings.findUnique({ where: { shopId } });
    const templates = saved?.messageTemplates as { ready?: string };
    expect(templates.ready).toBe(ready);
    expect(
      await db.auditEvent.count({
        where: { shopId, action: "SETTINGS_CHANGED", entityType: "shop_settings" },
      }),
    ).toBe(auditsBefore + 1);
  });

  it("returns an encoded wa.me link for 01711111111", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/api/tickets/${phoneTicketId}/whatsapp?template=ready`,
      headers: asRole("desk"),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as WaBody;
    const text = `Claim ${claimCode}. Due 80.00.`;
    expect(body.text).toBe(text);
    expect(body.url).toBe(
      `https://wa.me/8801711111111?text=${encodeURIComponent(text)}`,
    );
  });

  it("does not produce a link when the customer phone is empty", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/api/tickets/${emptyTicketId}/whatsapp?template=ready`,
      headers: asRole("desk"),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as WaBody;
    expect(body.url).toBeNull();
    expect(JSON.stringify(body)).not.toContain("wa.me");
    expect(body.reason).toBe(MISSING_PHONE);
    expect(body.text).toContain(emptyClaim);
    expect(body.text).toContain("10.00");
  });

  it("does not audit GET and does not register POST", async () => {
    const before = await db.auditEvent.count({ where: { shopId } });
    const got = await app.inject({
      method: "GET",
      url: `/api/tickets/${phoneTicketId}/whatsapp?template=ready`,
      headers: asRole("manager"),
    });
    expect(got.statusCode).toBe(200);
    expect(await db.auditEvent.count({ where: { shopId } })).toBe(before);

    const posted = await app.inject({
      method: "POST",
      url: `/api/tickets/${phoneTicketId}/whatsapp`,
      headers: asRole("manager"),
      payload: { templateKey: "ready" },
    });
    expect(posted.statusCode).toBe(404);
    expect(await db.auditEvent.count({ where: { shopId } })).toBe(before);
  });

  it("rejects an unknown template key", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/api/tickets/${phoneTicketId}/whatsapp?template=nope`,
      headers: asRole("desk"),
    });
    expect(response.statusCode).toBe(400);
    expect((response.json() as ErrorBody).error.code).toBe("VALIDATION");
  });
});
