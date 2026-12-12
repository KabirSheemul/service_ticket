import type { FastifyInstance } from "fastify";

import { enterRequestContext, requireCan } from "../../lib/auth.js";
import { fail } from "../../lib/errors.js";
import type { Role } from "../../lib/rbac.js";
import {
  adjustStockBodySchema,
  createProductBodySchema,
  updateProductBodySchema,
} from "../../modules/inventory/schemas.js";
import {
  adjustStock,
  createProduct,
  getProduct,
  listLowStock,
  listProducts,
  updateProduct,
} from "../../modules/inventory/service.js";

async function productRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", async (request) => {
    enterRequestContext(request);
  });

  app.get("/api/products/low-stock", async (request) => {
    const actor = await requireCan("product.read");
    return listLowStock(actor.shop.id, actor.user.role as Role);
  });

  app.get("/api/products", async (request) => {
    const actor = await requireCan("product.read");
    const q =
      typeof request.query === "object" &&
      request.query !== null &&
      "q" in request.query &&
      typeof request.query.q === "string"
        ? request.query.q
        : undefined;
    return listProducts(actor.shop.id, q, actor.user.role as Role);
  });

  app.post("/api/products", async (request) => {
    const actor = await requireCan("product.write");
    const parsed = createProductBodySchema.safeParse(request.body);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid request body", 400, parsed.error.flatten());
    }
    return createProduct(actor, parsed.data);
  });

  app.get("/api/products/:id", async (request) => {
    const actor = await requireCan("product.read");
    const { id } = request.params as { id: string };
    return getProduct(actor.shop.id, id, actor.user.role as Role);
  });

  app.patch("/api/products/:id", async (request) => {
    const actor = await requireCan("product.write");
    const { id } = request.params as { id: string };
    const parsed = updateProductBodySchema.safeParse(request.body);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid request body", 400, parsed.error.flatten());
    }
    return updateProduct(actor, id, parsed.data);
  });

  app.post("/api/products/:id/adjust", async (request) => {
    const actor = await requireCan("stock.adjust");
    const { id } = request.params as { id: string };
    const parsed = adjustStockBodySchema.safeParse(request.body);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid request body", 400, parsed.error.flatten());
    }
    return adjustStock(actor, id, parsed.data);
  });
}

Object.defineProperty(productRoutes, Symbol.for("skip-override"), {
  value: true,
  enumerable: false,
});

export default productRoutes;