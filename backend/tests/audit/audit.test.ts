import "../auth/env";

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { FastifyInstance } from "fastify";
import Fastify from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hashPassword } from "../../src/lib/auth";
import { db } from "../../src/lib/db";
import { AppError } from "../../src/lib/errors";
import { redactSecrets } from "../../src/modules/audit/presenter";
import authRoutes from "../../src/routes/auth/routes";
import auditRoutes from "../../src/routes/audit/routes";
import ticketRoutes from "../../src/routes/tickets/route";

const here = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(here, "../../../frontend");

type ErrorBody = { error: { code: string; message: string } };

type AuditEventBody = {
  id: string;
  action: string;
  ticketId: string | null;
  customerId: string | null;
  actorUserId: string | null;
  createdAt: string;
  before: unknown;
  after: unknown;
};

type AuditListBody = {
  events: AuditEventBody[];
  pageSize: number;
  nextCursor: string | null;
};

type TimelineBody = {
  events: { id: string; at: string; sentence: string; before: unknown; after: unknown }[];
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

function dhakaToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

describe("redactSecrets", () => {
  it("redacts password and devicePasscode and keeps other keys", () => {
    const result = redactSecrets({
      password: "secret-pass",
      devicePasscode: "2468",
      status: "RECEIVED",
      nested: { password: "nested-secret", ok: true },
      items: [{ devicePasscode: "list-code", name: "screen" }],
    }) as {
      password: string;
      devicePasscode: string;
      status: string;
      nested: { password: string; ok: boolean };
      items: { devicePasscode: string; name: string }[];
    };

    expect(result.password).toBe("[redacted]");
    expect(result.devicePasscode).toBe("[redacted]");
    expect(result.nested.password).toBe("[redacted]");
    expect(result.nested.ok).toBe(true);
    expect(result.items[0]?.devicePasscode).toBe("[redacted]");
    expect(result.items[0]?.name).toBe("screen");
    expect(result.status).toBe("RECEIVED");
    const encoded = JSON.stringify(result);
    expect(encoded).not.toContain("secret-pass");
    expect(encoded).not.toContain("nested-secret");
    expect(encoded).not.toContain("2468");
    expect(encoded).not.toContain("list-code");
  });
});

describe("audit log", () => {
  const suffix = crypto.randomBytes(4).toString("hex");
  const password = "audit-secret-1";
  let shopId = "";
  let otherShopId = "";
  let ownerId = "";
  let deskId = "";
  let customerId = "";
  let ticketId = "";
  let oldEventId = "";
  let secretEventId = "";
  let foreignEventId = "";
  let otherTicketId = "";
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
    await app.register(ticketRoutes);
    await app.register(auditRoutes);

    const shop = await db.shop.create({ data: { name: `ST-018 ${suffix}` } });
    shopId = shop.id;
    const other = await db.shop.create({ data: { name: `ST-018 other ${suffix}` } });
    otherShopId = other.id;
    await db.shopSettings.create({
      data: { shopId, imeiRequiredMode: "WARN", defaultPromiseHours: 24 },
    });

    const owner = await db.user.create({
      data: {
        shopId,
        username: `own-${suffix}`,
        fullName: "Owner",
        role: "OWNER",
        passwordHash: await hashPassword(password),
      },
    });
    ownerId = owner.id;
    const desk = await db.user.create({
      data: {
        shopId,
        username: `desk-${suffix}`,
        fullName: "Desk",
        role: "FRONT_DESK",
        passwordHash: await hashPassword(password),
      },
    });
    deskId = desk.id;
    const otherUser = await db.user.create({
      data: {
        shopId: otherShopId,
        username: `other-${suffix}`,
        fullName: "Other",
        role: "OWNER",
        passwordHash: await hashPassword(password),
      },
    });

    const customer = await db.customer.create({
      data: { shopId, name: `Customer ${suffix}`, createdById: ownerId },
    });
    customerId = customer.id;
    const otherCustomer = await db.customer.create({
      data: { shopId: otherShopId, name: `Other ${suffix}`, createdById: otherUser.id },
    });

    const oldEvent = await db.auditEvent.create({
      data: {
        shopId,
        actorUserId: ownerId,
        action: "SETTINGS_CHANGED",
        entityType: "shop",
        summary: "old",
        createdAt: new Date("2020-01-15T12:00:00.000+06:00"),
      },
    });
    oldEventId = oldEvent.id;

    const secretEvent = await db.auditEvent.create({
      data: {
        shopId,
        actorUserId: ownerId,
        action: "SETTINGS_CHANGED",
        entityType: "shop",
        afterJson: { password: "leak-me", devicePasscode: "device-pass-leak", note: "ok" },
      },
    });
    secretEventId = secretEvent.id;

    const foreignEvent = await db.auditEvent.create({
      data: {
        shopId: otherShopId,
        action: "CUSTOMER_CREATED",
        entityType: "customer",
        summary: "foreign",
      },
    });
    foreignEventId = foreignEvent.id;

    const otherTicket = await db.ticket.create({
      data: {
        shopId: otherShopId,
        ticketNo: `ST-OTHER-${suffix}`,
        claimCode: "G-900",
        ticketType: "SALE_PRODUCT",
        title: `Other ${suffix}`,
        customerId: otherCustomer.id,
        createdById: otherUser.id,
      },
    });
    otherTicketId = otherTicket.id;

    for (const name of ["own", "desk"] as const) {
      const response = await app.inject({
        method: "POST",
        url: "/api/auth/login",
        payload: { username: `${name}-${suffix}`, password },
      });
      expect(response.statusCode).toBe(200);
      const token = sessionToken(cookieHeader(response.headers));
      expect(token).toBeTruthy();
      cookies[name] = `st_session=${token}`;
    }

    const created = await app.inject({
      method: "POST",
      url: "/api/tickets",
      headers: { cookie: cookies.own },
      payload: {
        customerId,
        ticketType: "SALE_PRODUCT",
        title: `Glass ${suffix}`,
      },
    });
    expect(created.statusCode).toBe(200);
    ticketId = (created.json() as { id: string }).id;
  }, 60_000);

  afterAll(async () => {
    const shops = [shopId, otherShopId].filter(Boolean);
    if (shops.length > 0) {
      await db.ticket.deleteMany({ where: { shopId: { in: shops } } });
      await db.ticketDailyCounter.deleteMany({ where: { shopId: { in: shops } } });
      await db.auditEvent.deleteMany({ where: { shopId: { in: shops } } });
      await db.session.deleteMany({ where: { user: { shopId: { in: shops } } } });
      await db.customer.deleteMany({ where: { shopId: { in: shops } } });
      await db.shopSettings.deleteMany({ where: { shopId: { in: shops } } });
      await db.user.deleteMany({ where: { shopId: { in: shops } } });
      await db.shop.deleteMany({ where: { id: { in: shops } } });
    }
    if (app) await app.close();
    await db.$disconnect();
  });

  function ownerCookie() {
    return { cookie: cookies.own };
  }

  it("shows the created ticket to an Owner, newest first", async () => {
    const listed = await app.inject({
      method: "GET",
      url: `/api/audit?ticketId=${ticketId}&page=1`,
      headers: ownerCookie(),
    });
    expect(listed.statusCode).toBe(200);
    const body = listed.json() as AuditListBody;
    expect(body.pageSize).toBe(50);
    expect(body.nextCursor).toBeNull();
    expect(body.events[0]?.action).toBe("TICKET_CREATED");
    expect(body.events[0]?.ticketId).toBe(ticketId);
    for (let i = 1; i < body.events.length; i += 1) {
      expect(body.events[i - 1]!.createdAt >= body.events[i]!.createdAt).toBe(true);
    }

    const byActor = await app.inject({
      method: "GET",
      url: `/api/audit?actorUserId=${ownerId}&ticketId=${ticketId}`,
      headers: ownerCookie(),
    });
    expect(byActor.statusCode).toBe(200);
    expect((byActor.json() as AuditListBody).events.some((event) => event.ticketId === ticketId)).toBe(
      true,
    );

    const byDesk = await app.inject({
      method: "GET",
      url: `/api/audit?actorUserId=${deskId}&ticketId=${ticketId}`,
      headers: ownerCookie(),
    });
    expect(byDesk.statusCode).toBe(200);
    expect((byDesk.json() as AuditListBody).events).toHaveLength(0);

    const byCustomer = await app.inject({
      method: "GET",
      url: `/api/audit?customerId=${customerId}&ticketId=${ticketId}`,
      headers: ownerCookie(),
    });
    expect(byCustomer.statusCode).toBe(200);
    expect(
      (byCustomer.json() as AuditListBody).events.some((event) => event.action === "TICKET_CREATED"),
    ).toBe(true);
  });

  it("returns 403 for Front Desk", async () => {
    const denied = await app.inject({
      method: "GET",
      url: "/api/audit",
      headers: { cookie: cookies.desk },
    });
    expect(denied.statusCode).toBe(403);
    expect((denied.json() as ErrorBody).error.code).toBe("FORBIDDEN");
  });

  it("excludes an older event from today's Dhaka window", async () => {
    const today = dhakaToday();
    const todayList = await app.inject({
      method: "GET",
      url: `/api/audit?from=${today}&to=${today}`,
      headers: ownerCookie(),
    });
    expect(todayList.statusCode).toBe(200);
    const todayEvents = (todayList.json() as AuditListBody).events;
    expect(todayEvents.some((event) => event.id === oldEventId)).toBe(false);
    expect(
      todayEvents.some((event) => event.action === "TICKET_CREATED" && event.ticketId === ticketId),
    ).toBe(true);

    const oldList = await app.inject({
      method: "GET",
      url: "/api/audit?from=2020-01-15&to=2020-01-15",
      headers: ownerCookie(),
    });
    expect(oldList.statusCode).toBe(200);
    const oldEvents = (oldList.json() as AuditListBody).events;
    expect(oldEvents.map((event) => event.id)).toContain(oldEventId);
    expect(oldEvents.some((event) => event.ticketId === ticketId)).toBe(false);
  });

  it("redacts password and devicePasscode on the list API", async () => {
    const listed = await app.inject({
      method: "GET",
      url: "/api/audit?action=SETTINGS_CHANGED",
      headers: ownerCookie(),
    });
    expect(listed.statusCode).toBe(200);
    expect(listed.body).not.toContain("leak-me");
    expect(listed.body).not.toContain("device-pass-leak");
    const planted = (listed.json() as AuditListBody).events.find((event) => event.id === secretEventId);
    expect(planted?.after).toEqual({
      password: "[redacted]",
      devicePasscode: "[redacted]",
      note: "ok",
    });
  });

  it("hides another shop's events and ticket timeline", async () => {
    const listed = await app.inject({
      method: "GET",
      url: "/api/audit?page=1",
      headers: ownerCookie(),
    });
    expect(listed.statusCode).toBe(200);
    expect((listed.json() as AuditListBody).events.some((event) => event.id === foreignEventId)).toBe(
      false,
    );

    const hidden = await app.inject({
      method: "GET",
      url: `/api/audit/tickets/${otherTicketId}`,
      headers: ownerCookie(),
    });
    expect(hidden.statusCode).toBe(404);
    expect((hidden.json() as ErrorBody).error.code).toBe("NOT_FOUND");
  });

  it("returns a plain-language timeline for the ticket", async () => {
    const timeline = await app.inject({
      method: "GET",
      url: `/api/audit/tickets/${ticketId}`,
      headers: ownerCookie(),
    });
    expect(timeline.statusCode).toBe(200);
    const body = timeline.json() as TimelineBody;
    expect(body.events.some((event) => event.sentence === "Owner created this ticket")).toBe(true);
  });
});

describe("audit ui contract", () => {
  it("exports the nav item, empty state, and a real timeline", () => {
    const nav = fs.readFileSync(path.join(frontendRoot, "src/features/audit/nav.ts"), "utf8");
    expect(nav).toContain('href: "/audit"');
    expect(nav).toContain('label: "Audit"');
    expect(nav).toContain('permission: "audit.view"');

    const page = fs.readFileSync(path.join(frontendRoot, "src/app/(app)/audit/page.tsx"), "utf8");
    expect(page).toContain("No audit events for this filter.");
    expect(page).toContain("My activity");
    expect(page).not.toContain("<table");

    const timeline = fs.readFileSync(
      path.join(frontendRoot, "src/features/tickets/timeline.tsx"),
      "utf8",
    );
    expect(timeline).toContain("export function Timeline");
    expect(timeline).toContain("/api/audit/tickets/");
    expect(timeline).toContain("<details");
    expect(timeline).not.toContain("return null");
  });
});
