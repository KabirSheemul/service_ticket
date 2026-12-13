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
import refundRoutes from "../../src/routes/payments/[id]/refund/route";
import voidRoutes from "../../src/routes/payments/[id]/void/route";
import deliverRoutes from "../../src/routes/tickets/[id]/deliver/route";
import paymentRoutes from "../../src/routes/tickets/[id]/payments/route";

type RoleKey = "own" | "desk" | "tech";

type PaymentJson = {
  id: string;
  entryType: string;
  method: string;
  amount: string;
  txid: string | null;
  voidedAt: string | null;
};

type PaymentResult = {
  payment: PaymentJson;
  dueTotal: string;
  paidTotal: string;
  paymentStatus: string;
  version: number;
};

type PaymentList = {
  payments: PaymentJson[];
  dueTotal: string;
  paidTotal: string;
  paymentStatus: string;
  version: number;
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

describe("billing payments", () => {
  const suffix = crypto.randomBytes(4).toString("hex");
  const password = "payments-secret-1";
  let shopId = "";
  let ownerId = "";
  let customerId = "";
  let payTicketId = "";
  let refundTicketId = "";
  let capTicketId = "";
  let creditTicketId = "";
  let frozenTicketId = "";
  let saleTicketId = "";
  let receivedTicketId = "";
  let closedTicketId = "";
  let app: FastifyInstance;
  const cookies: Record<RoleKey, string> = { own: "", desk: "", tech: "" };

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
    await app.register(paymentRoutes);
    await app.register(deliverRoutes);
    await app.register(voidRoutes);
    await app.register(refundRoutes);

    const shop = await db.shop.create({ data: { name: `ST-020 ${suffix}` } });
    shopId = shop.id;
    await db.shopSettings.create({
      data: {
        shopId,
        allowCreditDelivery: true,
        technicianCanCollectPay: true,
      },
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
    await db.user.create({
      data: {
        shopId,
        username: `desk-${suffix}`,
        fullName: "Front Desk",
        role: "FRONT_DESK",
        passwordHash: await hashPassword(password),
      },
    });
    await db.user.create({
      data: {
        shopId,
        username: `tech-${suffix}`,
        fullName: "Tech",
        role: "TECHNICIAN",
        passwordHash: await hashPassword(password),
      },
    });
    const customer = await db.customer.create({
      data: { shopId, name: `Customer ${suffix}`, createdById: ownerId },
    });
    customerId = customer.id;

    payTicketId = await createOpenTicket("PAY", "2000.00");
    refundTicketId = await createOpenTicket("REF", "2000.00");
    capTicketId = await createOpenTicket("CAP", "2000.00");
    creditTicketId = await createPricedTicket("CRD", "READY", "SERVICE_HARDWARE", "100.00", false);
    frozenTicketId = await createPricedTicket("FRZ", "READY", "SERVICE_HARDWARE", "80.00", true);
    saleTicketId = await createPricedTicket("SAL", "RECEIVED", "SALE_PRODUCT", "0.00", false);
    receivedTicketId = await createPricedTicket("RCV", "RECEIVED", "SERVICE_HARDWARE", "0.00", false);
    closedTicketId = await createPricedTicket("CLS", "DELIVERED", "SERVICE_HARDWARE", "40.00", false);

    for (const name of ["own", "desk", "tech"] as const) {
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
    if (shopId) {
      await db.payment.deleteMany({ where: { shopId } });
      await db.ticketStatusHistory.deleteMany({ where: { ticket: { shopId } } });
      await db.ticketItem.deleteMany({ where: { shopId } });
      await db.auditEvent.deleteMany({ where: { shopId } });
      await db.ticket.deleteMany({ where: { shopId } });
      await db.session.deleteMany({ where: { user: { shopId } } });
      await db.customer.deleteMany({ where: { shopId } });
      await db.user.deleteMany({ where: { shopId } });
      await db.shopSettings.deleteMany({ where: { shopId } });
      await db.shop.deleteMany({ where: { id: shopId } });
    }
    if (app) await app.close();
    await db.$disconnect();
  });

  async function createOpenTicket(code: string, net: string): Promise<string> {
    return createPricedTicket(code, "RECEIVED", "SERVICE_HARDWARE", net, false);
  }

  async function createPricedTicket(
    code: string,
    status: "RECEIVED" | "READY" | "DELIVERED",
    ticketType: "SERVICE_HARDWARE" | "SALE_PRODUCT",
    net: string,
    deliveryFrozen: boolean,
  ): Promise<string> {
    const ticket = await db.ticket.create({
      data: {
        shopId,
        ticketNo: `${code}-${suffix}`,
        claimCode: `${code}C-${suffix}`,
        ticketType,
        status,
        title: code,
        customerId,
        createdById: ownerId,
        subtotal: net,
        netPayable: net,
        dueTotal: net,
        paymentStatus: net === "0.00" ? "PAID" : "UNPAID",
        deliveryFrozen,
        version: 1,
      },
    });
    if (net !== "0.00") {
      await db.ticketItem.create({
        data: {
          shopId,
          ticketId: ticket.id,
          itemType: "LABOR",
          description: code,
          qty: "1.00",
          unitPrice: net,
          lineTotal: net,
        },
      });
    }
    return ticket.id;
  }

  function postPayment(role: RoleKey, id: string, payload: Record<string, unknown>) {
    return app.inject({
      method: "POST",
      url: `/api/tickets/${id}/payments`,
      headers: { cookie: cookies[role] },
      payload,
    });
  }

  function voidPayment(role: RoleKey, id: string) {
    return app.inject({
      method: "POST",
      url: `/api/payments/${id}/void`,
      headers: { cookie: cookies[role] },
      payload: { reason: "recorded on the wrong ticket" },
    });
  }

  function refundPayment(id: string, amount: string) {
    return app.inject({
      method: "POST",
      url: `/api/payments/${id}/refund`,
      headers: { cookie: cookies.own },
      payload: { amount },
    });
  }

  function deliver(id: string, version = 1) {
    return app.inject({
      method: "POST",
      url: `/api/tickets/${id}/deliver`,
      headers: { cookie: cookies.own },
      payload: { version },
    });
  }

  it("records 1000 then 500 on a 2000 net and voids the 500", async () => {
    const first = await postPayment("own", payTicketId, { amount: "1000.00", method: "CASH" });
    expect(first.statusCode).toBe(200);
    const firstBody = first.json() as PaymentResult;
    expect(firstBody.dueTotal).toBe("1000.00");
    expect(firstBody.paymentStatus).toBe("PARTIALLY_PAID");
    expect(firstBody.payment.amount).toBe("1000.00");
    expect(firstBody.payment.entryType).toBe("PAYMENT");

    const second = await postPayment("own", payTicketId, { amount: "500.00", method: "CASH" });
    expect(second.statusCode).toBe(200);
    const secondBody = second.json() as PaymentResult;
    expect(secondBody.dueTotal).toBe("500.00");
    expect(secondBody.paymentStatus).toBe("PARTIALLY_PAID");

    const stored = await db.ticket.findUniqueOrThrow({ where: { id: payTicketId } });
    expect(stored.dueTotal.toFixed(2)).toBe("500.00");
    expect(stored.paymentStatus).toBe("PARTIALLY_PAID");

    const voided = await voidPayment("own", secondBody.payment.id);
    expect(voided.statusCode).toBe(200);
    // Ticket correction: the checkbox says due 1500. The 1000 payment is still
    // collected, and recalculateAndSave skips the voided 500, so due is 1000.00.
    const dueAfterVoid = "1000.00";
    expect((voided.json() as PaymentResult).dueTotal).toBe(dueAfterVoid);

    const after = await db.ticket.findUniqueOrThrow({ where: { id: payTicketId } });
    expect(after.dueTotal.toFixed(2)).toBe(dueAfterVoid);
    const row = await db.payment.findUniqueOrThrow({ where: { id: secondBody.payment.id } });
    expect(row.voidedAt).toBeTruthy();
    expect(await db.payment.count({ where: { ticketId: payTicketId } })).toBe(2);
    const audit = await db.auditEvent.findFirst({
      where: { action: "PAYMENT_VOIDED", entityId: secondBody.payment.id },
    });
    expect(audit).toBeTruthy();

    const listed = await app.inject({
      method: "GET",
      url: `/api/tickets/${payTicketId}/payments`,
      headers: { cookie: cookies.own },
    });
    expect(listed.statusCode).toBe(200);
    const list = listed.json() as PaymentList;
    expect(list.dueTotal).toBe(dueAfterVoid);
    expect(list.payments).toHaveLength(2);
    expect(list.payments.some((payment) => payment.id === secondBody.payment.id && payment.voidedAt)).toBe(
      true,
    );
  });

  it("rejects bKash without a txid", async () => {
    const response = await postPayment("own", payTicketId, { amount: "10.00", method: "BKASH" });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { code: "VALIDATION" } });
  });

  it("rejects a front desk void", async () => {
    const collected = await postPayment("own", refundTicketId, { amount: "25.00", method: "CASH" });
    expect(collected.statusCode).toBe(200);
    const paymentId = (collected.json() as PaymentResult).payment.id;
    const response = await voidPayment("desk", paymentId);
    expect(response.statusCode).toBe(403);
    const row = await db.payment.findUniqueOrThrow({ where: { id: paymentId } });
    expect(row.voidedAt).toBeNull();
  });

  it("delivers only when status and credit policy allow", async () => {
    await db.shopSettings.update({
      where: { shopId },
      data: { allowCreditDelivery: false },
    });
    const blocked = await deliver(creditTicketId);
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json()).toMatchObject({ error: { code: "BAD_STATE" } });
    const stillReady = await db.ticket.findUniqueOrThrow({ where: { id: creditTicketId } });
    expect(stillReady.status).toBe("READY");
    const untouched = await db.customer.findUniqueOrThrow({ where: { id: customerId } });
    expect(untouched.dueBalance.toFixed(2)).toBe("0.00");

    await db.shopSettings.update({
      where: { shopId },
      data: { allowCreditDelivery: true },
    });
    const credited = await deliver(creditTicketId);
    expect(credited.statusCode).toBe(200);
    expect((credited.json() as { status: string }).status).toBe("DELIVERED");
    const delivered = await db.ticket.findUniqueOrThrow({ where: { id: creditTicketId } });
    expect(delivered.status).toBe("DELIVERED");
    expect(delivered.deliveredAt).toBeTruthy();
    const customer = await db.customer.findUniqueOrThrow({ where: { id: customerId } });
    expect(customer.dueBalance.toFixed(2)).toBe("100.00");
    const history = await db.ticketStatusHistory.findFirst({
      where: { ticketId: creditTicketId, toStatus: "DELIVERED" },
    });
    expect(history?.fromStatus).toBe("READY");
    const audit = await db.auditEvent.findFirst({
      where: { action: "TICKET_DELIVERED", ticketId: creditTicketId },
    });
    expect(audit).toBeTruthy();

    const frozen = await deliver(frozenTicketId);
    expect(frozen.statusCode).toBe(409);
    expect(frozen.json()).toMatchObject({ error: { code: "BAD_STATE" } });
    const frozenRow = await db.ticket.findUniqueOrThrow({ where: { id: frozenTicketId } });
    expect(frozenRow.status).toBe("READY");
    const afterFrozen = await db.customer.findUniqueOrThrow({ where: { id: customerId } });
    expect(afterFrozen.dueBalance.toFixed(2)).toBe("100.00");

    const serviceReceived = await deliver(receivedTicketId);
    expect(serviceReceived.statusCode).toBe(409);
    expect(serviceReceived.json()).toMatchObject({ error: { code: "BAD_STATE" } });
    expect((await db.ticket.findUniqueOrThrow({ where: { id: receivedTicketId } })).status).toBe(
      "RECEIVED",
    );

    const sale = await deliver(saleTicketId);
    expect(sale.statusCode).toBe(200);
    expect((await db.ticket.findUniqueOrThrow({ where: { id: saleTicketId } })).status).toBe(
      "DELIVERED",
    );
    const balance = await db.customer.findUniqueOrThrow({ where: { id: customerId } });
    expect(balance.dueBalance.toFixed(2)).toBe("100.00");
  });

  it("enforces collect, adjustment, and refund limits", async () => {
    await db.shopSettings.update({
      where: { shopId },
      data: { technicianCanCollectPay: false },
    });
    const asTech = await postPayment("tech", refundTicketId, { amount: "5.00", method: "CASH" });
    expect(asTech.statusCode).toBe(403);
    await db.shopSettings.update({
      where: { shopId },
      data: { technicianCanCollectPay: true },
    });

    const closed = await postPayment("desk", closedTicketId, { amount: "5.00", method: "CASH" });
    expect(closed.statusCode).toBe(403);

    const adjustment = await postPayment("desk", refundTicketId, {
      amount: "5.00",
      method: "ADJUSTMENT",
    });
    expect(adjustment.statusCode).toBe(403);

    const source = await postPayment("own", capTicketId, { amount: "1000.00", method: "CASH" });
    expect(source.statusCode).toBe(200);
    const sourceId = (source.json() as PaymentResult).payment.id;
    const over = await refundPayment(sourceId, "1000.01");
    expect(over.statusCode).toBe(400);
    expect(over.json()).toMatchObject({ error: { code: "VALIDATION" } });
    expect(await db.payment.count({ where: { ticketId: capTicketId, entryType: "REFUND" } })).toBe(0);

    const refunded = await refundPayment(sourceId, "100.00");
    expect(refunded.statusCode).toBe(200);
    const refundBody = refunded.json() as PaymentResult;
    expect(refundBody.payment.entryType).toBe("REFUND");
    expect(refundBody.payment.amount).toBe("100.00");
    const refundAudit = await db.auditEvent.findFirst({
      where: { action: "PAYMENT_REFUNDED", entityId: refundBody.payment.id },
    });
    expect(refundAudit).toBeTruthy();
  });

  it("keeps the payments panel mounted without props", () => {
    const root = path.resolve(__dirname, "../../..");
    const panel = fs.readFileSync(
      path.join(root, "frontend/src/features/tickets/payments-panel.tsx"),
      "utf8",
    );
    expect(panel).toMatch(/export function PaymentsPanel\b/);
    expect(panel).toMatch(/useParams/);
    expect(panel).toMatch(/return null/);
    expect(panel).toContain("/deliver");
    expect(panel).toContain("payment.void");
    expect(panel).toContain("w-full");
  });
});
