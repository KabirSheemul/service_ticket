import type { FastifyInstance } from "fastify";

import { enterRequestContext, requireSession } from "../../lib/auth.js";
import { fail } from "../../lib/errors.js";
import {
  changePassword,
  login,
  logout,
} from "../../modules/auth/service.js";
import {
  changePasswordBodySchema,
  loginBodySchema,
} from "../../modules/auth/schemas.js";

async function authRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", async (request) => {
    enterRequestContext(request);
  });

  app.post("/api/auth/login", async (request, reply) => {
    const parsed = loginBodySchema.safeParse(request.body);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid request body", 400, parsed.error.flatten());
    }
    const session = await login(request, reply, parsed.data);
    return session;
  });

  app.post("/api/auth/logout", async (request, reply) => {
    await logout(request, reply);
    return { ok: true };
  });

  app.get("/api/auth/session", async () => {
    const session = await requireSession();
    return session;
  });

  app.post("/api/auth/password", async (request, _reply) => {
    const parsed = changePasswordBodySchema.safeParse(request.body);
    if (!parsed.success) {
      fail("VALIDATION", "Invalid request body", 400, parsed.error.flatten());
    }
    const session = await requireSession();
    await changePassword(session, parsed.data);
    return { ok: true };
  });
}

Object.defineProperty(authRoutes, Symbol.for("skip-override"), {
  value: true,
  enumerable: false,
});

export default authRoutes;