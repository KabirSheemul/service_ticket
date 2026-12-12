import type { FastifyInstance } from "fastify";

import { enterRequestContext, requireCan } from "../../../lib/auth.js";
import { fail } from "../../../lib/errors.js";
import { updateShopProfileBodySchema } from "../../../modules/settings/schemas.js";
import { getShopProfile, updateShopProfile } from "../../../modules/settings/service.js";

async function profileRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", async (request) => {
    enterRequestContext(request);
  });

  app.get("/api/settings/profile", async () => {
    const actor = await requireCan("settings.manage_limited");
    return getShopProfile(actor.shop.id);
  });

  app.patch("/api/settings/profile", async (request) => {
    const actor = await requireCan("settings.manage_limited");
    const parsed = updateShopProfileBodySchema.safeParse(request.body);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid request body", 400, parsed.error.flatten());
    }
    return updateShopProfile(actor, parsed.data);
  });
}

Object.defineProperty(profileRoutes, Symbol.for("skip-override"), {
  value: true,
  enumerable: false,
});

export default profileRoutes;