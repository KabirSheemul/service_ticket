import type { Prisma, Product, ProductCategory } from "@prisma/client";

import { writeAudit } from "../../lib/audit.js";
import type { SessionPayload } from "../../lib/auth.js";
import { db } from "../../lib/db.js";
import { fail } from "../../lib/errors.js";
import { add, dec, round2 } from "../../lib/money.js";
import { can, type Role } from "../../lib/rbac.js";
import type {
  AdjustStockBody,
  CreateProductBody,
  CreateSupplierBody,
  PurchaseInBody,
  UpdateProductBody,
} from "./schemas.js";

export type ProductDto = {
  id: string;
  sku: string;
  name: string;
  category: ProductCategory;
  sellPrice: string;
  costPrice?: string;
  stockQty: string;
  lowStockThreshold: string;
  isActive: boolean;
};

export type SupplierDto = {
  id: string;
  name: string;
  phone: string | null;
  notes: string | null;
};

function moneyString(value: Prisma.Decimal): string {
  return round2(value).toFixed(2);
}

function assertNote(note: string): string {
  const trimmed = note.trim();
  if (trimmed === "") {
    fail("VALIDATION", "Note is required", 400);
  }
  return trimmed;
}

function assertNonZeroQty(qty: Prisma.Decimal): Prisma.Decimal {
  const rounded = round2(qty);
  if (rounded.isZero()) {
    fail("VALIDATION", "Quantity must not be zero", 400);
  }
  return rounded;
}

function assertPositiveQty(qty: Prisma.Decimal): Prisma.Decimal {
  const rounded = round2(qty);
  if (rounded.lte(0)) {
    fail("VALIDATION", "Quantity must be greater than zero", 400);
  }
  return rounded;
}

function productSnapshot(product: Product): Prisma.InputJsonObject {
  return {
    sku: product.sku,
    name: product.name,
    category: product.category,
    sellPrice: moneyString(product.sellPrice),
    costPrice: moneyString(product.costPrice),
    stockQty: moneyString(product.stockQty),
    lowStockThreshold: moneyString(product.lowStockThreshold),
    isActive: product.isActive,
    deletedAt: product.deletedAt?.toISOString() ?? null,
  };
}

function toDto(product: Product, viewerRole: Role): ProductDto {
  const dto: ProductDto = {
    id: product.id,
    sku: product.sku,
    name: product.name,
    category: product.category,
    sellPrice: moneyString(product.sellPrice),
    stockQty: moneyString(product.stockQty),
    lowStockThreshold: moneyString(product.lowStockThreshold),
    isActive: product.isActive,
  };
  if (can(viewerRole, "product.view_cost")) {
    dto.costPrice = moneyString(product.costPrice);
  }
  return dto;
}

function isLowStock(product: Product): boolean {
  return round2(product.stockQty).lte(round2(product.lowStockThreshold));
}

async function findActiveProduct(shopId: string, id: string): Promise<Product> {
  const product = await db.product.findFirst({
    where: { id, shopId, deletedAt: null },
  });
  if (!product) {
    fail("NOT_FOUND", "Product not found", 404);
  }
  return product;
}

async function assertSkuAvailable(
  shopId: string,
  sku: string,
  excludeId?: string,
): Promise<void> {
  const existing = await db.product.findFirst({
    where: {
      shopId,
      sku,
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
  });
  if (existing) {
    fail("CONFLICT", "SKU already exists", 409);
  }
}

export async function listProducts(
  shopId: string,
  query?: string,
  viewerRole?: Role,
): Promise<{ products: ProductDto[] }> {
  const q = query?.trim() ?? "";
  const where: Prisma.ProductWhereInput = {
    shopId,
    deletedAt: null,
  };
  if (q !== "") {
    where.OR = [
      { sku: { contains: q, mode: "insensitive" } },
      { name: { contains: q, mode: "insensitive" } },
    ];
  }
  const rows = await db.product.findMany({
    where,
    orderBy: { name: "asc" },
  });
  const role = viewerRole ?? "OWNER";
  return { products: rows.map((row) => toDto(row, role)) };
}

export async function getProduct(
  shopId: string,
  id: string,
  viewerRole: Role,
): Promise<ProductDto> {
  const product = await findActiveProduct(shopId, id);
  return toDto(product, viewerRole);
}

export async function createProduct(
  actor: SessionPayload,
  input: CreateProductBody,
): Promise<ProductDto> {
  const shopId = actor.shop.id;
  await assertSkuAvailable(shopId, input.sku.trim());

  const product = await db.$transaction(async (tx) => {
    const created = await tx.product.create({
      data: {
        shopId,
        sku: input.sku.trim(),
        name: input.name.trim(),
        category: input.category,
        sellPrice: round2(input.sellPrice),
        costPrice: round2(input.costPrice),
        lowStockThreshold: round2(input.lowStockThreshold),
        warrantyDays: input.warrantyDays ?? 0,
      },
    });
    await writeAudit(tx, {
      shopId,
      actorUserId: actor.user.id,
      action: "PRODUCT_CHANGED",
      entityType: "product",
      entityId: created.id,
      after: productSnapshot(created),
    });
    return created;
  });

  return toDto(product, actor.user.role as Role);
}

export async function updateProduct(
  actor: SessionPayload,
  id: string,
  input: UpdateProductBody,
): Promise<ProductDto> {
  const shopId = actor.shop.id;
  const existing = await findActiveProduct(shopId, id);

  if (input.deleted === true) {
    const product = await db.$transaction(async (tx) => {
      const updated = await tx.product.update({
        where: { id },
        data: { deletedAt: new Date() },
      });
      await writeAudit(tx, {
        shopId,
        actorUserId: actor.user.id,
        action: "PRODUCT_CHANGED",
        entityType: "product",
        entityId: id,
        before: productSnapshot(existing),
        after: productSnapshot(updated),
      });
      return updated;
    });
    return toDto(product, actor.user.role as Role);
  }

  if (input.sku !== undefined) {
    await assertSkuAvailable(shopId, input.sku.trim(), id);
  }

  const product = await db.$transaction(async (tx) => {
    const updated = await tx.product.update({
      where: { id },
      data: {
        ...(input.sku !== undefined ? { sku: input.sku.trim() } : {}),
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.category !== undefined ? { category: input.category } : {}),
        ...(input.sellPrice !== undefined
          ? { sellPrice: round2(input.sellPrice) }
          : {}),
        ...(input.costPrice !== undefined
          ? { costPrice: round2(input.costPrice) }
          : {}),
        ...(input.lowStockThreshold !== undefined
          ? { lowStockThreshold: round2(input.lowStockThreshold) }
          : {}),
        ...(input.warrantyDays !== undefined
          ? { warrantyDays: input.warrantyDays }
          : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
    });
    await writeAudit(tx, {
      shopId,
      actorUserId: actor.user.id,
      action: "PRODUCT_CHANGED",
      entityType: "product",
      entityId: id,
      before: productSnapshot(existing),
      after: productSnapshot(updated),
    });
    return updated;
  });

  return toDto(product, actor.user.role as Role);
}

export async function adjustStock(
  actor: SessionPayload,
  productId: string,
  input: AdjustStockBody,
): Promise<ProductDto> {
  const shopId = actor.shop.id;
  const note = assertNote(input.note);
  const qtyDelta = assertNonZeroQty(dec(input.qtyDelta));
  const existing = await findActiveProduct(shopId, productId);

  const product = await db.$transaction(async (tx) => {
    const updated = await tx.product.update({
      where: { id: productId },
      data: { stockQty: add(existing.stockQty, qtyDelta) },
    });
    await tx.stockMovement.create({
      data: {
        shopId,
        productId,
        movementType: "ADJUSTMENT",
        qty: qtyDelta,
        note,
        createdById: actor.user.id,
      },
    });
    await writeAudit(tx, {
      shopId,
      actorUserId: actor.user.id,
      action: "STOCK_ADJUSTED",
      entityType: "product",
      entityId: productId,
      before: productSnapshot(existing),
      after: productSnapshot(updated),
      summary: note,
    });
    return updated;
  });

  return toDto(product, actor.user.role as Role);
}

export async function purchaseIn(
  actor: SessionPayload,
  supplierId: string,
  input: PurchaseInBody,
): Promise<{ ok: true }> {
  const shopId = actor.shop.id;
  const note = assertNote(input.note);

  const supplier = await db.supplier.findFirst({
    where: { id: supplierId, shopId },
  });
  if (!supplier) {
    fail("NOT_FOUND", "Supplier not found", 404);
  }

  const lines = input.lines.map((line) => ({
    productId: line.productId,
    qty: assertPositiveQty(dec(line.qty)),
    unitCost: round2(line.unitCost),
  }));

  await db.$transaction(async (tx) => {
    for (const line of lines) {
      const product = await tx.product.findFirst({
        where: { id: line.productId, shopId, deletedAt: null },
      });
      if (!product) {
        fail("NOT_FOUND", "Product not found", 404);
      }
      await tx.product.update({
        where: { id: line.productId },
        data: { stockQty: add(product.stockQty, line.qty) },
      });
      await tx.stockMovement.create({
        data: {
          shopId,
          productId: line.productId,
          movementType: "PURCHASE_IN",
          qty: line.qty,
          unitCost: line.unitCost,
          supplierId,
          note,
          createdById: actor.user.id,
        },
      });
    }
    await writeAudit(tx, {
      shopId,
      actorUserId: actor.user.id,
      action: "STOCK_PURCHASED",
      entityType: "supplier",
      entityId: supplierId,
      summary: note,
    });
  });

  return { ok: true };
}

export async function listLowStock(
  shopId: string,
  viewerRole: Role,
): Promise<{ products: ProductDto[] }> {
  const rows = await db.product.findMany({
    where: { shopId, deletedAt: null, isActive: true },
    orderBy: { name: "asc" },
  });
  const products = rows.filter(isLowStock).map((row) => toDto(row, viewerRole));
  return { products };
}

export async function listSuppliers(
  shopId: string,
): Promise<{ suppliers: SupplierDto[] }> {
  const rows = await db.supplier.findMany({
    where: { shopId },
    orderBy: { name: "asc" },
  });
  return {
    suppliers: rows.map((row) => ({
      id: row.id,
      name: row.name,
      phone: row.phone,
      notes: row.notes,
    })),
  };
}

export async function createSupplier(
  actor: SessionPayload,
  input: CreateSupplierBody,
): Promise<SupplierDto> {
  const shopId = actor.shop.id;
  const supplier = await db.$transaction(async (tx) => {
    const created = await tx.supplier.create({
      data: {
        shopId,
        name: input.name.trim(),
        phone: input.phone?.trim() || null,
        notes: input.notes?.trim() || null,
      },
    });
    await writeAudit(tx, {
      shopId,
      actorUserId: actor.user.id,
      action: "SUPPLIER_CREATED",
      entityType: "supplier",
      entityId: created.id,
      after: {
        name: created.name,
        phone: created.phone,
        notes: created.notes,
      },
    });
    return created;
  });
  return {
    id: supplier.id,
    name: supplier.name,
    phone: supplier.phone,
    notes: supplier.notes,
  };
}