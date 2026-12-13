import type { FastifyInstance } from "fastify";

import { enterRequestContext, requireCan } from "../../../lib/auth.js";
import { fail } from "../../../lib/errors.js";
import { dateQuerySchema } from "../../../modules/accounts/cashbook.js";
import {
  createExpense,
  createExpenseBodySchema,
  listExpenses,
} from "../../../modules/accounts/expenses.js";

async function expenseRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", async (request) => {
    enterRequestContext(request);
  });

  app.get("/api/accounts/expenses", async (request) => {
    const actor = await requireCan("accounts.view");
    const query = request.query as { date?: string };
    const parsed = dateQuerySchema.safeParse(query.date);
    if (query.date !== undefined && !parsed.success) {
      fail("VALIDATION", "Invalid date", 400, parsed.error.flatten());
    }
    return listExpenses(actor, parsed.success ? parsed.data : undefined);
  });

  app.post("/api/accounts/expenses", async (request) => {
    const actor = await requireCan("accounts.manage");
    const parsed = createExpenseBodySchema.safeParse(request.body);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid request body", 400, parsed.error.flatten());
    }
    return createExpense(actor, parsed.data);
  });
}

Object.defineProperty(expenseRoutes, Symbol.for("skip-override"), {
  value: true,
  enumerable: false,
});

export default expenseRoutes;