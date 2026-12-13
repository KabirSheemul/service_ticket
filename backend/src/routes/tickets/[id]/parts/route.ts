import type { FastifyInstance } from "fastify";

import { enterRequestContext, requireCan } from "../../../../lib/auth.js";
import { fail } from "../../../../lib/errors.js";
import {
  issuePart,
  issuePartBodySchema,
  returnPart,
  returnPartBodySchema,
} from "../../../../modules/inventory/issue.js";

async function ticketPartsRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", async (request) => {
    enterRequestContext(request);
  });

  app.post("/api/tickets/:id/parts", async (request) => {
    const actor = await requireCan("stock.issue");
    const { id } = request.params as { id: string };
    const parsed = issuePartBodySchema.safeParse(request.body);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid request body", 400, parsed.error.flatten());
    }
    return issuePart(actor, id, parsed.data);
  });

  app.post("/api/tickets/:id/parts/return", async (request) => {
    const actor = await requireCan("stock.issue");
    const { id } = request.params as { id: string };
    const parsed = returnPartBodySchema.safeParse(request.body);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid request body", 400, parsed.error.flatten());
    }
    return returnPart(actor, id, parsed.data);
  });
}

Object.defineProperty(ticketPartsRoutes, Symbol.for("skip-override"), {
  value: true,
  enumerable: false,
});

export default ticketPartsRoutes;