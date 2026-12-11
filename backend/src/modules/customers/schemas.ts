import { z } from "zod";

export const customerTypeSchema = z.enum(["WALK_IN", "VENDOR", "CORPORATE"]);

const phoneField = z.string().trim().optional().or(z.literal(""));

export const createCustomerBodySchema = z.object({
  name: z.string().trim().min(1),
  phonePrimary: phoneField,
  phoneAlt: phoneField,
  customerType: customerTypeSchema.default("WALK_IN"),
  notes: z.string().trim().optional(),
  address: z.string().trim().optional(),
  rejectDuplicatePhone: z.boolean().optional().default(false),
});

export const updateCustomerBodySchema = z.object({
  name: z.string().trim().min(1).optional(),
  phonePrimary: phoneField,
  phoneAlt: phoneField,
  customerType: customerTypeSchema.optional(),
  notes: z.string().trim().nullable().optional(),
  address: z.string().trim().nullable().optional(),
  rejectDuplicatePhone: z.boolean().optional().default(false),
});

export const mergeCustomersBodySchema = z.object({
  keepId: z.string().uuid(),
  dropId: z.string().uuid(),
});

export type CreateCustomerBody = z.infer<typeof createCustomerBodySchema>;
export type UpdateCustomerBody = z.infer<typeof updateCustomerBodySchema>;
export type MergeCustomersBody = z.infer<typeof mergeCustomersBodySchema>;