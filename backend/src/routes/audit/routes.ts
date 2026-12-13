import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { enterRequestContext, requireCan } from "../../lib/auth.js";
import { fail } from "../../lib/errors.js";
import { listAudit, timelineForTicket } from "../../modules/audit/service.js";

const listAuditQuerySchema = z.object({
  ticketId: z.string().uuid().optional(),
  customerId: z.string().uuid().optional(),
  actorUserId: z.string().uuid().optional(),
  action: z.string().min(1).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  cursor: z.string().uuid().optional(),
  page: z.coerce.number().int().positive().optional(),
});

async function auditRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", async (request) => {
    enterRequestContext(request);
  });

  app.get("/api/audit", async (request) => {
    const actor = await requireCan("audit.view");
    const query =
      typeof request.query === "object" && request.query !== null
        ? request.query
        : {};
    const parsed = listAuditQuerySchema.safeParse(query);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid query parameters", 400, parsed.error.flatten());
    }
    return listAudit(actor.shop.id, parsed.data);
  });

  app.get("/api/audit/tickets/:ticketId", async (request) => {
    const actor = await requireCan("ticket.read");
    const { ticketId } = request.params as { ticketId: string };
    return timelineForTicket(actor.shop.id, ticketId);
  });
}

Object.defineProperty(auditRoutes, Symbol.for("skip-override"), {
  value: true,
  enumerable: false,
});

export default auditRoutes;