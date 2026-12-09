import path from "node:path";
import { fileURLToPath } from "node:url";

import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

import { seedCatalog } from "./seed/catalog";

const SHOP_NAME = "Al-Amin Mobile Service";

export async function seed(existing?: PrismaClient): Promise<void> {
  const db = existing ?? new PrismaClient();
  const ownsClient = existing === undefined;
  try {
  const password = process.env.SEED_OWNER_PASSWORD;
  if (!password) {
    throw new Error("SEED_OWNER_PASSWORD is required");
  }
  const passwordHash = await bcrypt.hash(password, 10);

  const current = await db.shop.findFirst({ where: { name: SHOP_NAME } });
  const shop = current
    ? await db.shop.update({
        where: { id: current.id },
        data: {
          address: "Dhaka, Bangladesh",
          phone: "01710000000",
          timezone: "Asia/Dhaka",
          currency: "BDT",
        },
      })
    : await db.shop.create({
        data: {
          name: SHOP_NAME,
          address: "Dhaka, Bangladesh",
          phone: "01710000000",
          timezone: "Asia/Dhaka",
          currency: "BDT",
        },
      });

  await db.shopSettings.upsert({
    where: { shopId: shop.id },
    update: {
      allowCreditDelivery: true,
      allowWalkinWithoutPhone: true,
      stockDeductOn: "ON_ADD",
      technicianCanCollectPay: true,
      imeiRequiredMode: "WARN",
      defaultPromiseHours: 24,
      unclaimedAfterDays: 30,
      messageTemplates: {},
    },
    create: {
      shopId: shop.id,
      allowCreditDelivery: true,
      allowWalkinWithoutPhone: true,
      stockDeductOn: "ON_ADD",
      technicianCanCollectPay: true,
      imeiRequiredMode: "WARN",
      defaultPromiseHours: 24,
      unclaimedAfterDays: 30,
      messageTemplates: {},
    },
  });

  await db.user.upsert({
    where: { shopId_username: { shopId: shop.id, username: "owner" } },
    update: {
      fullName: "Shop Owner",
      role: "OWNER",
      passwordHash,
      isActive: true,
    },
    create: {
      shopId: shop.id,
      username: "owner",
      fullName: "Shop Owner",
      role: "OWNER",
      passwordHash,
    },
  });

  await seedCatalog();
  } finally {
    if (ownsClient) await db.$disconnect();
  }
}

const entry = process.argv[1] ? path.resolve(process.argv[1]) : "";
const self = path.resolve(fileURLToPath(import.meta.url));
if (entry && entry === self) {
  seed().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
