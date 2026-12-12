import type { FastifyInstance } from "fastify";

import { enterRequestContext, requireCan } from "../../lib/auth.js";
import { fail } from "../../lib/errors.js";
import {
  createStaffBodySchema,
  listStaffQuerySchema,
  updateStaffBodySchema,
} from "../../modules/staff/schemas.js";
import {
  createStaff,
  getStaff,
  listStaff,
  updateStaff,
} from "../../modules/staff/service.js";

async function staffRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", async (request) => {
    enterRequestContext(request);
  });

  app.get("/api/staff", async (request) => {
    const actor = await requireCan("staff.manage");
    const query =
      typeof request.query === "object" && request.query !== null
        ? request.query
        : {};
    const parsed = listStaffQuerySchema.safeParse(query);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid query parameters", 400, parsed.error.flatten());
    }
    return listStaff(actor.shop.id, parsed.data);
  });

  app.post("/api/staff", async (request) => {
    const actor = await requireCan("staff.manage");
    const parsed = createStaffBodySchema.safeParse(request.body);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid request body", 400, parsed.error.flatten());
    }
    return createStaff(actor, parsed.data);
  });

  app.get("/api/staff/:id", async (request) => {
    const actor = await requireCan("staff.manage");
    const { id } = request.params as { id: string };
    return getStaff(actor.shop.id, id);
  });

  app.patch("/api/staff/:id", async (request) => {
    const actor = await requireCan("staff.manage");
    const { id } = request.params as { id: string };
    const parsed = updateStaffBodySchema.safeParse(request.body);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid request body", 400, parsed.error.flatten());
    }
    return updateStaff(actor, id, parsed.data);
  });
}

Object.defineProperty(staffRoutes, Symbol.for("skip-override"), {
  value: true,
  enumerable: false,
});

export default staffRoutes;