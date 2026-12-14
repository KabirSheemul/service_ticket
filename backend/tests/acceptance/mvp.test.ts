import "../auth/env";

import crypto from "node:crypto";

import type { FastifyInstance } from "fastify";
import Fastify from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hashPassword } from "../../src/lib/auth";
import { db } from "../../src/lib/db";
import { AppError } from "../../src/lib/errors";
import authRoutes from "../../src/routes/auth/routes";
import auditRoutes from "../../src/routes/audit/routes";
import customerRoutes from "../../src/routes/customers/routes";
import voidRoutes from "../../src/routes/payments/[id]/void/route";
import staffRoutes from "../../src/routes/staff/routes";
import commentRoutes from "../../src/routes/tickets/[id]/comments/route";
import deliverRoutes from "../../src/routes/tickets/[id]/deliver/route";
import itemRoutes from "../../src/routes/tickets/[id]/items/route";
import partsRoutes from "../../src/routes/tickets/[id]/parts/route";
import paymentRoutes from "../../src/routes/tickets/[id]/payments/route";
import ticketIdRoutes from "../../src/routes/tickets/[id]/route";
import statusRoutes from "../../src/routes/tickets/[id]/status/route";
import ticketRoutes from "../../src/routes/tickets/route";

type RoleKey = "own" | "mgr" | "desk" | "tech";

type TicketJson = {
  id: string;
  claimCode: string;
  status: string;
  version: number;
  dueTotal: string;
};

type BillingJson = {
  netPayable: string;
  paidTotal: string;
  dueTotal: string;
  version: number;
};

type PaymentJson = {
  payment: { id: string; amount: string };
  dueTotal: string;
  paidTotal: string;
};

type ErrorBody = { error: { code: string } };

const IMEI = "490154203237518";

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

describe("ST-030 MVP acceptance rules", () => {
  const suffix = crypto.randomBytes(4).toString("hex");
  const password = "acceptance-secret-1";
  const phone = `01711${suffix}`;
  let shopId = "";
  let techId = "";
  let brandId = "";
  let modelId = "";
  let app: FastifyInstance;
  const cookies: Record<RoleKey, string> = { own: "", mgr: "", desk: "", tech: "" };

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
    await app.register(customerRoutes);
    await app.register(staffRoutes);
    await app.register(ticketRoutes);
    await app.register(ticketIdRoutes);
    await app.register(statusRoutes);
    await app.register(commentRoutes);
    await app.register(itemRoutes);
    await app.register(partsRoutes);
    await app.register(paymentRoutes);
    await app.register(deliverRoutes);
    await app.register(voidRoutes);
    await app.register(auditRoutes);

    const shop = await db.shop.create({ data: { name: `ST-030 ${suffix}` } });
    shopId = shop.id;
    await db.shopSettings.create({
      data: {
        shopId,
        stockDeductOn: "ON_ADD",
        technicianCanCollectPay: true,
        allowCreditDelivery: true,
        imeiRequiredMode: "WARN",
      },
    });

    const roles: { key: RoleKey; role: "OWNER" | "MANAGER" | "FRONT_DESK" | "TECHNICIAN" }[] =
      [
        { key: "own", role: "OWNER" },
        { key: "mgr", role: "MANAGER" },
        { key: "desk", role: "FRONT_DESK" },
        { key: "tech", role: "TECHNICIAN" },
      ];
    for (const row of roles) {
      const user = await db.user.create({
        data: {
          shopId,
          username: `${row.key}-${suffix}`,
          fullName: row.role,
          role: row.role,
          passwordHash: await hashPassword(password),
        },
      });
      if (row.key === "tech") techId = user.id;
    }

    const brand = await db.brand.create({
      data: { shopId, name: `Samsung ${suffix}` },
    });
    brandId = brand.id;
    const model = await db.deviceModel.create({
      data: { shopId, brandId, name: "Galaxy A15" },
    });
    modelId = model.id;

    for (const key of ["own", "mgr", "desk", "tech"] as const) {
      const response = await app.inject({
        method: "POST",
        url: "/api/auth/login",
        payload: { username: `${key}-${suffix}`, password },
      });
      expect(response.statusCode, response.body).toBe(200);
      const token = sessionToken(cookieHeader(response.headers));
      expect(token).toBeTruthy();
      cookies[key] = `st_session=${token}`;
    }
  }, 60_000);

  afterAll(async () => {
    if (shopId) {
      await db.stockMovement.deleteMany({ where: { shopId } });
      await db.payment.deleteMany({ where: { shopId } });
      await db.ticketComment.deleteMany({ where: { ticket: { shopId } } });
      await db.ticketStatusHistory.deleteMany({ where: { ticket: { shopId } } });
      await db.ticketTag.deleteMany({ where: { ticket: { shopId } } });
      await db.ticketAttachment.deleteMany({ where: { ticket: { shopId } } });
      await db.ticketItem.deleteMany({ where: { shopId } });
      await db.auditEvent.deleteMany({ where: { shopId } });
      await db.ticket.deleteMany({ where: { shopId } });
      await db.ticketDailyCounter.deleteMany({ where: { shopId } });
      await db.product.deleteMany({ where: { shopId } });
      await db.deviceModel.deleteMany({ where: { shopId } });
      await db.brand.deleteMany({ where: { shopId } });
      await db.session.deleteMany({ where: { user: { shopId } } });
      await db.customer.deleteMany({ where: { shopId } });
      await db.user.deleteMany({ where: { shopId } });
      await db.shopSettings.deleteMany({ where: { shopId } });
      await db.shop.deleteMany({ where: { id: shopId } });
    }
    if (app) await app.close();
    await db.$disconnect();
  });

  function send(
    role: RoleKey,
    method: "GET" | "POST",
    url: string,
    payload?: Record<string, unknown>,
  ) {
    return app.inject({
      method,
      url,
      headers: { cookie: cookies[role] },
      payload,
    });
  }

  async function createCustomer(): Promise<string> {
    const response = await send("desk", "POST", "/api/customers", {
      name: `Rahim ${suffix}`,
      phonePrimary: phone,
      customerType: "WALK_IN",
    });
    expect(response.statusCode, response.body).toBe(200);
    return (response.json() as { id: string }).id;
  }

  async function createSale(customerId: string): Promise<TicketJson> {
    const response = await send("desk", "POST", "/api/tickets", {
      customerId,
      ticketType: "SALE_PRODUCT",
      title: "Counter sale",
    });
    expect(response.statusCode, response.body).toBe(200);
    return response.json() as TicketJson;
  }

  async function createRepair(customerId: string): Promise<TicketJson> {
    const response = await send("desk", "POST", "/api/tickets", {
      customerId,
      ticketType: "SERVICE_HARDWARE",
      title: "No power",
      brandId,
      modelId,
      imei1: IMEI,
      assignedToId: techId,
    });
    expect(response.statusCode, response.body).toBe(200);
    return response.json() as TicketJson;
  }

  async function ticketVersion(id: string): Promise<number> {
    const response = await send("desk", "GET", `/api/tickets/${id}`);
    expect(response.statusCode, response.body).toBe(200);
    return (response.json() as TicketJson).version;
  }

  it("opens a returning customer's ticket with a claim code", async () => {
    const customerId = await createCustomer();
    const first = await createSale(customerId);
    expect(first.claimCode.length).toBeGreaterThan(0);

    const search = await send("desk", "GET", `/api/customers?q=${phone}`);
    expect(search.statusCode, search.body).toBe(200);
    const customers = (search.json() as { customers: { id: string }[] }).customers;
    expect(customers.some((row) => row.id === customerId)).toBe(true);

    const repair = await createRepair(customerId);
    expect(repair.status).toBe("RECEIVED");
    expect(repair.claimCode.length).toBeGreaterThan(0);
    expect(repair.claimCode).not.toBe(first.claimCode);
  });

  it("moves an assigned ticket to Ready with a note and decreases ON_ADD stock", async () => {
    const settings = await db.shopSettings.findUniqueOrThrow({ where: { shopId } });
    expect(settings.stockDeductOn).toBe("ON_ADD");

    const customerId = await createCustomer();
    const ticket = await createRepair(customerId);
    const noted = await send("tech", "POST", `/api/tickets/${ticket.id}/comments`, {
      body: "Screen replaced",
      isInternal: true,
    });
    expect(noted.statusCode, noted.body).toBe(200);

    const product = await db.product.create({
      data: {
        shopId,
        sku: `PORT-${suffix}`,
        name: "Charging port",
        category: "SPARE_PART",
        sellPrice: "350.00",
        costPrice: "120.00",
        stockQty: "5.00",
        lowStockThreshold: "1.00",
      },
    });
    const issued = await send("tech", "POST", `/api/tickets/${ticket.id}/parts`, {
      productId: product.id,
      qty: "1.00",
    });
    expect(issued.statusCode, issued.body).toBe(200);
    const stock = await db.product.findUniqueOrThrow({ where: { id: product.id } });
    expect(stock.stockQty.toFixed(2)).toBe("4.00");

    const toProgress = await send("tech", "POST", `/api/tickets/${ticket.id}/status`, {
      to: "IN_PROGRESS",
      note: "Started repair",
      version: await ticketVersion(ticket.id),
    });
    expect(toProgress.statusCode, toProgress.body).toBe(200);

    const toReady = await send("tech", "POST", `/api/tickets/${ticket.id}/status`, {
      to: "READY",
      note: "Ready for pickup",
      version: await ticketVersion(ticket.id),
    });
    expect(toReady.statusCode, toReady.body).toBe(200);
    expect((toReady.json() as TicketJson).status).toBe("READY");

    const history = await db.ticketStatusHistory.findFirst({
      where: { ticketId: ticket.id, toStatus: "READY" },
    });
    expect(history?.note).toBe("Ready for pickup");
  });

  it("lets a technician edit open billing and returns 403 after delivery", async () => {
    const customerId = await createCustomer();
    const ticket = await createSale(customerId);
    const added = await send("tech", "POST", `/api/tickets/${ticket.id}/items`, {
      itemType: "LABOR",
      description: "Fit glass",
      qty: "1.00",
      unitPrice: "150.00",
    });
    expect(added.statusCode, added.body).toBe(200);

    const delivered = await send("own", "POST", `/api/tickets/${ticket.id}/deliver`, {
      version: await ticketVersion(ticket.id),
    });
    expect(delivered.statusCode, delivered.body).toBe(200);

    const lateItem = await send("tech", "POST", `/api/tickets/${ticket.id}/items`, {
      itemType: "LABOR",
      description: "Late",
      qty: "1.00",
      unitPrice: "10.00",
    });
    expect(lateItem.statusCode).toBe(403);
    expect((lateItem.json() as ErrorBody).error.code).toBe("FORBIDDEN");

    const latePay = await send("tech", "POST", `/api/tickets/${ticket.id}/payments`, {
      method: "CASH",
      amount: "10.00",
    });
    expect(latePay.statusCode).toBe(403);
    expect((latePay.json() as ErrorBody).error.code).toBe("FORBIDDEN");
  });

  it("lets the owner filter the audit log to the status change and the payment", async () => {
    const customerId = await createCustomer();
    const ticket = await createSale(customerId);
    const added = await send("tech", "POST", `/api/tickets/${ticket.id}/items`, {
      itemType: "PRODUCT",
      description: "Tempered glass",
      qty: "1.00",
      unitPrice: "150.00",
    });
    expect(added.statusCode, added.body).toBe(200);

    const moved = await send("tech", "POST", `/api/tickets/${ticket.id}/status`, {
      to: "IN_PROGRESS",
      note: "Packing",
      version: await ticketVersion(ticket.id),
    });
    expect(moved.statusCode, moved.body).toBe(200);

    const paid = await send("tech", "POST", `/api/tickets/${ticket.id}/payments`, {
      method: "CASH",
      amount: "150.00",
    });
    expect(paid.statusCode, paid.body).toBe(200);

    const statusLog = await send(
      "own",
      "GET",
      `/api/audit?ticketId=${ticket.id}&action=TICKET_STATUS_CHANGED`,
    );
    expect(statusLog.statusCode, statusLog.body).toBe(200);
    const statusEvents = (statusLog.json() as { events: { action: string }[] }).events;
    expect(statusEvents.length).toBeGreaterThan(0);
    expect(statusEvents.every((row) => row.action === "TICKET_STATUS_CHANGED")).toBe(true);

    const paymentLog = await send(
      "own",
      "GET",
      `/api/audit?ticketId=${ticket.id}&action=PAYMENT_COLLECTED`,
    );
    expect(paymentLog.statusCode, paymentLog.body).toBe(200);
    const paymentEvents = (paymentLog.json() as { events: { action: string }[] }).events;
    expect(paymentEvents.length).toBeGreaterThan(0);
    expect(paymentEvents.every((row) => row.action === "PAYMENT_COLLECTED")).toBe(true);
  });

  it("reconciles advance plus a later payment with net, and due after a void", async () => {
    const customerId = await createCustomer();
    const ticket = await createSale(customerId);
    const added = await send("tech", "POST", `/api/tickets/${ticket.id}/items`, {
      itemType: "LABOR",
      description: "Repair",
      qty: "1.00",
      unitPrice: "800.00",
    });
    expect(added.statusCode, added.body).toBe(200);
    expect((added.json() as BillingJson).netPayable).toBe("800.00");

    const advance = await send("tech", "POST", `/api/tickets/${ticket.id}/payments`, {
      method: "CASH",
      amount: "300.00",
    });
    expect(advance.statusCode, advance.body).toBe(200);
    const advanceBody = advance.json() as PaymentJson;

    const later = await send("desk", "POST", `/api/tickets/${ticket.id}/payments`, {
      method: "CASH",
      amount: "500.00",
    });
    expect(later.statusCode, later.body).toBe(200);
    const laterBody = later.json() as PaymentJson;
    expect(laterBody.paidTotal).toBe("800.00");
    expect(laterBody.dueTotal).toBe("0.00");

    const billing = await send("desk", "GET", `/api/tickets/${ticket.id}/items`);
    expect(billing.statusCode, billing.body).toBe(200);
    const snapshot = billing.json() as BillingJson;
    expect(snapshot.netPayable).toBe("800.00");
    expect(snapshot.paidTotal).toBe("800.00");

    const voided = await send("own", "POST", `/api/payments/${advanceBody.payment.id}/void`, {
      reason: "Wrong amount",
    });
    expect(voided.statusCode, voided.body).toBe(200);
    const dueAfterVoid = (voided.json() as PaymentJson).dueTotal;
    expect(dueAfterVoid).toBe("300.00");

    const header = await send("own", "GET", `/api/tickets/${ticket.id}`);
    expect(header.statusCode, header.body).toBe(200);
    expect((header.json() as TicketJson).dueTotal).toBe(dueAfterVoid);
  });

  it("lets a manager create Front Desk and Technician users and forbids creating an Owner", async () => {
    const desk = await send("mgr", "POST", "/api/staff", {
      fullName: "New Desk",
      username: `new-desk-${suffix}`,
      role: "FRONT_DESK",
      temporaryPassword: `desk-${suffix}-pass`,
    });
    expect(desk.statusCode, desk.body).toBe(200);
    expect((desk.json() as { role: string }).role).toBe("FRONT_DESK");

    const tech = await send("mgr", "POST", "/api/staff", {
      fullName: "New Tech",
      username: `new-tech-${suffix}`,
      role: "TECHNICIAN",
      temporaryPassword: `tech-${suffix}-pass`,
    });
    expect(tech.statusCode, tech.body).toBe(200);
    expect((tech.json() as { role: string }).role).toBe("TECHNICIAN");

    const owner = await send("mgr", "POST", "/api/staff", {
      fullName: "New Owner",
      username: `new-own-${suffix}`,
      role: "OWNER",
      temporaryPassword: `own-${suffix}-pass`,
    });
    expect(owner.statusCode).toBe(403);
    expect((owner.json() as ErrorBody).error.code).toBe("FORBIDDEN");
  });
});
