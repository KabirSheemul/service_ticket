import { z } from "zod";

const optionalString = z.union([z.string().trim(), z.literal("")]).optional();

const logoUrlField = z
  .union([z.string().url(), z.literal("")])
  .optional();

export const stockDeductOnSchema = z.enum(["ON_ADD", "ON_DELIVER"]);
export const imeiRequiredModeSchema = z.enum(["WARN", "REQUIRED", "OFF"]);

export const updateShopProfileBodySchema = z
  .object({
    name: z.string().trim().min(1).optional(),
    phone: optionalString,
    altPhone: optionalString,
    address: optionalString,
    logoUrl: logoUrlField,
    slipFooterEn: optionalString,
    slipFooterBn: optionalString,
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field is required",
  });

export const updatePoliciesBodySchema = z
  .object({
    allowCreditDelivery: z.boolean().optional(),
    allowWalkinWithoutPhone: z.boolean().optional(),
    stockDeductOn: stockDeductOnSchema.optional(),
    technicianCanCollectPay: z.boolean().optional(),
    imeiRequiredMode: imeiRequiredModeSchema.optional(),
    defaultPromiseHours: z.number().int().nonnegative().optional(),
    unclaimedAfterDays: z.number().int().nonnegative().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field is required",
  });

export type UpdateShopProfileBody = z.infer<typeof updateShopProfileBodySchema>;
export type UpdatePoliciesBody = z.infer<typeof updatePoliciesBodySchema>;