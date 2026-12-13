import { z } from "zod";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const reportQuerySchema = z.object({
  from: z.string().regex(DATE_RE, "from must be YYYY-MM-DD"),
  to: z.string().regex(DATE_RE, "to must be YYYY-MM-DD"),
  format: z.literal("csv").optional(),
});

export type ReportQuery = z.infer<typeof reportQuerySchema>;