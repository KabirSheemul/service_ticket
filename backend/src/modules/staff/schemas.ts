import { z } from "zod";

export const staffRoleSchema = z.enum([
  "OWNER",
  "MANAGER",
  "FRONT_DESK",
  "TECHNICIAN",
]);

export const createStaffBodySchema = z.object({
  fullName: z.string().trim().min(1),
  username: z.string().trim().min(1),
  role: staffRoleSchema,
  temporaryPassword: z.string().min(1),
});

export const updateStaffBodySchema = z.object({
  fullName: z.string().trim().min(1).optional(),
  username: z.string().trim().min(1).optional(),
  role: staffRoleSchema.optional(),
  isActive: z.boolean().optional(),
  temporaryPassword: z.string().min(1).optional(),
});

export const listStaffQuerySchema = z.object({
  role: staffRoleSchema.optional(),
  active: z
    .enum(["true", "false"])
    .optional()
    .transform((value) => {
      if (value === undefined) return undefined;
      return value === "true";
    }),
});

export type CreateStaffBody = z.infer<typeof createStaffBodySchema>;
export type UpdateStaffBody = z.infer<typeof updateStaffBodySchema>;
export type ListStaffQuery = z.infer<typeof listStaffQuerySchema>;