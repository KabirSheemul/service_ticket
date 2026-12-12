import { Prisma } from "@prisma/client";
import { z } from "zod";

export const productCategorySchema = z.enum([
  "SPARE_PART",
  "ACCESSORY",
  "SOFTWARE_CREDIT",
  "TOOL",
  "OTHER",
]);

function isDecimalString(value: string): boolean {
  try {
    const amount = new Prisma.Decimal(value);
    return amount.isFinite();
  } catch {
    return false;
  }
}

const decimalString = z
  .string()
  .trim()
  .min(1)
  .refine(isDecimalString, "Invalid decimal amount");

const moneyString = decimalString;

export const createProductBodySchema = z.object({
  sku: z.string().trim().min(1),
  name: z.string().trim().min(1),
  category: productCategorySchema,
  sellPrice: moneyString,
  costPrice: moneyString,
  lowStockThreshold: moneyString,
  warrantyDays: z.number().int().min(0).optional(),
});

export const updateProductBodySchema = z.object({
  sku: z.string().trim().min(1).optional(),
  name: z.string().trim().min(1).optional(),
  category: productCategorySchema.optional(),
  sellPrice: moneyString.optional(),
  costPrice: moneyString.optional(),
  lowStockThreshold: moneyString.optional(),
  warrantyDays: z.number().int().min(0).optional(),
  isActive: z.boolean().optional(),
  deleted: z.literal(true).optional(),
});

export const adjustStockBodySchema = z.object({
  qtyDelta: moneyString,
  note: z.string(),
});

export const purchaseLineSchema = z.object({
  productId: z.string().uuid(),
  qty: moneyString,
  unitCost: moneyString,
});

export const purchaseInBodySchema = z.object({
  note: z.string(),
  lines: z.array(purchaseLineSchema).min(1),
});

export const createSupplierBodySchema = z.object({
  name: z.string().trim().min(1),
  phone: z.string().trim().optional(),
  notes: z.string().trim().optional(),
});

export type CreateProductBody = z.infer<typeof createProductBodySchema>;
export type UpdateProductBody = z.infer<typeof updateProductBodySchema>;
export type AdjustStockBody = z.infer<typeof adjustStockBodySchema>;
export type PurchaseInBody = z.infer<typeof purchaseInBodySchema>;
export type CreateSupplierBody = z.infer<typeof createSupplierBodySchema>;