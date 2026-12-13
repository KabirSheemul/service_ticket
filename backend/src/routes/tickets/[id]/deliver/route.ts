import type { FastifyInstance } from "fastify";

import { enterRequestContext, requireCan } from "../../../../lib/auth.js";
import { fail } from "../../../../lib/errors.js";
import {
  deliverTicket,
  deliverTicketBodySchema,
} from "../../../../modules/billing/payments.js";

async function ticketDeliverRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", async (request) => {
    enterRequestContext(request);
  });

  app.post("/api/tickets/:id/deliver", async (request) => {
    const actor = await requireCan("ticket.status");
    const { id } = request.params as { id: string };
    const parsed = deliverTicketBodySchema.safeParse(request.body);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid request body", 400, parsed.error.flatten());
    }
    return deliverTicket(actor, id, parsed.data);
  });
}

Object.defineProperty(ticketDeliverRoutes, Symbol.for("skip-override"), {
  value: true,
  enumerable: false,
});

export default ticketDeliverRoutes;