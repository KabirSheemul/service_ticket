import "../auth/env";

import crypto from "node:crypto";

import type { FastifyInstance } from "fastify";
import Fastify from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hashPassword } from "../../src/lib/auth";
import { db } from "../../src/lib/db";
import { AppError } from "../../src/lib/errors";
import authRoutes from "../../src/routes/auth/routes";
import productRoutes from "../../src/routes/products/routes";
import partsRoutes from "../../src/routes/tickets/[id]/parts/route";

type ErrorBody = { error: { code: string; message: string } };

type PartsItem = {
  id: string;
  itemType: string;
  qty: string;
  unitPrice: string;
  unitCost?: string;
  productId: string | null;
};

type PartsJson = { items: PartsItem[] };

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

describe("issue parts", () => {
  const suffix = crypto.randomBytes(4).toString("hex");
  const password = "issue-secret-1";
  let shopId = "";
  let ownerId = "";
  let customerId = "";
  let ticketId = "";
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
    await app.register(productRoutes);
    await app.register(partsRoutes);

    const shop = await db.shop.create({ data: { name: `ST-021 ${suffix}` } });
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
        ticketNo: `ISS-${suffix}`,
        claimCode: `I-${suffix}`,
        ticketType: "SERVICE_HARDWARE",
        title: "Issue parts",
        customerId,
        createdById: ownerId,
      },
    });
    ticketId = ticket.id;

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
      await db.stockMovement.deleteMany({ where: { shopId } });
      await db.ticketItem.deleteMany({ where: { shopId } });
      await db.auditEvent.deleteMany({ where: { shopId } });
      await db.ticket.deleteMany({ where: { shopId } });
      await db.product.deleteMany({ where: { shopId } });
      await db.shopSettings.deleteMany({ where: { shopId } });
      await db.session.deleteMany({ where: { user: { shopId } } });
      await db.customer.deleteMany({ where: { shopId } });
      await db.user.deleteMany({ where: { shopId } });
      await db.shop.deleteMany({ where: { id: shopId } });
    }
    if (app) await app.close();
    await db.$disconnect();
  });

  async function createProduct(input: {
    sku: string;
    name: string;
    category: "SPARE_PART" | "SOFTWARE_CREDIT" | "ACCESSORY";
    sellPrice: string;
    costPrice: string;
    stockQty: string;
  }): Promise<string> {
    const product = await db.product.create({
      data: {
        shopId,
        sku: input.sku,
        name: input.name,
        category: input.category,
        sellPrice: input.sellPrice,
        costPrice: input.costPrice,
        stockQty: input.stockQty,
        lowStockThreshold: "1.00",
      },
    });
    return product.id;
  }

  function send(
    role: "own" | "tech",
    method: "POST",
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

  async function stockOf(productId: string): Promise<string> {
    const row = await db.product.findUniqueOrThrow({ where: { id: productId } });
    return row.stockQty.toFixed(2);
  }

  it("issues qty 1 from stock 5 and leaves stock 4 plus a part line", async () => {
    const productId = await createProduct({
      sku: `SCR-${suffix}`,
      name: "Screen",
      category: "SPARE_PART",
      sellPrice: "500.00",
      costPrice: "200.00",
      stockQty: "5.00",
    });

    const response = await send("own", "POST", `/api/tickets/${ticketId}/parts`, {
      productId,
      qty: "1.00",
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as PartsJson;
    const line = body.items.find((item) => item.productId === productId);
    expect(line?.itemType).toBe("PART");
    expect(line?.qty).toBe("1.00");
    expect(line?.unitPrice).toBe("500.00");
    expect(line?.unitCost).toBe("200.00");
    expect(await stockOf(productId)).toBe("4.00");

    const movement = await db.stockMovement.findFirst({
      where: { shopId, productId, movementType: "ISSUE_TO_TICKET" },
    });
    expect(movement?.qty.toFixed(2)).toBe("-1.00");
    expect(movement?.ticketId).toBe(ticketId);

    const audits = await db.auditEvent.count({
      where: { shopId, action: "STOCK_ISSUED", ticketId },
    });
    expect(audits).toBeGreaterThan(0);
  });

  it("rejects issuing 6 from stock 5 with BAD_STATE and changes nothing", async () => {
    const productId = await createProduct({
      sku: `BAT-${suffix}`,
      name: "Battery",
      category: "SPARE_PART",
      sellPrice: "900.00",
      costPrice: "400.00",
      stockQty: "5.00",
    });
    const linesBefore = await db.ticketItem.count({ where: { shopId, productId } });
    const movementsBefore = await db.stockMovement.count({ where: { shopId, productId } });

    const response = await send("own", "POST", `/api/tickets/${ticketId}/parts`, {
      productId,
      qty: "6.00",
    });
    expect(response.statusCode).toBe(409);
    expect((response.json() as ErrorBody).error.code).toBe("BAD_STATE");
    expect(await stockOf(productId)).toBe("5.00");
    expect(await db.ticketItem.count({ where: { shopId, productId } })).toBe(linesBefore);
    expect(await db.stockMovement.count({ where: { shopId, productId } })).toBe(movementsBefore);
  });

  it("returns 1 to stock and reduces the line", async () => {
    const productId = await createProduct({
      sku: `CAM-${suffix}`,
      name: "Camera",
      category: "SPARE_PART",
      sellPrice: "1500.00",
      costPrice: "700.00",
      stockQty: "5.00",
    });
    const issued = await send("own", "POST", `/api/tickets/${ticketId}/parts`, {
      productId,
      qty: "2.00",
    });
    expect(issued.statusCode).toBe(200);
    const line = (issued.json() as PartsJson).items.find((item) => item.productId === productId);
    expect(line).toBeTruthy();
    expect(await stockOf(productId)).toBe("3.00");

    const returned = await send("own", "POST", `/api/tickets/${ticketId}/parts/return`, {
      itemId: line?.id,
      qty: "1.00",
    });
    expect(returned.statusCode).toBe(200);
    const updated = (returned.json() as PartsJson).items.find((item) => item.id === line?.id);
    expect(updated?.qty).toBe("1.00");
    expect(await stockOf(productId)).toBe("4.00");

    const movement = await db.stockMovement.findFirst({
      where: { shopId, productId, movementType: "RETURN_FROM_TICKET" },
    });
    expect(movement?.qty.toFixed(2)).toBe("1.00");
    const audits = await db.auditEvent.count({
      where: { shopId, action: "STOCK_RETURNED", ticketId },
    });
    expect(audits).toBeGreaterThan(0);
  });

  it("issues a software credit and decrements its units", async () => {
    const productId = await createProduct({
      sku: `CRD-${suffix}`,
      name: "Unlock credit",
      category: "SOFTWARE_CREDIT",
      sellPrice: "300.00",
      costPrice: "50.00",
      stockQty: "5.00",
    });
    const response = await send("own", "POST", `/api/tickets/${ticketId}/parts`, {
      productId,
      qty: "1.00",
    });
    expect(response.statusCode).toBe(200);
    const line = (response.json() as PartsJson).items.find((item) => item.productId === productId);
    expect(line?.itemType).toBe("SOFTWARE_SERVICE");
    expect(await stockOf(productId)).toBe("4.00");
  });

  it("lets a technician issue and still forbids stock.adjust", async () => {
    const productId = await createProduct({
      sku: `TEC-${suffix}`,
      name: "Flex cable",
      category: "SPARE_PART",
      sellPrice: "250.00",
      costPrice: "80.00",
      stockQty: "5.00",
    });
    const issued = await send("tech", "POST", `/api/tickets/${ticketId}/parts`, {
      productId,
      qty: "1.00",
    });
    expect(issued.statusCode).toBe(200);
    expect(await stockOf(productId)).toBe("4.00");
    const line = await db.ticketItem.findFirst({ where: { shopId, productId } });
    expect(line?.unitCost.toFixed(2)).toBe("80.00");

    const adjust = await send("tech", "POST", `/api/products/${productId}/adjust`, {
      qtyDelta: "1.00",
      note: "Should stay forbidden",
    });
    expect(adjust.statusCode).toBe(403);
    expect(await stockOf(productId)).toBe("4.00");
  });

  it("creates the line without changing stock when deduction is on deliver", async () => {
    await db.shopSettings.create({
      data: { shopId, stockDeductOn: "ON_DELIVER" },
    });
    try {
      const productId = await createProduct({
        sku: `DLV-${suffix}`,
        name: "Speaker",
        category: "SPARE_PART",
        sellPrice: "400.00",
        costPrice: "120.00",
        stockQty: "5.00",
      });
      const response = await send("own", "POST", `/api/tickets/${ticketId}/parts`, {
        productId,
        qty: "1.00",
      });
      expect(response.statusCode).toBe(200);
      const line = (response.json() as PartsJson).items.find(
        (item) => item.productId === productId,
      );
      expect(line?.itemType).toBe("PART");
      expect(await stockOf(productId)).toBe("5.00");
      const movements = await db.stockMovement.count({
        where: { shopId, productId, movementType: "ISSUE_TO_TICKET" },
      });
      expect(movements).toBe(0);
    } finally {
      await db.shopSettings.deleteMany({ where: { shopId } });
    }
  });
});
