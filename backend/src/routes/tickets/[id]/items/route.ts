import type { FastifyInstance } from "fastify";

import { enterRequestContext, requireCan } from "../../../../lib/auth.js";
import { fail } from "../../../../lib/errors.js";
import { addTicketItemBodySchema } from "../../../../modules/billing/schemas.js";
import {
  addTicketItem,
  getTicketBilling,
} from "../../../../modules/billing/service.js";

async function ticketItemsRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", async (request) => {
    enterRequestContext(request);
  });

  app.get("/api/tickets/:id/items", async (request) => {
    const actor = await requireCan("ticket.read");
    const { id } = request.params as { id: string };
    return getTicketBilling(actor, id);
  });

  app.post("/api/tickets/:id/items", async (request) => {
    const actor = await requireCan("ticket.billing.edit_open");
    const { id } = request.params as { id: string };
    const parsed = addTicketItemBodySchema.safeParse(request.body);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid request body", 400, parsed.error.flatten());
    }
    return addTicketItem(actor, id, parsed.data);
  });
}

Object.defineProperty(ticketItemsRoutes, Symbol.for("skip-override"), {
  value: true,
  enumerable: false,
});

export default ticketItemsRoutes;