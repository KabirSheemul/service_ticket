import type { FastifyInstance } from "fastify";

import { enterRequestContext, requireCan } from "../../../lib/auth.js";
import { fail } from "../../../lib/errors.js";
import { updateTicketBodySchema } from "../../../modules/tickets/schemas.js";
import { getTicket, updateTicket } from "../../../modules/tickets/service.js";

async function ticketItemRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", async (request) => {
    enterRequestContext(request);
  });

  app.get("/api/tickets/:id", async (request) => {
    const actor = await requireCan("ticket.read");
    const { id } = request.params as { id: string };
    return getTicket(actor.shop.id, id, actor);
  });

  app.patch("/api/tickets/:id", async (request) => {
    const actor = await requireCan("ticket.update");
    const { id } = request.params as { id: string };
    const parsed = updateTicketBodySchema.safeParse(request.body);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid request body", 400, parsed.error.flatten());
    }
    const body = parsed.data;
    if (body.assignedToId !== undefined) {
      await requireCan("ticket.assign");
    }
    if (body.deliveryFrozen !== undefined || body.riskFlag !== undefined) {
      await requireCan("ticket.billing.edit_closed");
    }
    return updateTicket(actor, id, body);
  });
}

Object.defineProperty(ticketItemRoutes, Symbol.for("skip-override"), {
  value: true,
  enumerable: false,
});

export default ticketItemRoutes;