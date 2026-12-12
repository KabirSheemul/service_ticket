import type { FastifyInstance } from "fastify";

import { enterRequestContext, requireCan } from "../../../lib/auth.js";
import { fail } from "../../../lib/errors.js";
import { updatePoliciesBodySchema } from "../../../modules/settings/schemas.js";
import { getPolicies, updatePolicies } from "../../../modules/settings/service.js";

async function policiesRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", async (request) => {
    enterRequestContext(request);
  });

  app.get("/api/settings/policies", async () => {
    const actor = await requireCan("settings.manage_limited");
    return getPolicies(actor.shop.id);
  });

  app.patch("/api/settings/policies", async (request) => {
    const actor = await requireCan("settings.manage");
    const parsed = updatePoliciesBodySchema.safeParse(request.body);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid request body", 400, parsed.error.flatten());
    }
    return updatePolicies(actor, parsed.data);
  });
}

Object.defineProperty(policiesRoutes, Symbol.for("skip-override"), {
  value: true,
  enumerable: false,
});

export default policiesRoutes;