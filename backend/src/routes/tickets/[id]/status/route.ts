import type { FastifyInstance } from "fastify";

import { enterRequestContext, requireCan } from "../../../../lib/auth.js";
import { fail } from "../../../../lib/errors.js";
import { transitionTicketBodySchema } from "../../../../modules/tickets/schemas.js";
import { transitionTicket } from "../../../../modules/tickets/service.js";

async function ticketStatusRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", async (request) => {
    enterRequestContext(request);
  });

  app.post("/api/tickets/:id/status", async (request) => {
    const actor = await requireCan("ticket.status");
    const { id } = request.params as { id: string };
    const parsed = transitionTicketBodySchema.safeParse(request.body);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid request body", 400, parsed.error.flatten());
    }
    return transitionTicket(actor, id, parsed.data);
  });
}

Object.defineProperty(ticketStatusRoutes, Symbol.for("skip-override"), {
  value: true,
  enumerable: false,
});

export default ticketStatusRoutes;