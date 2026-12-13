import type { FastifyInstance } from "fastify";

import { enterRequestContext, requireCan } from "../../lib/auth.js";
import { fail } from "../../lib/errors.js";
import { reportQuerySchema } from "../../modules/reports/schemas.js";
import {
  paymentsReport,
  paymentsToCsv,
  revenueReport,
  revenueToCsv,
  workloadReport,
  workloadToCsv,
} from "../../modules/reports/service.js";

function parseQuery(
  query: unknown,
): ReturnType<typeof reportQuerySchema.parse> {
  const parsed = reportQuerySchema.safeParse(query);
  if (!parsed.success) {
    fail("VALIDATION", "Invalid query parameters", 400, parsed.error.flatten());
  }
  return parsed.data;
}

async function reportRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", async (request) => {
    enterRequestContext(request);
  });

  app.get("/api/reports/revenue", async (request, reply) => {
    const actor = await requireCan("report.view");
    const query =
      typeof request.query === "object" && request.query !== null
        ? request.query
        : {};
    const parsed = parseQuery(query);
    const report = await revenueReport(actor.shop.id, parsed);
    if (parsed.format === "csv") {
      return reply.type("text/csv; charset=utf-8").send(revenueToCsv(report));
    }
    return report;
  });

  app.get("/api/reports/workload", async (request, reply) => {
    const actor = await requireCan("report.view");
    const query =
      typeof request.query === "object" && request.query !== null
        ? request.query
        : {};
    const parsed = parseQuery(query);
    const report = await workloadReport(actor.shop.id, parsed);
    if (parsed.format === "csv") {
      return reply.type("text/csv; charset=utf-8").send(workloadToCsv(report));
    }
    return report;
  });

  app.get("/api/reports/payments", async (request, reply) => {
    const actor = await requireCan("report.view");
    const query =
      typeof request.query === "object" && request.query !== null
        ? request.query
        : {};
    const parsed = parseQuery(query);
    const report = await paymentsReport(actor.shop.id, parsed);
    if (parsed.format === "csv") {
      return reply.type("text/csv; charset=utf-8").send(paymentsToCsv(report));
    }
    return report;
  });
}

Object.defineProperty(reportRoutes, Symbol.for("skip-override"), {
  value: true,
  enumerable: false,
});

export default reportRoutes;