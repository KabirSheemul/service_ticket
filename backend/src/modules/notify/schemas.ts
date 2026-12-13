import { z } from "zod";

import { TEMPLATE_KEYS } from "./template.js";

export const updateMessageTemplatesBodySchema = z.object({
  received: z.string().optional(),
  estimate: z.string().optional(),
  ready: z.string().optional(),
  overdue: z.string().optional(),
});

export type UpdateMessageTemplatesBody = z.infer<typeof updateMessageTemplatesBodySchema>;

export const whatsappTemplateQuerySchema = z.object({
  template: z.enum(TEMPLATE_KEYS),
});