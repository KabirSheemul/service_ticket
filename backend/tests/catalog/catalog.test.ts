import "../auth/env";

import crypto from "node:crypto";

import type { FastifyInstance } from "fastify";
import Fastify from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hashPassword } from "../../src/lib/auth";
import { db } from "../../src/lib/db";
import { AppError } from "../../src/lib/errors";
import { searchModels } from "../../src/modules/catalog/service";
import authRoutes from "../../src/routes/auth/routes";
import catalogRoutes from "../../src/routes/catalog/routes";

type ErrorBody = { error: { code: string; message: string } };

type BrandBody = { id: string; name: string; isActive: boolean };

type ModelBody = { id: string; name: string; brandId: string; isActive: boolean };

type ModelSearch = {
  models: { id: string; name: string; brandId: string; brandName: string }[];
};

function cookieHeader(headers: Record<string, unknown>): string {
  const raw = headers["set-cookie"];
  if (Array.isArray(raw)) return raw.join("\n");
  return typeof raw === "string" ? raw : "";
}

function sessionToken(header: string): string | undefined {
  const match = /(?:^|\n)st_session=([^;\n]*)/.exec(header);
  if (!match || match[1] === "") return undefined;
  return decodeURIComponent(match[1]);
}

describe("catalog", () => {
  const suffix = crypto.randomBytes(4).toString("hex");
  const password = "catalog-secret-1";
  let shopId = "";
  let app: FastifyInstance;
  const cookies: Record<string, string> = {};

  beforeAll(async () => {
    app = Fastify();
    app.setErrorHandler((error, _request, reply) => {
      if (error instanceof AppError) {
        return reply.status(error.status).send({
          error: {
            code: error.code,
            message: error.message,
            details: error.details,
          },
        });
      }
      return reply.status(500).send({
        error: { code: "BAD_STATE", message: "Internal server error" },
      });
    });
    await app.register(authRoutes);
    await app.register(catalogRoutes);

    const shop = await db.shop.create({ data: { name: `ST-006 ${suffix}` } });
    shopId = shop.id;

    const users = [
      ["mgr", "MANAGER"],
      ["desk", "FRONT_DESK"],
    ] as const;
    for (const [name, role] of users) {
      await db.user.create({
        data: {
          shopId,
          username: `${name}-${suffix}`,
          fullName: name,
          role,
          passwordHash: await hashPassword(password),
        },
      });
    }
    for (const name of ["mgr", "desk"]) {
      const response = await app.inject({
        method: "POST",
        url: "/api/auth/login",
        payload: { username: `${name}-${suffix}`, password },
      });
      expect(response.statusCode).toBe(200);
      const token = sessionToken(cookieHeader(response.headers));
      expect(token).toBeTruthy();
      cookies[name] = `st_session=${token}`;
    }
  }, 60_000);

  afterAll(async () => {
    if (shopId) {
      await db.deviceModel.deleteMany({ where: { shopId } });
      await db.brand.deleteMany({ where: { shopId } });
      await db.auditEvent.deleteMany({ where: { shopId } });
      await db.session.deleteMany({ where: { user: { shopId } } });
      await db.user.deleteMany({ where: { shopId } });
      await db.shop.deleteMany({ where: { id: shopId } });
    }
    if (app) await app.close();
    await db.$disconnect();
  });

  function headers(role: "mgr" | "desk") {
    return { cookie: cookies[role] };
  }

  async function postBrand(role: "mgr" | "desk", name: string) {
    return app.inject({
      method: "POST",
      url: "/api/catalog/brands",
      headers: headers(role),
      payload: { name },
    });
  }

  async function postModel(role: "mgr" | "desk", brandId: string, name: string) {
    return app.inject({
      method: "POST",
      url: `/api/catalog/brands/${brandId}/models`,
      headers: headers(role),
      payload: { name },
    });
  }

  it("manager creates Samsung and Galaxy A05, searchModels finds a05, deactivate hides it, and audit CATALOG_CHANGED is written", async () => {
    const before = await db.auditEvent.count({
      where: { shopId, action: "CATALOG_CHANGED" },
    });

    const brandRes = await postBrand("mgr", "Samsung");
    expect(brandRes.statusCode).toBe(200);
    const brand = brandRes.json() as BrandBody;
    expect(brand.name).toBe("Samsung");
    expect(brand.isActive).toBe(true);

    const modelRes = await postModel("mgr", brand.id, "Galaxy A05");
    expect(modelRes.statusCode).toBe(200);
    const model = modelRes.json() as ModelBody;
    expect(model).toMatchObject({ name: "Galaxy A05", brandId: brand.id, isActive: true });

    const created = await db.auditEvent.count({
      where: { shopId, action: "CATALOG_CHANGED" },
    });
    expect(created).toBe(before + 2);

    const hits = await searchModels(shopId, "a05");
    expect(hits).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: model.id,
          name: "Galaxy A05",
          brandId: brand.id,
          brandName: "Samsung",
        }),
      ]),
    );

    const patch = await app.inject({
      method: "PATCH",
      url: `/api/catalog/models/${model.id}`,
      headers: headers("mgr"),
      payload: { isActive: false },
    });
    expect(patch.statusCode).toBe(200);
    expect((patch.json() as ModelBody).isActive).toBe(false);

    const updated = await db.auditEvent.count({
      where: { shopId, action: "CATALOG_CHANGED" },
    });
    expect(updated).toBe(created + 1);

    const after = await searchModels(shopId, "a05");
    expect(after.find((row) => row.id === model.id)).toBeUndefined();
  });

  it("front desk receives 403 on create and 200 on search", async () => {
    const denied = await postBrand("desk", `Blocked ${suffix}`);
    expect(denied.statusCode).toBe(403);

    const search = await app.inject({
      method: "GET",
      url: "/api/catalog/models?q=a05",
      headers: headers("desk"),
    });
    expect(search.statusCode).toBe(200);
    const body = search.json() as ModelSearch;
    expect(Array.isArray(body.models)).toBe(true);
  });

  it("duplicate brand name and duplicate model name return CONFLICT", async () => {
    const first = await postBrand("mgr", "Nokia");
    expect(first.statusCode).toBe(200);
    const brand = first.json() as BrandBody;

    const again = await postBrand("mgr", "Nokia");
    expect(again.statusCode).toBe(409);
    expect((again.json() as ErrorBody).error.code).toBe("CONFLICT");

    const lower = await postBrand("mgr", "nokia");
    expect(lower.statusCode).toBe(409);
    expect((lower.json() as ErrorBody).error.code).toBe("CONFLICT");

    const model = await postModel("mgr", brand.id, "C21");
    expect(model.statusCode).toBe(200);
    const dup = await postModel("mgr", brand.id, "C21");
    expect(dup.statusCode).toBe(409);
    expect((dup.json() as ErrorBody).error.code).toBe("CONFLICT");

    const other = await postBrand("mgr", "HMD");
    expect(other.statusCode).toBe(200);
    const otherBrand = other.json() as BrandBody;
    const sameName = await postModel("mgr", otherBrand.id, "C21");
    expect(sameName.statusCode).toBe(200);
  });
});
