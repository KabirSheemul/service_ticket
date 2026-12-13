import type { FastifyInstance } from "fastify";

import { enterRequestContext, requireCan } from "../../../../../lib/auth.js";
import { fail } from "../../../../../lib/errors.js";
import { updateTicketItemBodySchema } from "../../../../../modules/billing/schemas.js";
import {
  removeTicketItem,
  updateTicketItem,
} from "../../../../../modules/billing/service.js";

async function ticketItemIdRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", async (request) => {
    enterRequestContext(request);
  });

  app.patch("/api/tickets/:id/items/:itemId", async (request) => {
    const actor = await requireCan("ticket.billing.edit_open");
    const { itemId } = request.params as { id: string; itemId: string };
    const parsed = updateTicketItemBodySchema.safeParse(request.body);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid request body", 400, parsed.error.flatten());
    }
    return updateTicketItem(actor, itemId, parsed.data);
  });

  app.delete("/api/tickets/:id/items/:itemId", async (request) => {
    const actor = await requireCan("ticket.billing.edit_open");
    const { itemId } = request.params as { id: string; itemId: string };
    return removeTicketItem(actor, itemId);
  });
}

Object.defineProperty(ticketItemIdRoutes, Symbol.for("skip-override"), {
  value: true,
  enumerable: false,
});

export default ticketItemIdRoutes;