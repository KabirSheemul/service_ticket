import type { FastifyInstance } from "fastify";

import { enterRequestContext, requireCan } from "../../../../lib/auth.js";
import { fail } from "../../../../lib/errors.js";
import { setDiscountBodySchema } from "../../../../modules/billing/schemas.js";
import { setDiscount } from "../../../../modules/billing/service.js";

async function ticketDiscountRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", async (request) => {
    enterRequestContext(request);
  });

  app.post("/api/tickets/:id/discount", async (request) => {
    const actor = await requireCan("ticket.billing.edit_open");
    const { id } = request.params as { id: string };
    const parsed = setDiscountBodySchema.safeParse(request.body);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid request body", 400, parsed.error.flatten());
    }
    return setDiscount(actor, id, parsed.data);
  });
}

Object.defineProperty(ticketDiscountRoutes, Symbol.for("skip-override"), {
  value: true,
  enumerable: false,
});

export default ticketDiscountRoutes;