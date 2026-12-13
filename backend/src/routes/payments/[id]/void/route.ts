import type { FastifyInstance } from "fastify";

import { enterRequestContext, requireCan } from "../../../../lib/auth.js";
import { fail } from "../../../../lib/errors.js";
import {
  voidPayment,
  voidPaymentBodySchema,
} from "../../../../modules/billing/payments.js";

async function paymentVoidRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", async (request) => {
    enterRequestContext(request);
  });

  app.post("/api/payments/:id/void", async (request) => {
    const actor = await requireCan("payment.void");
    const { id } = request.params as { id: string };
    const parsed = voidPaymentBodySchema.safeParse(request.body);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid request body", 400, parsed.error.flatten());
    }
    return voidPayment(actor, id, parsed.data);
  });
}

Object.defineProperty(paymentVoidRoutes, Symbol.for("skip-override"), {
  value: true,
  enumerable: false,
});

export default paymentVoidRoutes;