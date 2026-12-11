import type { FastifyInstance } from "fastify";

import { enterRequestContext, requireCan } from "../../lib/auth.js";
import { fail } from "../../lib/errors.js";
import {
  createCustomerBodySchema,
  mergeCustomersBodySchema,
  updateCustomerBodySchema,
} from "../../modules/customers/schemas.js";
import {
  createCustomer,
  getCustomer,
  mergeCustomers,
  searchCustomers,
  softDeleteCustomer,
  updateCustomer,
} from "../../modules/customers/service.js";

async function customerRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", async (request) => {
    enterRequestContext(request);
  });

  app.get("/api/customers", async (request) => {
    const actor = await requireCan("customer.read");
    const q =
      typeof request.query === "object" &&
      request.query !== null &&
      "q" in request.query &&
      typeof request.query.q === "string"
        ? request.query.q
        : "";
    return searchCustomers(actor.shop.id, q);
  });

  app.post("/api/customers", async (request) => {
    const actor = await requireCan("customer.write");
    const parsed = createCustomerBodySchema.safeParse(request.body);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid request body", 400, parsed.error.flatten());
    }
    return createCustomer(actor, parsed.data);
  });

  app.post("/api/customers/merge", async (request) => {
    const actor = await requireCan("customer.merge");
    const parsed = mergeCustomersBodySchema.safeParse(request.body);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid request body", 400, parsed.error.flatten());
    }
    return mergeCustomers(actor, parsed.data);
  });

  app.get("/api/customers/:id", async (request) => {
    const actor = await requireCan("customer.read");
    const { id } = request.params as { id: string };
    return getCustomer(actor.shop.id, id);
  });

  app.patch("/api/customers/:id", async (request) => {
    const actor = await requireCan("customer.write");
    const { id } = request.params as { id: string };
    const parsed = updateCustomerBodySchema.safeParse(request.body);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid request body", 400, parsed.error.flatten());
    }
    return updateCustomer(actor, id, parsed.data);
  });

  app.post("/api/customers/:id/delete", async (request) => {
    const actor = await requireCan("customer.merge");
    const { id } = request.params as { id: string };
    return softDeleteCustomer(actor, id);
  });
}

Object.defineProperty(customerRoutes, Symbol.for("skip-override"), {
  value: true,
  enumerable: false,
});

export default customerRoutes;