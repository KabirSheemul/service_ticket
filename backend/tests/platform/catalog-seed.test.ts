import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";

import { seedCatalog } from "../../prisma/seed/catalog";

const runCatalog = seedCatalog as (db?: Prisma.TransactionClient) => Promise<void>;

const SHOP_NAME = "Al-Amin Mobile Service";

const BRANDS = [
  "Samsung",
  "Xiaomi",
  "Redmi",
  "Vivo",
  "Oppo",
  "Realme",
  "Infinix",
  "Tecno",
  "Apple",
  "Symphony",
  "Itel",
  "Nokia",
];

const MODEL_BRANDS = [
  "Samsung",
  "Xiaomi",
  "Redmi",
  "Vivo",
  "Oppo",
  "Realme",
  "Infinix",
  "Tecno",
];

const EXAMPLE_MODELS = ["Galaxy A05", "Galaxy A15", "Redmi Note 13", "Vivo Y21"];

const SKUS = ["TG-GENERIC", "PORT-TYPEC", "BATT-GENERIC", "CRED-UNLOCK"] as const;

describe("catalog seed", () => {
  process.env.DATABASE_URL ??=
    "postgresql://serviceticket:serviceticket@127.0.0.1:5432/serviceticket";

  const db = new PrismaClient();

  afterAll(async () => {
    await db.$disconnect();
  });

  it("upserts brands, models, and sample SKUs once inside a rolled-back transaction", async () => {
    await db.$transaction(async (tx) => {
      const shop = await tx.shop.create({ data: { name: SHOP_NAME } });
      await runCatalog(tx);
      const first = await tx.brand.findMany({ where: { shopId: shop.id } });
      await runCatalog(tx);
      const second = await tx.brand.findMany({ where: { shopId: shop.id } });

      expect(second).toHaveLength(first.length);
      expect(second.map((brand) => brand.name).sort()).toEqual([...BRANDS].sort());

      for (const brandName of MODEL_BRANDS) {
        const brand = second.find((row) => row.name === brandName);
        expect(brand, brandName).toBeTruthy();
        const models = await tx.deviceModel.count({
          where: { shopId: shop.id, brandId: brand!.id },
        });
        expect(models, brandName).toBeGreaterThanOrEqual(3);
      }

      for (const name of EXAMPLE_MODELS) {
        const model = await tx.deviceModel.findFirst({
          where: { shopId: shop.id, name },
        });
        expect(model, name).not.toBeNull();
      }

      for (const sku of SKUS) {
        expect(
          await tx.product.count({ where: { shopId: shop.id, sku } }),
          sku,
        ).toBe(1);
      }

      const credit = await tx.product.findUniqueOrThrow({
        where: { shopId_sku: { shopId: shop.id, sku: "CRED-UNLOCK" } },
      });
      expect(credit.category).toBe("SOFTWARE_CREDIT");
      expect(credit.stockQty).toBeInstanceOf(Prisma.Decimal);
      expect(credit.costPrice).toBeInstanceOf(Prisma.Decimal);
      expect(credit.sellPrice).toBeInstanceOf(Prisma.Decimal);
      expect(typeof credit.stockQty).not.toBe("number");
      expect(credit.stockQty.toFixed(2)).toBe("10.00");
      expect(credit.costPrice.toFixed(2)).toBe("0.00");
      expect(credit.sellPrice.toFixed(2)).toBe("500.00");

      throw new Error("ROLLBACK");
    }).then(
      () => {
        throw new Error("catalog seed transaction committed");
      },
      (error: unknown) => {
        if (error instanceof Error && error.message === "ROLLBACK") return;
        throw error;
      },
    );
  });
});
