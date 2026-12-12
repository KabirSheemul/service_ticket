import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { enterRequestContext, requireCan } from "../../../lib/auth.js";
import { fail } from "../../../lib/errors.js";
import {
  deleteTag,
  listStatusLabels,
  listTags,
  saveStatusLabel,
  saveTag,
} from "../../../modules/settings/labels.js";

const saveTagBodySchema = z.object({
  id: z.string().uuid().optional(),
  label: z.string(),
  color: z.string(),
});

const saveStatusBodySchema = z.object({
  status: z.string(),
  displayName: z.string(),
});

async function labelRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", async (request) => {
    enterRequestContext(request);
  });

  app.get("/api/settings/labels/tags", async (request) => {
    const actor = await requireCan("settings.manage_limited");
    return listTags(actor.shop.id);
  });

  app.post("/api/settings/labels/tags", async (request) => {
    const actor = await requireCan("settings.manage_limited");
    const parsed = saveTagBodySchema.safeParse(request.body);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid request body", 400, parsed.error.flatten());
    }
    return saveTag(actor, parsed.data);
  });

  app.delete("/api/settings/labels/tags/:id", async (request) => {
    const actor = await requireCan("settings.manage_limited");
    const { id } = request.params as { id: string };
    return deleteTag(actor, id);
  });

  app.get("/api/settings/labels/statuses", async (request) => {
    const actor = await requireCan("settings.manage_limited");
    return listStatusLabels(actor.shop.id);
  });

  app.put("/api/settings/labels/statuses", async (request) => {
    const actor = await requireCan("settings.manage_limited");
    const parsed = saveStatusBodySchema.safeParse(request.body);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid request body", 400, parsed.error.flatten());
    }
    return saveStatusLabel(actor, parsed.data.status, parsed.data.displayName);
  });
}

Object.defineProperty(labelRoutes, Symbol.for("skip-override"), {
  value: true,
  enumerable: false,
});

export default labelRoutes;