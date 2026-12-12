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
import authRoutes from "../../src/routes/auth/routes";
import productRoutes from "../../src/routes/products/routes";
import supplierRoutes from "../../src/routes/suppliers/routes";

const here = path.dirname(fileURLToPath(import.meta.url));

type ErrorBody = { error: { code: string; message: string } };

type ProductBody = {
  id: string;
  sku: string;
  name: string;
  category: string;
  sellPrice: string;
  costPrice?: string;
  stockQty: string;
  lowStockThreshold: string;
  isActive: boolean;
};

type ProductList = { products: ProductBody[] };
type SupplierBody = { id: string; name: string };
type RoleName = "own" | "mgr" | "desk" | "tech" | "other";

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

function containsCost(value: unknown): boolean {
  return JSON.stringify(value).includes("costPrice");
}

describe("inventory master", () => {
  const suffix = crypto.randomBytes(4).toString("hex");
  const password = "inventory-secret-1";
  const glassSku = `TG-${suffix}`;
  let shopId = "";
  let otherShopId = "";
  let glassId = "";
  let cableId = "";
  let supplierId = "";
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
    await app.register(supplierRoutes);

    const shop = await db.shop.create({ data: { name: `ST-007 ${suffix}` } });
    shopId = shop.id;
    const other = await db.shop.create({ data: { name: `ST-007 other ${suffix}` } });
    otherShopId = other.id;

    const users = [
      ["own", "OWNER", shopId],
      ["mgr", "MANAGER", shopId],
      ["desk", "FRONT_DESK", shopId],
      ["tech", "TECHNICIAN", shopId],
      ["other", "OWNER", otherShopId],
    ] as const;
    for (const [name, role, userShopId] of users) {
      await db.user.create({
        data: {
          shopId: userShopId,
          username: `${name}-${suffix}`,
          fullName: name,
          role,
          passwordHash: await hashPassword(password),
        },
      });
    }
    for (const name of ["own", "mgr", "desk", "tech", "other"] as const) {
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
      await db.stockMovement.deleteMany({ where: { shopId: { in: shops } } });
      await db.product.deleteMany({ where: { shopId: { in: shops } } });
      await db.supplier.deleteMany({ where: { shopId: { in: shops } } });
      await db.auditEvent.deleteMany({ where: { shopId: { in: shops } } });
      await db.session.deleteMany({ where: { user: { shopId: { in: shops } } } });
      await db.user.deleteMany({ where: { shopId: { in: shops } } });
      await db.shop.deleteMany({ where: { id: { in: shops } } });
    }
    if (app) await app.close();
    await db.$disconnect();
  });

  function asRole(role: RoleName) {
    return { cookie: cookies[role] };
  }

  function send(
    role: RoleName,
    method: "GET" | "POST" | "PATCH",
    url: string,
    payload?: Record<string, unknown>,
  ) {
    return app.inject({
      method,
      url,
      headers: asRole(role),
      payload,
    });
  }

  async function stockOf(productId: string): Promise<string> {
    const row = await db.product.findUniqueOrThrow({ where: { id: productId } });
    return row.stockQty.toFixed(2);
  }

  it("exports the inventory nav and does not add issue.ts", () => {
    const navPath = path.resolve(here, "../../../frontend/src/features/inventory/nav.ts");
    const navSource = fs.readFileSync(navPath, "utf8");
    expect(navSource).toContain('href: "/inventory"');
    expect(navSource).toContain('label: "Inventory"');
    expect(navSource).toContain('permission: "product.read"');
    const issuePath = path.resolve(here, "../../src/modules/inventory/issue.ts");
    expect(fs.existsSync(issuePath)).toBe(false);
  });

  it("returns an empty catalog before any product exists", async () => {
    const response = await send("other", "GET", "/api/products");
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ products: [] });
  });

  it("rejects non-decimal money fields with VALIDATION", async () => {
    const response = await send("own", "POST", "/api/products", {
      sku: `BAD-${suffix}`,
      name: "Bad price",
      category: "OTHER",
      sellPrice: "not-money",
      costPrice: "1.00",
      lowStockThreshold: "0.00",
    });
    expect(response.statusCode).toBe(400);
    expect((response.json() as ErrorBody).error.code).toBe("VALIDATION");
  });

  it("creates a tempered-glass SKU with sell price, cost, and threshold", async () => {
    const response = await send("own", "POST", "/api/products", {
      sku: glassSku,
      name: "Tempered glass",
      category: "ACCESSORY",
      sellPrice: "350.00",
      costPrice: "80.00",
      lowStockThreshold: "2.00",
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as ProductBody;
    glassId = body.id;
    expect(body.sku).toBe(glassSku);
    expect(body.name).toBe("Tempered glass");
    expect(body.category).toBe("ACCESSORY");
    expect(body.sellPrice).toBe("350.00");
    expect(body.costPrice).toBe("80.00");
    expect(body.lowStockThreshold).toBe("2.00");
    expect(body.stockQty).toBe("0.00");
    expect(body.isActive).toBe(true);

    const audits = await db.auditEvent.count({
      where: { shopId, action: "PRODUCT_CHANGED", entityId: glassId },
    });
    expect(audits).toBe(1);
  });

  it("lets a manager create a product", async () => {
    const response = await send("mgr", "POST", "/api/products", {
      sku: `CBL-${suffix}`,
      name: "USB cable",
      category: "SPARE_PART",
      sellPrice: "150.00",
      costPrice: "40.00",
      lowStockThreshold: "1.00",
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as ProductBody;
    cableId = body.id;
    expect(body.stockQty).toBe("0.00");
  });

  it("keeps SKU unique per shop", async () => {
    const duplicate = await send("own", "POST", "/api/products", {
      sku: glassSku,
      name: "Tempered glass copy",
      category: "ACCESSORY",
      sellPrice: "350.00",
      costPrice: "80.00",
      lowStockThreshold: "2.00",
    });
    expect(duplicate.statusCode).toBe(409);
    expect((duplicate.json() as ErrorBody).error.code).toBe("CONFLICT");

    const otherShop = await send("other", "POST", "/api/products", {
      sku: glassSku,
      name: "Tempered glass",
      category: "ACCESSORY",
      sellPrice: "350.00",
      costPrice: "80.00",
      lowStockThreshold: "2.00",
    });
    expect(otherShop.statusCode).toBe(200);
  });

  it("hides costPrice from Front Desk and Technician", async () => {
    const deskDenied = await send("desk", "POST", "/api/products", {
      sku: `NO-${suffix}`,
      name: "Denied",
      category: "OTHER",
      sellPrice: "1.00",
      costPrice: "1.00",
      lowStockThreshold: "0.00",
    });
    expect(deskDenied.statusCode).toBe(403);
    expect((deskDenied.json() as ErrorBody).error.code).toBe("FORBIDDEN");

    for (const role of ["desk", "tech"] as const) {
      const list = await send(role, "GET", "/api/products");
      expect(list.statusCode).toBe(200);
      expect(containsCost(list.json())).toBe(false);
      const detail = await send(role, "GET", `/api/products/${glassId}`);
      expect(detail.statusCode).toBe(200);
      const body = detail.json() as ProductBody;
      expect(body.sku).toBe(glassSku);
      expect(body.sellPrice).toBe("350.00");
      expect(containsCost(body)).toBe(false);
    }

    const owner = await send("own", "GET", `/api/products/${glassId}`);
    expect(owner.statusCode).toBe(200);
    expect((owner.json() as ProductBody).costPrice).toBe("80.00");
  });

  it("rejects an empty adjustment note and a zero quantity", async () => {
    for (const note of ["", "   "]) {
      const response = await send("own", "POST", `/api/products/${glassId}/adjust`, {
        qtyDelta: "1.00",
        note,
      });
      expect(response.statusCode).toBe(400);
      expect((response.json() as ErrorBody).error.code).toBe("VALIDATION");
    }
    const zero = await send("own", "POST", `/api/products/${glassId}/adjust`, {
      qtyDelta: "0.00",
      note: "Zero count",
    });
    expect(zero.statusCode).toBe(400);
    expect((zero.json() as ErrorBody).error.code).toBe("VALIDATION");
    expect(await stockOf(glassId)).toBe("0.00");
  });

  it("returns 403 when a technician adjusts or purchases", async () => {
    const supplier = await send("own", "POST", "/api/suppliers", {
      name: `Glass House ${suffix}`,
    });
    expect(supplier.statusCode).toBe(200);
    supplierId = (supplier.json() as SupplierBody).id;
    const supplierAudits = await db.auditEvent.count({
      where: { shopId, action: "SUPPLIER_CREATED", entityId: supplierId },
    });
    expect(supplierAudits).toBe(1);

    const adjust = await send("tech", "POST", `/api/products/${glassId}/adjust`, {
      qtyDelta: "1.00",
      note: "Tech adjust",
    });
    expect(adjust.statusCode).toBe(403);
    expect((adjust.json() as ErrorBody).error.code).toBe("FORBIDDEN");

    const purchase = await send("tech", "POST", `/api/suppliers/${supplierId}/purchases`, {
      note: "Tech purchase",
      lines: [{ productId: glassId, qty: "1.00", unitCost: "80.00" }],
    });
    expect(purchase.statusCode).toBe(403);
    expect((purchase.json() as ErrorBody).error.code).toBe("FORBIDDEN");
    expect(await stockOf(glassId)).toBe("0.00");
  });

  it("requires a purchase note and a non-zero line qty", async () => {
    const emptyNote = await send("own", "POST", `/api/suppliers/${supplierId}/purchases`, {
      note: "",
      lines: [{ productId: glassId, qty: "5.00", unitCost: "80.00" }],
    });
    expect(emptyNote.statusCode).toBe(400);
    expect((emptyNote.json() as ErrorBody).error.code).toBe("VALIDATION");

    const zero = await send("own", "POST", `/api/suppliers/${supplierId}/purchases`, {
      note: "Zero line",
      lines: [{ productId: glassId, qty: "0.00", unitCost: "80.00" }],
    });
    expect(zero.statusCode).toBe(400);
    expect((zero.json() as ErrorBody).error.code).toBe("VALIDATION");
    expect(await stockOf(glassId)).toBe("0.00");

    const negative = await send("own", "POST", `/api/suppliers/${supplierId}/purchases`, {
      note: "Negative line",
      lines: [{ productId: glassId, qty: "-2.00", unitCost: "80.00" }],
    });
    expect(negative.statusCode).toBe(400);
    expect((negative.json() as ErrorBody).error.code).toBe("VALIDATION");
    expect(await stockOf(glassId)).toBe("0.00");
  });

  it("increases stock and writes a purchase-in movement", async () => {
    const before = await db.auditEvent.count({
      where: { shopId, action: "STOCK_PURCHASED" },
    });
    const response = await send("own", "POST", `/api/suppliers/${supplierId}/purchases`, {
      note: "Opening stock",
      lines: [
        { productId: glassId, qty: "5.00", unitCost: "80.00" },
        { productId: cableId, qty: "5.00", unitCost: "40.00" },
      ],
    });
    expect(response.statusCode).toBe(200);
    expect(await stockOf(glassId)).toBe("5.00");
    expect(await stockOf(cableId)).toBe("5.00");

    const movements = await db.stockMovement.findMany({
      where: { shopId, movementType: "PURCHASE_IN", productId: { in: [glassId, cableId] } },
    });
    expect(movements).toHaveLength(2);
    const glassMove = movements.find((row) => row.productId === glassId);
    expect(glassMove?.qty.toFixed(2)).toBe("5.00");
    expect(glassMove?.unitCost?.toFixed(2)).toBe("80.00");
    expect(glassMove?.supplierId).toBe(supplierId);

    const after = await db.auditEvent.count({
      where: { shopId, action: "STOCK_PURCHASED" },
    });
    expect(after).toBe(before + 1);
  });

  it("includes the SKU in low stock when qty falls to the threshold", async () => {
    const response = await send("own", "POST", `/api/products/${glassId}/adjust`, {
      qtyDelta: "-3.00",
      note: "Count correction",
    });
    expect(response.statusCode).toBe(200);
    expect(await stockOf(glassId)).toBe("2.00");

    const movement = await db.stockMovement.findFirst({
      where: { productId: glassId, movementType: "ADJUSTMENT" },
    });
    expect(movement?.qty.toFixed(2)).toBe("-3.00");
    const audits = await db.auditEvent.count({
      where: { shopId, action: "STOCK_ADJUSTED", entityId: glassId },
    });
    expect(audits).toBe(1);

    const low = await send("own", "GET", "/api/products/low-stock");
    expect(low.statusCode).toBe(200);
    const body = low.json() as ProductList;
    expect(body.products.some((row) => row.id === glassId)).toBe(true);
    expect(body.products.some((row) => row.id === cableId)).toBe(false);
    expect(containsCost((await send("desk", "GET", "/api/products/low-stock")).json())).toBe(false);
  });

  it("excludes an inactive product from low stock", async () => {
    const created = await send("own", "POST", "/api/products", {
      sku: `OLD-${suffix}`,
      name: "Old film",
      category: "OTHER",
      sellPrice: "10.00",
      costPrice: "4.00",
      lowStockThreshold: "1.00",
    });
    expect(created.statusCode).toBe(200);
    const idleId = (created.json() as ProductBody).id;

    const before = await send("own", "GET", "/api/products/low-stock");
    expect((before.json() as ProductList).products.some((row) => row.id === idleId)).toBe(true);

    const patched = await send("own", "PATCH", `/api/products/${idleId}`, { isActive: false });
    expect(patched.statusCode).toBe(200);
    expect((patched.json() as ProductBody).isActive).toBe(false);

    const after = await send("own", "GET", "/api/products/low-stock");
    expect((after.json() as ProductList).products.some((row) => row.id === idleId)).toBe(false);
    const list = await send("own", "GET", "/api/products");
    expect((list.json() as ProductList).products.some((row) => row.id === idleId)).toBe(true);
  });

  it("soft-deletes a product out of the catalog and low stock", async () => {
    const response = await send("own", "PATCH", `/api/products/${glassId}`, { deleted: true });
    expect(response.statusCode).toBe(200);
    const row = await db.product.findUniqueOrThrow({ where: { id: glassId } });
    expect(row.deletedAt).toBeTruthy();

    const list = await send("own", "GET", "/api/products");
    expect((list.json() as ProductList).products.some((item) => item.id === glassId)).toBe(false);
    const low = await send("own", "GET", "/api/products/low-stock");
    expect((low.json() as ProductList).products.some((item) => item.id === glassId)).toBe(false);
    const detail = await send("own", "GET", `/api/products/${glassId}`);
    expect(detail.statusCode).toBe(404);
    expect((detail.json() as ErrorBody).error.code).toBe("NOT_FOUND");

    const movements = await db.stockMovement.count({ where: { productId: glassId } });
    expect(movements).toBeGreaterThan(0);

    const recreate = await send("own", "POST", "/api/products", {
      sku: glassSku,
      name: "Tempered glass again",
      category: "ACCESSORY",
      sellPrice: "350.00",
      costPrice: "80.00",
      lowStockThreshold: "2.00",
    });
    expect(recreate.statusCode).toBe(409);
    expect((recreate.json() as ErrorBody).error.code).toBe("CONFLICT");
  });
});
