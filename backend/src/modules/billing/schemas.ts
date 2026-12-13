import { Prisma } from "@prisma/client";
import { z } from "zod";

export const ticketItemTypeSchema = z.enum([
  "LABOR",
  "PART",
  "SOFTWARE_SERVICE",
  "PRODUCT",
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

const positiveQty = decimalString.refine((value) => new Prisma.Decimal(value).gt(0), {
  message: "Quantity must be greater than zero",
});

const moneyString = decimalString;

export const addTicketItemBodySchema = z.object({
  itemType: ticketItemTypeSchema,
  description: z.string().trim().min(1),
  qty: positiveQty,
  unitPrice: moneyString,
  unitCost: moneyString.optional(),
  productId: z.string().uuid().optional(),
});

export const updateTicketItemBodySchema = z.object({
  itemType: ticketItemTypeSchema.optional(),
  description: z.string().trim().min(1).optional(),
  qty: positiveQty.optional(),
  unitPrice: moneyString.optional(),
  unitCost: moneyString.optional(),
  productId: z.string().uuid().nullable().optional(),
});

export const setDiscountBodySchema = z.object({
  amount: moneyString,
  reason: z.string().trim().min(1),
  version: z.number().int().positive(),
});

export type AddTicketItemBody = z.infer<typeof addTicketItemBodySchema>;
export type UpdateTicketItemBody = z.infer<typeof updateTicketItemBodySchema>;
export type SetDiscountBody = z.infer<typeof setDiscountBodySchema>;