import type { FastifyInstance } from "fastify";

import { enterRequestContext, requireCan } from "../../../lib/auth.js";
import { fail } from "../../../lib/errors.js";
import {
  closeDay,
  closeDayBodySchema,
  dateQuerySchema,
  getDayClose,
} from "../../../modules/accounts/cashbook.js";

async function dayCloseRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", async (request) => {
    enterRequestContext(request);
  });

  app.get("/api/accounts/day-close", async (request) => {
    const actor = await requireCan("accounts.view");
    const query = request.query as { date?: string };
    const parsed = dateQuerySchema.safeParse(query.date);
    if (query.date !== undefined && !parsed.success) {
      fail("VALIDATION", "Invalid date", 400, parsed.error.flatten());
    }
    return getDayClose(actor, parsed.success ? parsed.data : undefined);
  });

  app.post("/api/accounts/day-close", async (request) => {
    const actor = await requireCan("accounts.manage");
    const parsed = closeDayBodySchema.safeParse(request.body);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid request body", 400, parsed.error.flatten());
    }
    return closeDay(actor, parsed.data);
  });
}

Object.defineProperty(dayCloseRoutes, Symbol.for("skip-override"), {
  value: true,
  enumerable: false,
});

export default dayCloseRoutes;