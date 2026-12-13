import type { FastifyInstance } from "fastify";

import { enterRequestContext, requireCan } from "../../../../lib/auth.js";
import { fail } from "../../../../lib/errors.js";
import {
  addTicketAttachment,
  listTicketAttachments,
  parseMultipartFile,
} from "../../../../modules/tickets/attachments.js";

async function ticketAttachmentsRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", async (request) => {
    enterRequestContext(request);
  });

  const uploadBodyLimit = 6 * 1024 * 1024;

  app.addContentTypeParser(
    "multipart/form-data",
    { parseAs: "buffer", bodyLimit: uploadBodyLimit },
    (_request, body, done) => {
      done(null, body);
    },
  );

  app.get("/api/tickets/:id/attachments", async (request) => {
    const actor = await requireCan("ticket.read");
    const { id } = request.params as { id: string };
    return listTicketAttachments(actor.shop.id, id);
  });

  app.post(
    "/api/tickets/:id/attachments",
    { bodyLimit: uploadBodyLimit },
    async (request) => {
    const actor = await requireCan("ticket.update");
    const { id } = request.params as { id: string };
    const contentType = String(request.headers["content-type"] ?? "");
    const payload = request.body;
    if (!Buffer.isBuffer(payload)) {
      fail("VALIDATION", "Invalid multipart request", 400);
    }
    const upload = parseMultipartFile(payload, contentType);
    return addTicketAttachment(actor, id, upload);
    },
  );
}

Object.defineProperty(ticketAttachmentsRoutes, Symbol.for("skip-override"), {
  value: true,
  enumerable: false,
});

export default ticketAttachmentsRoutes;