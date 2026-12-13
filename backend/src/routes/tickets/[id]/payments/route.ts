import type { FastifyInstance } from "fastify";

import { enterRequestContext, requireCan } from "../../../../lib/auth.js";
import { fail } from "../../../../lib/errors.js";
import {
  collectPayment,
  collectPaymentBodySchema,
  listTicketPayments,
} from "../../../../modules/billing/payments.js";

async function ticketPaymentsRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", async (request) => {
    enterRequestContext(request);
  });

  app.get("/api/tickets/:id/payments", async (request) => {
    const actor = await requireCan("ticket.read");
    const { id } = request.params as { id: string };
    return listTicketPayments(actor, id);
  });

  app.post("/api/tickets/:id/payments", async (request) => {
    const actor = await requireCan("payment.collect");
    const { id } = request.params as { id: string };
    const parsed = collectPaymentBodySchema.safeParse(request.body);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid request body", 400, parsed.error.flatten());
    }
    return collectPayment(actor, id, parsed.data);
  });
}

Object.defineProperty(ticketPaymentsRoutes, Symbol.for("skip-override"), {
  value: true,
  enumerable: false,
});

export default ticketPaymentsRoutes;