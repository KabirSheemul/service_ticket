import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { enterRequestContext, requireSession } from "../../../../lib/auth.js";
import { fail } from "../../../../lib/errors.js";
import {
  assertTicketUpdate,
  listTagSuggestions,
  replaceTags,
} from "../../../../modules/tickets/comments.js";

const replaceTagsBodySchema = z.object({
  tags: z.array(z.string()),
});

async function ticketTagsRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", async (request) => {
    enterRequestContext(request);
  });

  app.get("/api/tickets/:id/tags", async (request) => {
    const actor = await requireSession();
    assertTicketUpdate(actor.user.role);
    return listTagSuggestions(actor.shop.id);
  });

  app.put("/api/tickets/:id/tags", async (request) => {
    const actor = await requireSession();
    assertTicketUpdate(actor.user.role);
    const { id } = request.params as { id: string };
    const parsed = replaceTagsBodySchema.safeParse(request.body);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid request body", 400, parsed.error.flatten());
    }
    return replaceTags(actor, id, parsed.data.tags);
  });
}

Object.defineProperty(ticketTagsRoutes, Symbol.for("skip-override"), {
  value: true,
  enumerable: false,
});

export default ticketTagsRoutes;