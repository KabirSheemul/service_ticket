import type { FastifyInstance } from "fastify";

import { enterRequestContext, requireCan } from "../../../lib/auth.js";
import { listDues } from "../../../modules/accounts/dues.js";

async function duesRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", async (request) => {
    enterRequestContext(request);
  });

  app.get("/api/accounts/dues", async () => {
    const actor = await requireCan("accounts.view");
    return listDues(actor.shop.id, new Date());
  });
}

Object.defineProperty(duesRoutes, Symbol.for("skip-override"), {
  value: true,
  enumerable: false,
});

export default duesRoutes;