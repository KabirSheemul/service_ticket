import type { FastifyInstance } from "fastify";

import { enterRequestContext, requireCan } from "../../lib/auth.js";
import { fail } from "../../lib/errors.js";
import {
  createNameBodySchema,
  updateBrandBodySchema,
  updateModelBodySchema,
} from "../../modules/catalog/schemas.js";
import {
  createBrand,
  createModel,
  listBrands,
  searchModels,
  updateBrand,
  updateModel,
} from "../../modules/catalog/service.js";

async function catalogRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", async (request) => {
    enterRequestContext(request);
  });

  app.get("/api/catalog/models", async (request) => {
    const actor = await requireCan("ticket.create");
    const q =
      typeof request.query === "object" &&
      request.query !== null &&
      "q" in request.query &&
      typeof request.query.q === "string"
        ? request.query.q
        : "";
    const models = await searchModels(actor.shop.id, q);
    return { models };
  });

  app.get("/api/catalog/brands", async (request) => {
    const actor = await requireCan("settings.manage_limited");
    return listBrands(actor.shop.id);
  });

  app.post("/api/catalog/brands", async (request) => {
    const actor = await requireCan("settings.manage_limited");
    const parsed = createNameBodySchema.safeParse(request.body);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid request body", 400, parsed.error.flatten());
    }
    return createBrand(actor, parsed.data);
  });

  app.patch("/api/catalog/brands/:id", async (request) => {
    const actor = await requireCan("settings.manage_limited");
    const { id } = request.params as { id: string };
    const parsed = updateBrandBodySchema.safeParse(request.body);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid request body", 400, parsed.error.flatten());
    }
    return updateBrand(actor, id, parsed.data);
  });

  app.post("/api/catalog/brands/:id/models", async (request) => {
    const actor = await requireCan("settings.manage_limited");
    const { id: brandId } = request.params as { id: string };
    const parsed = createNameBodySchema.safeParse(request.body);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid request body", 400, parsed.error.flatten());
    }
    return createModel(actor, brandId, parsed.data);
  });

  app.patch("/api/catalog/models/:id", async (request) => {
    const actor = await requireCan("settings.manage_limited");
    const { id } = request.params as { id: string };
    const parsed = updateModelBodySchema.safeParse(request.body);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid request body", 400, parsed.error.flatten());
    }
    return updateModel(actor, id, parsed.data);
  });
}

Object.defineProperty(catalogRoutes, Symbol.for("skip-override"), {
  value: true,
  enumerable: false,
});

export default catalogRoutes;