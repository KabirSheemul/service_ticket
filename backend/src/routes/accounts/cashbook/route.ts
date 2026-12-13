import type { FastifyInstance } from "fastify";

import { enterRequestContext, requireCan } from "../../../lib/auth.js";
import { fail } from "../../../lib/errors.js";
import { dateQuerySchema, getCashbook } from "../../../modules/accounts/cashbook.js";

async function cashbookRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", async (request) => {
    enterRequestContext(request);
  });

  app.get("/api/accounts/cashbook", async (request) => {
    const actor = await requireCan("accounts.view");
    const query = request.query as { date?: string };
    const parsed = dateQuerySchema.safeParse(query.date);
    if (query.date !== undefined && !parsed.success) {
      fail("VALIDATION", "Invalid date", 400, parsed.error.flatten());
    }
    return getCashbook(actor, parsed.success ? parsed.data : undefined);
  });
}

Object.defineProperty(cashbookRoutes, Symbol.for("skip-override"), {
  value: true,
  enumerable: false,
});

export default cashbookRoutes;