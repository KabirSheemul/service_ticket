import type { FastifyInstance } from "fastify";

import { enterRequestContext, requireCan } from "../../../../lib/auth.js";
import { fail } from "../../../../lib/errors.js";
import {
  refundPayment,
  refundPaymentBodySchema,
} from "../../../../modules/billing/payments.js";

async function paymentRefundRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", async (request) => {
    enterRequestContext(request);
  });

  app.post("/api/payments/:id/refund", async (request) => {
    const actor = await requireCan("payment.void");
    const { id } = request.params as { id: string };
    const parsed = refundPaymentBodySchema.safeParse(request.body);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid request body", 400, parsed.error.flatten());
    }
    return refundPayment(actor, id, parsed.data);
  });
}

Object.defineProperty(paymentRefundRoutes, Symbol.for("skip-override"), {
  value: true,
  enumerable: false,
});

export default paymentRefundRoutes;