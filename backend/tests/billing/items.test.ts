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
import discountRoutes from "../../src/routes/tickets/[id]/discount/route";
import itemIdRoutes from "../../src/routes/tickets/[id]/items/[itemId]/route";
import itemRoutes from "../../src/routes/tickets/[id]/items/route";

type ItemJson = {
  id: string;
  itemType: string;
  description: string;
  qty: string;
  unitPrice: string;
  lineTotal: string;
  productId: string | null;
  unitCost?: string;
};

type BillingJson = {
  status: string;
  items: ItemJson[];
  discount: string;
  discountReason: string | null;
  subtotal: string;
  netPayable: string;
  paidTotal: string;
  dueTotal: string;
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

describe("billing items", () => {
  const suffix = crypto.randomBytes(4).toString("hex");
  const password = "billing-secret-1";
  let shopId = "";
  let ownerId = "";
  let customerId = "";
  let ticketId = "";
  let deliveredId = "";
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
    await app.register(itemRoutes);
    await app.register(itemIdRoutes);
    await app.register(discountRoutes);

    const shop = await db.shop.create({ data: { name: `ST-019 ${suffix}` } });
    shopId = shop.id;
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
    const ticket = await db.ticket.create({
      data: {
        shopId,
        ticketNo: `BILL-${suffix}`,
        claimCode: `C-${suffix}`,
        ticketType: "SERVICE_HARDWARE",
        title: "Billing",
        customerId,
        createdById: ownerId,
      },
    });
    ticketId = ticket.id;
    const delivered = await db.ticket.create({
      data: {
        shopId,
        ticketNo: `DEL-${suffix}`,
        claimCode: `D-${suffix}`,
        ticketType: "SERVICE_HARDWARE",
        status: "DELIVERED",
        title: "Delivered",
        customerId,
        createdById: ownerId,
      },
    });
    deliveredId = delivered.id;
    await db.payment.create({
      data: {
        shopId,
        ticketId,
        customerId,
        entryType: "PAYMENT",
        method: "CASH",
        amount: "40.00",
        receivedById: ownerId,
      },
    });
    await db.payment.create({
      data: {
        shopId,
        ticketId,
        customerId,
        entryType: "PAYMENT",
        method: "CASH",
        amount: "999.00",
        receivedById: ownerId,
        voidedAt: new Date(),
        voidReason: "test void",
      },
    });

    for (const name of ["own", "tech"]) {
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
      await db.ticketItem.deleteMany({ where: { shopId } });
      await db.auditEvent.deleteMany({ where: { shopId } });
      await db.ticket.deleteMany({ where: { shopId } });
      await db.session.deleteMany({ where: { user: { shopId } } });
      await db.customer.deleteMany({ where: { shopId } });
      await db.user.deleteMany({ where: { shopId } });
      await db.shop.deleteMany({ where: { id: shopId } });
    }
    if (app) await app.close();
    await db.$disconnect();
  });

  function itemByDescription(body: BillingJson, description: string): ItemJson {
    const item = body.items.find((row) => row.description === description);
    expect(item).toBeTruthy();
    return item as ItemJson;
  }

  async function postItem(
    role: "own" | "tech",
    id: string,
    payload: Record<string, unknown>,
  ) {
    return app.inject({
      method: "POST",
      url: `/api/tickets/${id}/items`,
      headers: { cookie: cookies[role] },
      payload,
    });
  }

  it("applies two lines, a discount, and ignores a voided payment", async () => {
    const labor = await postItem("own", ticketId, {
      itemType: "LABOR",
      description: "Screen labor",
      qty: "2.00",
      unitPrice: "150.10",
      unitCost: "15.00",
    });
    expect(labor.statusCode).toBe(200);
    const part = await postItem("own", ticketId, {
      itemType: "PART",
      description: "Glass",
      qty: "1.25",
      unitPrice: "10.00",
    });
    expect(part.statusCode).toBe(200);
    const beforeDiscount = part.json() as BillingJson;
    expect(beforeDiscount.subtotal).toBe("312.70");
    expect(beforeDiscount.discount).toBe("0.00");
    expect(beforeDiscount.netPayable).toBe("312.70");
    expect(beforeDiscount.paidTotal).toBe("40.00");
    expect(beforeDiscount.dueTotal).toBe("272.70");
    expect(beforeDiscount.paymentStatus).toBe("PARTIALLY_PAID");
    expect(itemByDescription(beforeDiscount, "Screen labor")).toMatchObject({
      itemType: "LABOR",
      qty: "2.00",
      unitPrice: "150.10",
      lineTotal: "300.20",
      unitCost: "15.00",
    });
    expect(itemByDescription(beforeDiscount, "Glass")).toMatchObject({
      itemType: "PART",
      qty: "1.25",
      unitPrice: "10.00",
      lineTotal: "12.50",
      productId: null,
    });

    const discount = await app.inject({
      method: "POST",
      url: `/api/tickets/${ticketId}/discount`,
      headers: { cookie: cookies.own },
      payload: { amount: "12.70", reason: "Loyalty", version: beforeDiscount.version },
    });
    expect(discount.statusCode).toBe(200);
    const billed = discount.json() as BillingJson;
    expect(billed.subtotal).toBe("312.70");
    expect(billed.discount).toBe("12.70");
    expect(billed.discountReason).toBe("Loyalty");
    expect(billed.netPayable).toBe("300.00");
    expect(billed.paidTotal).toBe("40.00");
    expect(billed.dueTotal).toBe("260.00");
    expect(billed.paymentStatus).toBe("PARTIALLY_PAID");
    expect(typeof billed.version).toBe("number");

    const audits = await db.auditEvent.findMany({ where: { ticketId } });
    expect(audits.map((row) => row.action).sort()).toEqual([
      "ITEM_ADDED",
      "ITEM_ADDED",
      "TICKET_DISCOUNT_CHANGED",
    ]);
    expect(await db.stockMovement.count({ where: { ticketId } })).toBe(0);
  });

  it("hides unitCost from a technician and stores none when they send one", async () => {
    const asTech = await app.inject({
      method: "GET",
      url: `/api/tickets/${ticketId}/items`,
      headers: { cookie: cookies.tech },
    });
    expect(asTech.statusCode).toBe(200);
    expect(JSON.stringify(asTech.json())).not.toContain("unitCost");

    const posted = await postItem("tech", ticketId, {
      itemType: "OTHER",
      description: "Diag",
      qty: "1.00",
      unitPrice: "5.00",
      unitCost: "99.00",
    });
    expect(posted.statusCode).toBe(200);
    expect(JSON.stringify(posted.json())).not.toContain("unitCost");

    const asOwner = await app.inject({
      method: "GET",
      url: `/api/tickets/${ticketId}/items`,
      headers: { cookie: cookies.own },
    });
    expect(asOwner.statusCode).toBe(200);
    const body = asOwner.json() as BillingJson;
    expect(itemByDescription(body, "Screen labor").unitCost).toBe("15.00");
    expect(itemByDescription(body, "Diag").unitCost).toBe("0.00");
  });

  it("rejects a technician item on a delivered ticket", async () => {
    const response = await postItem("tech", deliveredId, {
      itemType: "LABOR",
      description: "Late",
      qty: "1.00",
      unitPrice: "10.00",
    });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ error: { code: "FORBIDDEN" } });
  });

  it("keeps PaymentsPanel empty and mounts it from the billing tab", () => {
    const root = path.resolve(__dirname, "../../..");
    const panel = fs.readFileSync(
      path.join(root, "frontend/src/features/tickets/payments-panel.tsx"),
      "utf8",
    );
    const tab = fs.readFileSync(
      path.join(root, "frontend/src/features/tickets/billing-tab.tsx"),
      "utf8",
    );
    expect(panel).toMatch(/export function PaymentsPanel\b/);
    expect(panel).toMatch(/return null/);
    expect(tab).toContain("PaymentsPanel");
    expect(tab).toContain("No charges yet.");
  });
});
