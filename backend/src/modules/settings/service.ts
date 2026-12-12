import type { Prisma, Shop, ShopSettings } from "@prisma/client";

import { writeAudit } from "../../lib/audit.js";
import type { SessionPayload } from "../../lib/auth.js";
import { db } from "../../lib/db.js";
import { fail } from "../../lib/errors.js";
import { can, type Role } from "../../lib/rbac.js";
import type { UpdatePoliciesBody, UpdateShopProfileBody } from "./schemas.js";

export type ShopProfileDto = {
  name: string;
  phone: string | null;
  altPhone: string | null;
  address: string | null;
  logoUrl: string | null;
  slipFooterEn: string | null;
  slipFooterBn: string | null;
};

export type PoliciesDto = {
  allowCreditDelivery: boolean;
  allowWalkinWithoutPhone: boolean;
  stockDeductOn: "ON_ADD" | "ON_DELIVER";
  technicianCanCollectPay: boolean;
  imeiRequiredMode: "WARN" | "REQUIRED" | "OFF";
  defaultPromiseHours: number;
  unclaimedAfterDays: number;
};

const DEFAULT_POLICIES: PoliciesDto = {
  allowCreditDelivery: true,
  allowWalkinWithoutPhone: true,
  stockDeductOn: "ON_ADD",
  technicianCanCollectPay: true,
  imeiRequiredMode: "WARN",
  defaultPromiseHours: 24,
  unclaimedAfterDays: 30,
};

function toProfileDto(shop: Shop): ShopProfileDto {
  return {
    name: shop.name,
    phone: shop.phone,
    altPhone: shop.altPhone,
    address: shop.address,
    logoUrl: shop.logoUrl,
    slipFooterEn: shop.slipFooterEn,
    slipFooterBn: shop.slipFooterBn,
  };
}

function profileSnapshot(shop: Shop): Prisma.InputJsonObject {
  return {
    name: shop.name,
    phone: shop.phone,
    altPhone: shop.altPhone,
    address: shop.address,
    logoUrl: shop.logoUrl,
    slipFooterEn: shop.slipFooterEn,
    slipFooterBn: shop.slipFooterBn,
  };
}

function policiesFromRow(row: ShopSettings): PoliciesDto {
  return {
    allowCreditDelivery: row.allowCreditDelivery,
    allowWalkinWithoutPhone: row.allowWalkinWithoutPhone,
    stockDeductOn: row.stockDeductOn as PoliciesDto["stockDeductOn"],
    technicianCanCollectPay: row.technicianCanCollectPay,
    imeiRequiredMode: row.imeiRequiredMode as PoliciesDto["imeiRequiredMode"],
    defaultPromiseHours: row.defaultPromiseHours,
    unclaimedAfterDays: row.unclaimedAfterDays,
  };
}

function policiesSnapshot(policies: PoliciesDto): Prisma.InputJsonObject {
  return { ...policies };
}

function normalizeOptionalString(value: string | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

export async function getShopProfile(shopId: string): Promise<ShopProfileDto> {
  const shop = await db.shop.findUnique({ where: { id: shopId } });
  if (!shop) {
    fail("NOT_FOUND", "Shop not found", 404);
  }
  return toProfileDto(shop);
}

export async function updateShopProfile(
  actor: SessionPayload,
  input: UpdateShopProfileBody,
): Promise<ShopProfileDto> {
  if (!can(actor.user.role as Role, "settings.manage_limited")) {
    fail("FORBIDDEN", "You do not have permission", 403);
  }

  const shopId = actor.shop.id;
  const existing = await db.shop.findUnique({ where: { id: shopId } });
  if (!existing) {
    fail("NOT_FOUND", "Shop not found", 404);
  }

  const shop = await db.$transaction(async (tx) => {
    const updated = await tx.shop.update({
      where: { id: shopId },
      data: {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.phone !== undefined ? { phone: normalizeOptionalString(input.phone) } : {}),
        ...(input.altPhone !== undefined
          ? { altPhone: normalizeOptionalString(input.altPhone) }
          : {}),
        ...(input.address !== undefined
          ? { address: normalizeOptionalString(input.address) }
          : {}),
        ...(input.logoUrl !== undefined
          ? { logoUrl: normalizeOptionalString(input.logoUrl) }
          : {}),
        ...(input.slipFooterEn !== undefined
          ? { slipFooterEn: normalizeOptionalString(input.slipFooterEn) }
          : {}),
        ...(input.slipFooterBn !== undefined
          ? { slipFooterBn: normalizeOptionalString(input.slipFooterBn) }
          : {}),
      },
    });
    await writeAudit(tx, {
      shopId,
      actorUserId: actor.user.id,
      action: "SETTINGS_CHANGED",
      entityType: "shop",
      entityId: shopId,
      before: profileSnapshot(existing),
      after: profileSnapshot(updated),
    });
    return updated;
  });

  return toProfileDto(shop);
}

export async function getPolicies(shopId: string): Promise<PoliciesDto> {
  const row = await db.shopSettings.findUnique({ where: { shopId } });
  if (!row) {
    return DEFAULT_POLICIES;
  }
  return policiesFromRow(row);
}

export async function updatePolicies(
  actor: SessionPayload,
  input: UpdatePoliciesBody,
): Promise<PoliciesDto> {
  if (!can(actor.user.role as Role, "settings.manage")) {
    fail("FORBIDDEN", "You do not have permission", 403);
  }

  const shopId = actor.shop.id;
  const existingRow = await db.shopSettings.findUnique({ where: { shopId } });
  const before = existingRow ? policiesFromRow(existingRow) : DEFAULT_POLICIES;

  const row = await db.$transaction(async (tx) => {
    const updated = await tx.shopSettings.upsert({
      where: { shopId },
      create: {
        shopId,
        allowCreditDelivery:
          input.allowCreditDelivery ?? DEFAULT_POLICIES.allowCreditDelivery,
        allowWalkinWithoutPhone:
          input.allowWalkinWithoutPhone ?? DEFAULT_POLICIES.allowWalkinWithoutPhone,
        stockDeductOn: input.stockDeductOn ?? DEFAULT_POLICIES.stockDeductOn,
        technicianCanCollectPay:
          input.technicianCanCollectPay ?? DEFAULT_POLICIES.technicianCanCollectPay,
        imeiRequiredMode: input.imeiRequiredMode ?? DEFAULT_POLICIES.imeiRequiredMode,
        defaultPromiseHours:
          input.defaultPromiseHours ?? DEFAULT_POLICIES.defaultPromiseHours,
        unclaimedAfterDays:
          input.unclaimedAfterDays ?? DEFAULT_POLICIES.unclaimedAfterDays,
      },
      update: {
        ...(input.allowCreditDelivery !== undefined
          ? { allowCreditDelivery: input.allowCreditDelivery }
          : {}),
        ...(input.allowWalkinWithoutPhone !== undefined
          ? { allowWalkinWithoutPhone: input.allowWalkinWithoutPhone }
          : {}),
        ...(input.stockDeductOn !== undefined ? { stockDeductOn: input.stockDeductOn } : {}),
        ...(input.technicianCanCollectPay !== undefined
          ? { technicianCanCollectPay: input.technicianCanCollectPay }
          : {}),
        ...(input.imeiRequiredMode !== undefined
          ? { imeiRequiredMode: input.imeiRequiredMode }
          : {}),
        ...(input.defaultPromiseHours !== undefined
          ? { defaultPromiseHours: input.defaultPromiseHours }
          : {}),
        ...(input.unclaimedAfterDays !== undefined
          ? { unclaimedAfterDays: input.unclaimedAfterDays }
          : {}),
      },
    });
    await writeAudit(tx, {
      shopId,
      actorUserId: actor.user.id,
      action: "SETTINGS_CHANGED",
      entityType: "shop_settings",
      entityId: shopId,
      before: policiesSnapshot(before),
      after: policiesSnapshot(policiesFromRow(updated)),
    });
    return updated;
  });

  return policiesFromRow(row);
}