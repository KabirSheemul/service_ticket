import type { Brand, DeviceModel, Prisma } from "@prisma/client";

import { writeAudit } from "../../lib/audit.js";
import type { SessionPayload } from "../../lib/auth.js";
import { db } from "../../lib/db.js";
import { fail } from "../../lib/errors.js";
import type { CreateNameBody, UpdateBrandBody, UpdateModelBody } from "./schemas.js";

export type BrandDto = { id: string; name: string; isActive: boolean };
export type ModelDto = { id: string; name: string; brandId: string; isActive: boolean };
export type ModelSearchRow = {
  id: string;
  name: string;
  brandId: string;
  brandName: string;
};

function isPrismaUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code: string }).code === "P2002"
  );
}

function brandSnapshot(brand: Brand): Prisma.InputJsonObject {
  return { name: brand.name, isActive: brand.isActive };
}

function modelSnapshot(model: DeviceModel): Prisma.InputJsonObject {
  return { name: model.name, brandId: model.brandId, isActive: model.isActive };
}

function toBrandDto(brand: Brand): BrandDto {
  return { id: brand.id, name: brand.name, isActive: brand.isActive };
}

function toModelDto(model: DeviceModel): ModelDto {
  return {
    id: model.id,
    name: model.name,
    brandId: model.brandId,
    isActive: model.isActive,
  };
}

async function findBrandInShop(shopId: string, id: string): Promise<Brand> {
  const brand = await db.brand.findFirst({ where: { id, shopId } });
  if (!brand) {
    fail("NOT_FOUND", "Brand not found", 404);
  }
  return brand;
}

async function findModelInShop(shopId: string, id: string): Promise<DeviceModel> {
  const model = await db.deviceModel.findFirst({ where: { id, shopId } });
  if (!model) {
    fail("NOT_FOUND", "Device model not found", 404);
  }
  return model;
}

async function assertBrandNameAvailable(
  shopId: string,
  name: string,
  excludeId?: string,
): Promise<void> {
  const existing = await db.brand.findFirst({
    where: {
      shopId,
      name: { equals: name, mode: "insensitive" },
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
  });
  if (existing) {
    fail("CONFLICT", "A brand with this name already exists", 409);
  }
}

async function assertModelNameAvailable(
  shopId: string,
  brandId: string,
  name: string,
  excludeId?: string,
): Promise<void> {
  const existing = await db.deviceModel.findFirst({
    where: {
      shopId,
      brandId,
      name: { equals: name, mode: "insensitive" },
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
  });
  if (existing) {
    fail("CONFLICT", "A model with this name already exists for this brand", 409);
  }
}

export async function searchModels(
  shopId: string,
  q: string,
): Promise<ModelSearchRow[]> {
  const query = q.trim();
  const rows = await db.deviceModel.findMany({
    where: {
      shopId,
      isActive: true,
      brand: { isActive: true },
      ...(query !== ""
        ? { name: { contains: query, mode: "insensitive" } }
        : {}),
    },
    include: { brand: true },
    orderBy: [{ brand: { name: "asc" } }, { name: "asc" }],
    take: 20,
  });

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    brandId: row.brandId,
    brandName: row.brand.name,
  }));
}

export async function listBrands(shopId: string): Promise<{
  brands: (BrandDto & { models: ModelDto[] })[];
}> {
  const rows = await db.brand.findMany({
    where: { shopId },
    include: {
      models: { orderBy: { name: "asc" } },
    },
    orderBy: { name: "asc" },
  });

  return {
    brands: rows.map((row) => ({
      ...toBrandDto(row),
      models: row.models.map((model) => toModelDto(model)),
    })),
  };
}

export async function createBrand(
  actor: SessionPayload,
  input: CreateNameBody,
): Promise<BrandDto> {
  const shopId = actor.shop.id;
  const name = input.name.trim();
  await assertBrandNameAvailable(shopId, name);

  try {
    return await db.$transaction(async (tx) => {
      const brand = await tx.brand.create({
        data: { shopId, name },
      });
      await writeAudit(tx, {
        shopId,
        actorUserId: actor.user.id,
        action: "CATALOG_CHANGED",
        entityType: "brand",
        entityId: brand.id,
        after: brandSnapshot(brand),
      });
      return toBrandDto(brand);
    });
  } catch (error) {
    if (isPrismaUniqueViolation(error)) {
      fail("CONFLICT", "A brand with this name already exists", 409);
    }
    throw error;
  }
}

export async function updateBrand(
  actor: SessionPayload,
  id: string,
  input: UpdateBrandBody,
): Promise<BrandDto> {
  const shopId = actor.shop.id;
  const existing = await findBrandInShop(shopId, id);
  const name =
    input.name !== undefined ? input.name.trim() : existing.name;
  if (input.name !== undefined) {
    await assertBrandNameAvailable(shopId, name, id);
  }

  try {
    return await db.$transaction(async (tx) => {
      const brand = await tx.brand.update({
        where: { id },
        data: {
          ...(input.name !== undefined ? { name } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        },
      });
      await writeAudit(tx, {
        shopId,
        actorUserId: actor.user.id,
        action: "CATALOG_CHANGED",
        entityType: "brand",
        entityId: brand.id,
        before: brandSnapshot(existing),
        after: brandSnapshot(brand),
      });
      return toBrandDto(brand);
    });
  } catch (error) {
    if (isPrismaUniqueViolation(error)) {
      fail("CONFLICT", "A brand with this name already exists", 409);
    }
    throw error;
  }
}

export async function createModel(
  actor: SessionPayload,
  brandId: string,
  input: CreateNameBody,
): Promise<ModelDto> {
  const shopId = actor.shop.id;
  await findBrandInShop(shopId, brandId);
  const name = input.name.trim();
  await assertModelNameAvailable(shopId, brandId, name);

  try {
    return await db.$transaction(async (tx) => {
      const model = await tx.deviceModel.create({
        data: { shopId, brandId, name },
      });
      await writeAudit(tx, {
        shopId,
        actorUserId: actor.user.id,
        action: "CATALOG_CHANGED",
        entityType: "model",
        entityId: model.id,
        after: modelSnapshot(model),
      });
      return toModelDto(model);
    });
  } catch (error) {
    if (isPrismaUniqueViolation(error)) {
      fail("CONFLICT", "A model with this name already exists for this brand", 409);
    }
    throw error;
  }
}

export async function updateModel(
  actor: SessionPayload,
  id: string,
  input: UpdateModelBody,
): Promise<ModelDto> {
  const shopId = actor.shop.id;
  const existing = await findModelInShop(shopId, id);
  const brandId = existing.brandId;
  const name =
    input.name !== undefined ? input.name.trim() : existing.name;
  if (input.name !== undefined) {
    await assertModelNameAvailable(shopId, brandId, name, id);
  }

  try {
    return await db.$transaction(async (tx) => {
      const model = await tx.deviceModel.update({
        where: { id },
        data: {
          ...(input.name !== undefined ? { name } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        },
      });
      await writeAudit(tx, {
        shopId,
        actorUserId: actor.user.id,
        action: "CATALOG_CHANGED",
        entityType: "model",
        entityId: model.id,
        before: modelSnapshot(existing),
        after: modelSnapshot(model),
      });
      return toModelDto(model);
    });
  } catch (error) {
    if (isPrismaUniqueViolation(error)) {
      fail("CONFLICT", "A model with this name already exists for this brand", 409);
    }
    throw error;
  }
}