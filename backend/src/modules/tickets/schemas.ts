import { z } from "zod";

const ticketTypeSchema = z.enum([
  "SERVICE_HARDWARE",
  "SERVICE_SOFTWARE",
  "SALE_SOFTWARE",
  "SALE_PRODUCT",
  "MIXED",
]);

const ticketStatusSchema = z.enum([
  "DRAFT",
  "RECEIVED",
  "DIAGNOSING",
  "WAITING_APPROVAL",
  "WAITING_PARTS",
  "IN_PROGRESS",
  "QC",
  "READY",
  "DELIVERED",
  "CANCELLED",
  "UNCLAIMED",
]);

const ticketPrioritySchema = z.enum(["LOW", "NORMAL", "HIGH", "RUSH"]);

const softwareSubtypeSchema = z.enum([
  "BOOT",
  "FLASH",
  "FRP",
  "NETWORK_UNLOCK",
  "COUNTRY_UNLOCK",
  "OTHER",
]);

const estimateDecisionSchema = z.enum(["APPROVED", "REJECTED"]);

export const createTicketBodySchema = z.object({
  customerId: z.string().uuid(),
  ticketType: ticketTypeSchema,
  title: z.string().min(1),
  brandId: z.string().uuid().optional(),
  modelId: z.string().uuid().optional(),
  imei1: z.string().optional(),
  imei2: z.string().optional(),
  promisedAt: z.string().datetime().optional(),
  assignedToId: z.string().uuid().optional().nullable(),
  passcode: z.string().optional(),
  warrantyOfTicketId: z.string().uuid().optional().nullable(),
  accessoriesJson: z.record(z.unknown()).optional(),
  conditionNotes: z.string().optional().nullable(),
  softwareSubtype: softwareSubtypeSchema.optional(),
  softwareTool: z.string().optional().nullable(),
  softwareVersionNotes: z.string().optional().nullable(),
  softwareOutcome: z.string().optional().nullable(),
  softwareLegalAck: z.boolean().optional(),
  description: z.string().optional().nullable(),
});

export const updateTicketBodySchema = z.object({
  version: z.number().int().positive(),
  priority: ticketPrioritySchema.optional(),
  title: z.string().min(1).optional(),
  brandId: z.string().uuid().optional().nullable(),
  modelId: z.string().uuid().optional().nullable(),
  imei1: z.string().optional().nullable(),
  imei2: z.string().optional().nullable(),
  promisedAt: z.string().datetime().optional().nullable(),
  assignedToId: z.string().uuid().optional().nullable(),
  passcode: z.string().optional().nullable(),
  accessoriesJson: z.record(z.unknown()).optional(),
  conditionNotes: z.string().optional().nullable(),
  softwareSubtype: softwareSubtypeSchema.optional().nullable(),
  softwareTool: z.string().optional().nullable(),
  softwareVersionNotes: z.string().optional().nullable(),
  softwareOutcome: z.string().optional().nullable(),
  softwareLegalAck: z.boolean().optional(),
  estimateDecision: estimateDecisionSchema.optional().nullable(),
  estimateDecisionNote: z.string().optional().nullable(),
  deliveryFrozen: z.boolean().optional(),
  riskFlag: z.string().optional().nullable(),
  description: z.string().optional().nullable(),
});

export const transitionTicketBodySchema = z.object({
  to: ticketStatusSchema,
  note: z.string().optional(),
  version: z.number().int().positive(),
});

export const listTicketsQuerySchema = z.object({
  q: z.string().optional(),
  status: ticketStatusSchema.optional(),
  ticketType: ticketTypeSchema.optional(),
  assignedToId: z.string().uuid().optional(),
  tag: z.string().optional(),
});

export type CreateTicketBody = z.infer<typeof createTicketBodySchema>;
export type UpdateTicketBody = z.infer<typeof updateTicketBodySchema>;
export type TransitionTicketBody = z.infer<typeof transitionTicketBodySchema>;
export type ListTicketsQuery = z.infer<typeof listTicketsQuerySchema>;