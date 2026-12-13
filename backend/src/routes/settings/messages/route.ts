import type { FastifyInstance } from "fastify";

import { enterRequestContext, requireCan } from "../../../lib/auth.js";
import { fail } from "../../../lib/errors.js";
import { updateMessageTemplatesBodySchema } from "../../../modules/notify/schemas.js";
import {
  getMessageTemplates,
  updateMessageTemplates,
} from "../../../modules/notify/service.js";

async function messageRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", async (request) => {
    enterRequestContext(request);
  });

  app.get("/api/settings/messages", async () => {
    const actor = await requireCan("settings.manage_limited");
    return getMessageTemplates(actor.shop.id);
  });

  app.patch("/api/settings/messages", async (request) => {
    const actor = await requireCan("settings.manage_limited");
    const parsed = updateMessageTemplatesBodySchema.safeParse(request.body);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid request body", 400, parsed.error.flatten());
    }
    return updateMessageTemplates(actor, parsed.data);
  });
}

Object.defineProperty(messageRoutes, Symbol.for("skip-override"), {
  value: true,
  enumerable: false,
});

export default messageRoutes;