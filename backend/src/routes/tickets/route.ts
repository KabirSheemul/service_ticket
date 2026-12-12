import type { FastifyInstance } from "fastify";

import { enterRequestContext, requireCan } from "../../lib/auth.js";
import { fail } from "../../lib/errors.js";
import {
  createTicketBodySchema,
  listTicketsQuerySchema,
} from "../../modules/tickets/schemas.js";
import { createTicket, listTickets } from "../../modules/tickets/service.js";

async function ticketRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", async (request) => {
    enterRequestContext(request);
  });

  app.get("/api/tickets", async (request) => {
    const actor = await requireCan("ticket.read");
    const query =
      typeof request.query === "object" && request.query !== null
        ? request.query
        : {};
    const parsed = listTicketsQuerySchema.safeParse(query);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid query parameters", 400, parsed.error.flatten());
    }
    return listTickets(actor.shop.id, parsed.data, actor);
  });

  app.post("/api/tickets", async (request) => {
    const actor = await requireCan("ticket.create");
    const parsed = createTicketBodySchema.safeParse(request.body);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid request body", 400, parsed.error.flatten());
    }
    if (
      parsed.data.assignedToId !== undefined &&
      parsed.data.assignedToId !== null
    ) {
      await requireCan("ticket.assign");
    }
    return createTicket(actor, parsed.data);
  });
}

Object.defineProperty(ticketRoutes, Symbol.for("skip-override"), {
  value: true,
  enumerable: false,
});

export default ticketRoutes;