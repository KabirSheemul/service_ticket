import { z } from "zod";

export const createNameBodySchema = z.object({
  name: z.string().trim().min(1),
});

export const updateBrandBodySchema = z.object({
  name: z.string().trim().min(1).optional(),
  isActive: z.boolean().optional(),
});

export const updateModelBodySchema = z.object({
  name: z.string().trim().min(1).optional(),
  isActive: z.boolean().optional(),
});

export type CreateNameBody = z.infer<typeof createNameBodySchema>;
export type UpdateBrandBody = z.infer<typeof updateBrandBodySchema>;
export type UpdateModelBody = z.infer<typeof updateModelBodySchema>;