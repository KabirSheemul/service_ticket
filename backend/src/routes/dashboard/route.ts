import type { FastifyInstance } from "fastify";

import { enterRequestContext, requireCan } from "../../lib/auth.js";
import { getDashboard } from "../../modules/dashboard/service.js";

async function dashboardRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", async (request) => {
    enterRequestContext(request);
  });

  app.get("/api/dashboard", async () => {
    const actor = await requireCan("dashboard.view");
    return getDashboard(actor, new Date());
  });
}

Object.defineProperty(dashboardRoutes, Symbol.for("skip-override"), {
  value: true,
  enumerable: false,
});

export default dashboardRoutes;