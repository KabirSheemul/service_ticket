import type { FastifyInstance } from "fastify";

import { enterRequestContext, requireCan } from "../../lib/auth.js";
import { fail } from "../../lib/errors.js";
import {
  createSupplierBodySchema,
  purchaseInBodySchema,
} from "../../modules/inventory/schemas.js";
import {
  createSupplier,
  listSuppliers,
  purchaseIn,
} from "../../modules/inventory/service.js";

async function supplierRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", async (request) => {
    enterRequestContext(request);
  });

  app.get("/api/suppliers", async (request) => {
    const actor = await requireCan("product.read");
    return listSuppliers(actor.shop.id);
  });

  app.post("/api/suppliers", async (request) => {
    const actor = await requireCan("product.write");
    const parsed = createSupplierBodySchema.safeParse(request.body);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid request body", 400, parsed.error.flatten());
    }
    return createSupplier(actor, parsed.data);
  });

  app.post("/api/suppliers/:id/purchases", async (request) => {
    const actor = await requireCan("stock.purchase");
    const { id } = request.params as { id: string };
    const parsed = purchaseInBodySchema.safeParse(request.body);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid request body", 400, parsed.error.flatten());
    }
    return purchaseIn(actor, id, parsed.data);
  });
}

Object.defineProperty(supplierRoutes, Symbol.for("skip-override"), {
  value: true,
  enumerable: false,
});

export default supplierRoutes;