import "../auth/env";

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import type { FastifyInstance } from "fastify";
import Fastify from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hashPassword } from "../../src/lib/auth";
import { db } from "../../src/lib/db";
import { AppError } from "../../src/lib/errors";
import authRoutes from "../../src/routes/auth/routes";
import ticketItemRoutes from "../../src/routes/tickets/[id]/route";
import ticketStatusRoutes from "../../src/routes/tickets/[id]/status/route";
import ticketRoutes from "../../src/routes/tickets/route";

const IMEI_A = "356938035643809";
const IMEI_B = "490154203237518";

type ErrorBody = { error: { code: string; message: string } };

type TicketBody = {
  id: string;
  ticketNo: string;
  claimCode: string;
  ticketType: string;
  status: string;
  title: string;
  priority: string;
  modelName: string | null;
  version: number;
  customerName: string;
  assignedToId: string | null;
  assigneeName: string | null;
  promisedAt: string | null;
  dueTotal: string;
  hasPasscode: boolean;
  passcode?: string;
  warnings?: string[];
  nextStatuses: string[];
  imei1?: string | null;
  softwareSubtype?: string | null;
  softwareTool?: string | null;
  softwareVersionNotes?: string | null;
  softwareOutcome?: string | null;
  softwareLegalAck?: boolean;
  estimateDecision?: string | null;
  estimateDecisionNote?: string | null;
  warrantyOfTicketId?: string | null;
  deliveryFrozen?: boolean;
  riskFlag?: string | null;
};

const STUBS: [string, string][] = [
  ["frontend/src/features/tickets/board.tsx", "BoardView"],
  ["frontend/src/features/tickets/list.tsx", "ListView"],
  ["frontend/src/features/tickets/tags-comments.tsx", "TagsComments"],
  ["frontend/src/features/tickets/intake-extras.tsx", "IntakeExtras"],
  ["frontend/src/features/tickets/attachments.tsx", "Attachments"],
  ["frontend/src/features/tickets/approval-software.tsx", "ApprovalSoftware"],
  ["frontend/src/features/tickets/billing-tab.tsx", "BillingTab"],
  ["frontend/src/features/tickets/payments-panel.tsx", "PaymentsPanel"],
  ["frontend/src/features/tickets/parts-tab.tsx", "PartsTab"],
  ["frontend/src/features/tickets/timeline.tsx", "Timeline"],
  ["frontend/src/features/tickets/whatsapp-actions.tsx", "WhatsAppActions"],
  ["frontend/src/features/tickets/print-menu.tsx", "PrintMenu"],
];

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

describe("ticket core", () => {
  const suffix = crypto.randomBytes(4).toString("hex");
  const password = "ticket-secret-1";
  const passcode = "2468";
  let shopId = "";
  let otherShopId = "";
  let ownerId = "";
  let techId = "";
  let customerId = "";
  let brandId = "";
  let modelId = "";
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
    await app.register(ticketItemRoutes);
    await app.register(ticketStatusRoutes);

    const shop = await db.shop.create({ data: { name: `ST-012 ${suffix}` } });
    shopId = shop.id;
    const other = await db.shop.create({ data: { name: `ST-012 other ${suffix}` } });
    otherShopId = other.id;
    await db.shopSettings.create({
      data: { shopId, imeiRequiredMode: "WARN", defaultPromiseHours: 24 },
    });
    await db.shopSettings.create({ data: { shopId: otherShopId } });

    const users = [
      ["own", "OWNER"],
      ["mgr", "MANAGER"],
      ["desk", "FRONT_DESK"],
      ["tech", "TECHNICIAN"],
    ] as const;
    for (const [name, role] of users) {
      const user = await db.user.create({
        data: {
          shopId,
          username: `${name}-${suffix}`,
          fullName: name,
          role,
          passwordHash: await hashPassword(password),
        },
      });
      if (role === "OWNER") ownerId = user.id;
      if (role === "TECHNICIAN") techId = user.id;
    }
    const otherUser = await db.user.create({
      data: {
        shopId: otherShopId,
        username: `other-${suffix}`,
        fullName: "other",
        role: "OWNER",
        passwordHash: await hashPassword(password),
      },
    });
    const customer = await db.customer.create({
      data: {
        shopId,
        name: `Customer ${suffix}`,
        phonePrimary: `01819${suffix}`,
        createdById: ownerId,
      },
    });
    customerId = customer.id;
    const otherCustomer = await db.customer.create({
      data: { shopId: otherShopId, name: `Other ${suffix}`, createdById: otherUser.id },
    });
    const brand = await db.brand.create({
      data: { shopId, name: `Brand ${suffix}` },
    });
    brandId = brand.id;
    const model = await db.deviceModel.create({
      data: { shopId, brandId, name: `Model ${suffix}` },
    });
    modelId = model.id;
    await db.ticket.create({
      data: {
        shopId: otherShopId,
        ticketNo: `ST-OTHER-${suffix}`,
        claimCode: "G-900",
        ticketType: "SALE_PRODUCT",
        title: `Other shop ${suffix}`,
        customerId: otherCustomer.id,
        createdById: otherUser.id,
      },
    });

    for (const name of ["own", "mgr", "desk", "tech"]) {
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
  }, 60_000);

  afterAll(async () => {
    const shops = [shopId, otherShopId].filter(Boolean);
    if (shops.length > 0) {
      await db.ticket.updateMany({
        where: { shopId: { in: shops } },
        data: { warrantyOfTicketId: null },
      });
      await db.ticket.deleteMany({ where: { shopId: { in: shops } } });
      await db.ticketDailyCounter.deleteMany({ where: { shopId: { in: shops } } });
      await db.deviceModel.deleteMany({ where: { shopId: { in: shops } } });
      await db.brand.deleteMany({ where: { shopId: { in: shops } } });
      await db.customer.deleteMany({ where: { shopId: { in: shops } } });
      await db.auditEvent.deleteMany({ where: { shopId: { in: shops } } });
      await db.session.deleteMany({ where: { user: { shopId: { in: shops } } } });
      await db.shopSettings.deleteMany({ where: { shopId: { in: shops } } });
      await db.user.deleteMany({ where: { shopId: { in: shops } } });
      await db.shop.deleteMany({ where: { id: { in: shops } } });
    }
    if (app) await app.close();
    await db.$disconnect();
  });

  function asRole(role: "own" | "mgr" | "desk" | "tech") {
    return { cookie: cookies[role] };
  }

  function hardware(title: string, extra: Record<string, unknown> = {}) {
    return {
      customerId,
      ticketType: "SERVICE_HARDWARE",
      title,
      brandId,
      modelId,
      imei1: IMEI_A,
      ...extra,
    };
  }

  async function postTicket(role: "own" | "mgr" | "desk" | "tech", body: Record<string, unknown>) {
    return app.inject({
      method: "POST",
      url: "/api/tickets",
      headers: asRole(role),
      payload: body,
    });
  }

  it("gives two same-day creates different ticket numbers and claim codes", async () => {
    const [first, second] = await Promise.all([
      postTicket("own", hardware(`Screen ${suffix}`)),
      postTicket("own", hardware(`Battery ${suffix}`, { imei1: IMEI_B })),
    ]);
    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);
    const a = first.json() as TicketBody;
    const b = second.json() as TicketBody;
    expect(a.ticketNo).toMatch(/^ST-\d{8}-\d{4}$/);
    expect(b.ticketNo).toMatch(/^ST-\d{8}-\d{4}$/);
    expect(a.claimCode).toMatch(/^G-\d{3,}$/);
    expect(b.claimCode).toMatch(/^G-\d{3,}$/);
    expect(a.ticketNo).not.toBe(b.ticketNo);
    expect(a.claimCode).not.toBe(b.claimCode);
    expect(a.ticketNo.slice(0, 11)).toBe(b.ticketNo.slice(0, 11));
    expect(Number(a.ticketNo.slice(-4))).toBe(Number(a.claimCode.slice(2)));
    expect(Number(b.ticketNo.slice(-4))).toBe(Number(b.claimCode.slice(2)));
    expect(a.promisedAt).toBeTruthy();
    expect(a.dueTotal).toBe("0.00");
    const created = await db.auditEvent.count({
      where: { ticketId: a.id, action: "TICKET_CREATED" },
    });
    expect(created).toBe(1);
  });

  it("rejects RECEIVED to DELIVERED and omits that button target", async () => {
    const created = await postTicket("own", hardware(`Jump ${suffix}`, { imei1: IMEI_B }));
    expect(created.statusCode).toBe(200);
    const ticket = created.json() as TicketBody;
    expect(ticket.nextStatuses).toContain("DIAGNOSING");
    expect(ticket.nextStatuses).not.toContain("DELIVERED");

    const jumped = await app.inject({
      method: "POST",
      url: `/api/tickets/${ticket.id}/status`,
      headers: asRole("own"),
      payload: { to: "DELIVERED", version: ticket.version },
    });
    expect(jumped.statusCode).toBe(409);
    expect((jumped.json() as ErrorBody).error.code).toBe("BAD_STATE");
    const row = await db.ticket.findUnique({ where: { id: ticket.id } });
    expect(row?.status).toBe("RECEIVED");
  });

  it("accepts RECEIVED to READY when each call sends the latest version", async () => {
    const created = await postTicket("desk", hardware(`Chain ${suffix}`));
    expect(created.statusCode).toBe(200);
    let ticket = created.json() as TicketBody;
    for (const to of ["DIAGNOSING", "IN_PROGRESS", "QC", "READY"] as const) {
      const moved = await app.inject({
        method: "POST",
        url: `/api/tickets/${ticket.id}/status`,
        headers: asRole("desk"),
        payload: { to, version: ticket.version, note: to },
      });
      expect(moved.statusCode).toBe(200);
      ticket = moved.json() as TicketBody;
      expect(ticket.status).toBe(to);
    }
    const history = await db.ticketStatusHistory.count({ where: { ticketId: ticket.id } });
    expect(history).toBe(4);
    const audits = await db.auditEvent.count({
      where: { ticketId: ticket.id, action: "TICKET_STATUS_CHANGED" },
    });
    expect(audits).toBe(4);
  });

  it("returns CONFLICT for a stale version and leaves the row unchanged", async () => {
    const created = await postTicket("own", hardware(`Lock ${suffix}`, { imei1: IMEI_B }));
    expect(created.statusCode).toBe(200);
    const ticket = created.json() as TicketBody;
    const saved = await app.inject({
      method: "PATCH",
      url: `/api/tickets/${ticket.id}`,
      headers: asRole("own"),
      payload: { version: ticket.version, title: `Locked ${suffix}` },
    });
    expect(saved.statusCode).toBe(200);
    const stale = await app.inject({
      method: "PATCH",
      url: `/api/tickets/${ticket.id}`,
      headers: asRole("own"),
      payload: { version: ticket.version, title: `Lost ${suffix}` },
    });
    expect(stale.statusCode).toBe(409);
    expect((stale.json() as ErrorBody).error.code).toBe("CONFLICT");
    const row = await db.ticket.findUnique({ where: { id: ticket.id } });
    expect(row?.title).toBe(`Locked ${suffix}`);
    expect(row?.version).toBe(ticket.version + 1);
  });

  it("rejects cancel without a reason", async () => {
    const created = await postTicket("own", hardware(`Cancel ${suffix}`));
    expect(created.statusCode).toBe(200);
    const ticket = created.json() as TicketBody;
    const cancelled = await app.inject({
      method: "POST",
      url: `/api/tickets/${ticket.id}/status`,
      headers: asRole("own"),
      payload: { to: "CANCELLED", version: ticket.version, note: "" },
    });
    expect(cancelled.statusCode).toBe(400);
    expect((cancelled.json() as ErrorBody).error.code).toBe("VALIDATION");
    const row = await db.ticket.findUnique({ where: { id: ticket.id } });
    expect(row?.status).toBe("RECEIVED");
    expect(row?.cancelledAt).toBeNull();
  });

  it("creates a product sale without an IMEI", async () => {
    const created = await postTicket("desk", {
      customerId,
      ticketType: "SALE_PRODUCT",
      title: `Glass ${suffix}`,
    });
    expect(created.statusCode).toBe(200);
    const ticket = created.json() as TicketBody;
    expect(ticket.ticketType).toBe("SALE_PRODUCT");
    expect(ticket.imei1 ?? null).toBeNull();
    expect(ticket.ticketNo).toMatch(/^ST-\d{8}-\d{4}$/);
  });

  it("forbids a technician from assigning on create or patch", async () => {
    const title = `Assign ${suffix}`;
    const created = await postTicket(
      "tech",
      hardware(title, { assignedToId: techId, imei1: IMEI_B }),
    );
    expect(created.statusCode).toBe(403);
    expect((created.json() as ErrorBody).error.code).toBe("FORBIDDEN");
    const rows = await db.ticket.count({ where: { shopId, title } });
    expect(rows).toBe(0);

    const open = await postTicket("own", hardware(`Unassigned ${suffix}`, { imei1: IMEI_A }));
    expect(open.statusCode).toBe(200);
    const ticket = open.json() as TicketBody;
    const patched = await app.inject({
      method: "PATCH",
      url: `/api/tickets/${ticket.id}`,
      headers: asRole("tech"),
      payload: { version: ticket.version, assignedToId: techId },
    });
    expect(patched.statusCode).toBe(403);
    expect((patched.json() as ErrorBody).error.code).toBe("FORBIDDEN");
    const row = await db.ticket.findUnique({ where: { id: ticket.id } });
    expect(row?.assignedToId).toBeNull();
    expect(row?.version).toBe(ticket.version);
  });

  it("stores the passcode as ciphertext and reveals it only to owner, manager, or the assignee", async () => {
    const created = await postTicket(
      "own",
      hardware(`Secret ${suffix}`, { passcode, assignedToId: techId, imei1: IMEI_B }),
    );
    expect(created.statusCode).toBe(200);
    const ticket = created.json() as TicketBody;
    const row = await db.ticket.findUnique({ where: { id: ticket.id } });
    expect(row?.devicePasscodeEnc).toBeTruthy();
    expect(row?.devicePasscodeEnc).not.toBe(passcode);
    expect(row?.devicePasscodeEnc).not.toContain(passcode);

    const desk = await app.inject({
      method: "GET",
      url: `/api/tickets/${ticket.id}`,
      headers: asRole("desk"),
    });
    expect(desk.statusCode).toBe(200);
    const deskBody = desk.json() as TicketBody;
    expect(deskBody.hasPasscode).toBe(true);
    expect(deskBody.passcode).toBeUndefined();

    for (const role of ["own", "mgr", "tech"] as const) {
      const allowed = await app.inject({
        method: "GET",
        url: `/api/tickets/${ticket.id}`,
        headers: asRole(role),
      });
      expect(allowed.statusCode).toBe(200);
      expect((allowed.json() as TicketBody).passcode).toBe(passcode);
    }

    const audits = await db.auditEvent.findMany({ where: { ticketId: ticket.id } });
    expect(audits.some((event) => event.action === "TICKET_CREATED")).toBe(true);
    expect(audits.some((event) => event.action === "TICKET_ASSIGNED")).toBe(true);
    expect(JSON.stringify(audits)).not.toContain(passcode);
  });

  it("exports a named component from each stub view", () => {
    const root = path.resolve(__dirname, "../../..");
    for (const [file, name] of STUBS) {
      const source = fs.readFileSync(path.join(root, file), "utf8");
      expect(source).toMatch(new RegExp(`export function ${name}\\b`));
    }
  });

  it("filters tickets and enforces warranty, software, IMEI, shop, frozen delivery, and risk flag", async () => {
    const tagged = await postTicket("own", hardware(`Tagged ${suffix}`, { imei1: IMEI_B }));
    expect(tagged.statusCode).toBe(200);
    const taggedBody = tagged.json() as TicketBody;
    await db.ticketTag.create({
      data: { ticketId: taggedBody.id, tag: `water-${suffix}` },
    });
    const duplicate = await postTicket("own", hardware(`Open IMEI ${suffix}`, { imei1: IMEI_B }));
    expect(duplicate.statusCode).toBe(200);
    expect((duplicate.json() as TicketBody).warnings ?? []).toContain("OPEN_IMEI_EXISTS");

    const byNumber = await app.inject({
      method: "GET",
      url: `/api/tickets?q=${encodeURIComponent(taggedBody.ticketNo)}`,
      headers: asRole("desk"),
    });
    expect(byNumber.statusCode).toBe(200);
    const numberRows = (byNumber.json() as { tickets: TicketBody[] }).tickets;
    expect(numberRows.map((row) => row.id)).toEqual([taggedBody.id]);
    expect(numberRows[0]?.priority).toBe("NORMAL");
    expect(numberRows[0]?.modelName).toBe(`Model ${suffix}`);
    expect(numberRows[0]?.title).toBe(`Tagged ${suffix}`);

    await db.ticket.update({
      where: { id: taggedBody.id },
      data: { priority: "RUSH" },
    });
    const rushList = await app.inject({
      method: "GET",
      url: `/api/tickets?q=${encodeURIComponent(taggedBody.ticketNo)}`,
      headers: asRole("desk"),
    });
    expect(rushList.statusCode).toBe(200);
    const rushRows = (rushList.json() as { tickets: TicketBody[] }).tickets;
    expect(rushRows[0]?.priority).toBe("RUSH");
    expect(rushRows[0]?.modelName || rushRows[0]?.title).toBe(`Model ${suffix}`);

    const byPhone = await app.inject({
      method: "GET",
      url: `/api/tickets?q=${encodeURIComponent(`01819${suffix}`)}&status=RECEIVED`,
      headers: asRole("desk"),
    });
    expect(byPhone.statusCode).toBe(200);
    expect(
      (byPhone.json() as { tickets: TicketBody[] }).tickets.some((row) => row.id === taggedBody.id),
    ).toBe(true);

    const byTag = await app.inject({
      method: "GET",
      url: `/api/tickets?tag=${encodeURIComponent(`water-${suffix}`)}`,
      headers: asRole("desk"),
    });
    expect(byTag.statusCode).toBe(200);
    expect((byTag.json() as { tickets: TicketBody[] }).tickets.map((row) => row.id)).toEqual([
      taggedBody.id,
    ]);

    const byType = await app.inject({
      method: "GET",
      url: "/api/tickets?ticketType=SALE_PRODUCT",
      headers: asRole("desk"),
    });
    expect(byType.statusCode).toBe(200);
    const typeRows = (byType.json() as { tickets: TicketBody[] }).tickets;
    expect(typeRows.some((row) => row.title === `Glass ${suffix}`)).toBe(true);
    expect(typeRows.some((row) => row.id === taggedBody.id)).toBe(false);

    const byAssignee = await app.inject({
      method: "GET",
      url: `/api/tickets?assignedToId=${encodeURIComponent(techId)}`,
      headers: asRole("desk"),
    });
    expect(byAssignee.statusCode).toBe(200);
    const assigneeRows = (byAssignee.json() as { tickets: TicketBody[] }).tickets;
    expect(assigneeRows.length).toBeGreaterThan(0);
    expect(assigneeRows.every((row) => row.assignedToId === techId)).toBe(true);
    expect(assigneeRows.some((row) => row.id === taggedBody.id)).toBe(false);

    const otherId = (
      await db.ticket.findFirst({
        where: { shopId: otherShopId, title: `Other shop ${suffix}` },
      })
    )?.id;
    const hidden = await app.inject({
      method: "GET",
      url: `/api/tickets/${otherId}`,
      headers: asRole("own"),
    });
    expect(hidden.statusCode).toBe(404);
    expect((hidden.json() as ErrorBody).error.code).toBe("NOT_FOUND");

    const software = await postTicket("own", {
      customerId,
      ticketType: "SERVICE_SOFTWARE",
      title: `Flash ${suffix}`,
      brandId,
      modelId,
      softwareSubtype: "FLASH",
      softwareTool: "DFT",
      softwareVersionNotes: "v1 to v2",
      softwareOutcome: "SUCCESS",
      softwareLegalAck: true,
    });
    expect(software.statusCode).toBe(200);
    const softwareBody = software.json() as TicketBody;
    expect(softwareBody.softwareSubtype).toBe("FLASH");
    expect(softwareBody.softwareTool).toBe("DFT");
    expect(softwareBody.softwareVersionNotes).toBe("v1 to v2");
    expect(softwareBody.softwareOutcome).toBe("SUCCESS");
    expect(softwareBody.softwareLegalAck).toBe(true);

    const decisionPatch = await app.inject({
      method: "PATCH",
      url: `/api/tickets/${softwareBody.id}`,
      headers: asRole("own"),
      payload: {
        version: softwareBody.version,
        estimateDecision: "APPROVED",
        estimateDecisionNote: "Customer agreed by phone",
      },
    });
    expect(decisionPatch.statusCode).toBe(200);
    const decidedBody = decisionPatch.json() as TicketBody;
    expect(decidedBody.estimateDecision).toBe("APPROVED");
    expect(decidedBody.estimateDecisionNote).toBe("Customer agreed by phone");
    expect(decidedBody.version).toBe(softwareBody.version + 1);
    const decidedRow = await db.ticket.findUnique({
      where: { id: softwareBody.id },
    });
    expect(decidedRow?.estimateDecision).toBe("APPROVED");
    expect(decidedRow?.estimateDecisionNote).toBe("Customer agreed by phone");
    expect(decidedRow?.estimateDecidedAt).not.toBeNull();

    const warranty = await postTicket("own", {
      ...hardware(`Warranty ${suffix}`, { imei1: IMEI_A }),
      warrantyOfTicketId: taggedBody.id,
    });
    expect(warranty.statusCode).toBe(200);
    expect((warranty.json() as TicketBody).warrantyOfTicketId).toBe(taggedBody.id);

    await db.shopSettings.update({
      where: { shopId },
      data: { imeiRequiredMode: "REQUIRED" },
    });
    try {
      const missing = await postTicket("own", {
        customerId,
        ticketType: "SERVICE_HARDWARE",
        title: `Need IMEI ${suffix}`,
        brandId,
        modelId,
      });
      expect(missing.statusCode).toBe(400);
      expect((missing.json() as ErrorBody).error.code).toBe("VALIDATION");
      expect(
        await db.ticket.count({ where: { shopId, title: `Need IMEI ${suffix}` } }),
      ).toBe(0);
    } finally {
      await db.shopSettings.update({
        where: { shopId },
        data: { imeiRequiredMode: "WARN" },
      });
    }

    const frozen = await app.inject({
      method: "PATCH",
      url: `/api/tickets/${taggedBody.id}`,
      headers: asRole("desk"),
      payload: { version: taggedBody.version, deliveryFrozen: true },
    });
    expect(frozen.statusCode).toBe(403);
    expect((frozen.json() as ErrorBody).error.code).toBe("FORBIDDEN");
    const stillOpen = await db.ticket.findUnique({ where: { id: taggedBody.id } });
    expect(stillOpen?.deliveryFrozen).toBe(false);
    expect(stillOpen?.version).toBe(taggedBody.version);

    const flagged = await app.inject({
      method: "PATCH",
      url: `/api/tickets/${softwareBody.id}`,
      headers: asRole("desk"),
      payload: { version: decidedBody.version, riskFlag: "stolen" },
    });
    expect(flagged.statusCode).toBe(403);
    expect((flagged.json() as ErrorBody).error.code).toBe("FORBIDDEN");
    const unflagged = await db.ticket.findUnique({ where: { id: softwareBody.id } });
    expect(unflagged?.riskFlag).toBeNull();
    expect(unflagged?.version).toBe(decidedBody.version);

    const ownerFlag = await app.inject({
      method: "PATCH",
      url: `/api/tickets/${softwareBody.id}`,
      headers: asRole("own"),
      payload: { version: decidedBody.version, riskFlag: "stolen" },
    });
    expect(ownerFlag.statusCode).toBe(200);
    expect((ownerFlag.json() as TicketBody).riskFlag).toBe("stolen");
  });
});
