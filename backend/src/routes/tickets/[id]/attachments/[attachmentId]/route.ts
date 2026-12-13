import type { FastifyInstance } from "fastify";

import { enterRequestContext, requireCan } from "../../../../../lib/auth.js";
import { getTicketAttachmentFile } from "../../../../../modules/tickets/attachments.js";

async function ticketAttachmentFileRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", async (request) => {
    enterRequestContext(request);
  });

  app.get(
    "/api/tickets/:id/attachments/:attachmentId",
    async (request, reply) => {
      const actor = await requireCan("ticket.read");
      const { id, attachmentId } = request.params as {
        id: string;
        attachmentId: string;
      };
      const file = await getTicketAttachmentFile(
        actor.shop.id,
        id,
        attachmentId,
      );
      return reply.type(file.mimeType).send(file.body);
    },
  );
}

Object.defineProperty(ticketAttachmentFileRoutes, Symbol.for("skip-override"), {
  value: true,
  enumerable: false,
});

export default ticketAttachmentFileRoutes;