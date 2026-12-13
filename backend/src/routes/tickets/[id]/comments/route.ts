import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { enterRequestContext, requireSession } from "../../../../lib/auth.js";
import { fail } from "../../../../lib/errors.js";
import {
  addComment,
  assertTicketUpdate,
  listComments,
} from "../../../../modules/tickets/comments.js";

const addCommentBodySchema = z.object({
  body: z.string(),
  isInternal: z.boolean().optional(),
});

async function ticketCommentsRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", async (request) => {
    enterRequestContext(request);
  });

  app.get("/api/tickets/:id/comments", async (request) => {
    const actor = await requireSession();
    assertTicketUpdate(actor.user.role);
    const { id } = request.params as { id: string };
    return listComments(actor.shop.id, id);
  });

  app.post("/api/tickets/:id/comments", async (request) => {
    const actor = await requireSession();
    assertTicketUpdate(actor.user.role);
    const { id } = request.params as { id: string };
    const parsed = addCommentBodySchema.safeParse(request.body);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid request body", 400, parsed.error.flatten());
    }
    return addComment(actor, id, parsed.data.body, parsed.data.isInternal);
  });
}

Object.defineProperty(ticketCommentsRoutes, Symbol.for("skip-override"), {
  value: true,
  enumerable: false,
});

export default ticketCommentsRoutes;