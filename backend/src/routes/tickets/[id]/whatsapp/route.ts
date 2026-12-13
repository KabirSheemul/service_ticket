import type { FastifyInstance } from "fastify";

import { enterRequestContext, requireCan } from "../../../../lib/auth.js";
import { fail } from "../../../../lib/errors.js";
import { whatsappTemplateQuerySchema } from "../../../../modules/notify/schemas.js";
import { getTicketWhatsApp } from "../../../../modules/notify/service.js";

async function whatsappRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", async (request) => {
    enterRequestContext(request);
  });

  app.get("/api/tickets/:id/whatsapp", async (request) => {
    const actor = await requireCan("ticket.read");
    const { id } = request.params as { id: string };
    const parsed = whatsappTemplateQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid query", 400, parsed.error.flatten());
    }
    return getTicketWhatsApp(actor, id, parsed.data.template);
  });
}

Object.defineProperty(whatsappRoutes, Symbol.for("skip-override"), {
  value: true,
  enumerable: false,
});

export default whatsappRoutes;