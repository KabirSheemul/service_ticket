import { Prisma, PrismaClient, ProductCategory } from "@prisma/client";

import { seedMvpStaff } from "./mvp-staff";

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
] as const;

const BRAND_MODELS: Record<(typeof BRANDS)[number], readonly string[]> = {
  Samsung: ["Galaxy A05", "Galaxy A15", "Galaxy A25"],
  Xiaomi: ["Xiaomi 13", "Xiaomi 14", "Xiaomi 14T"],
  Redmi: ["Redmi Note 13", "Redmi Note 12", "Redmi 13C"],
  Vivo: ["Vivo Y21", "Vivo Y17s", "Vivo Y27"],
  Oppo: ["Oppo A18", "Oppo A38", "Oppo A58"],
  Realme: ["Realme C51", "Realme C53", "Realme Note 50"],
  Infinix: ["Infinix Hot 40", "Infinix Smart 8", "Infinix Note 30"],
  Tecno: ["Tecno Spark 20", "Tecno Camon 20", "Tecno Pop 8"],
  Apple: ["iPhone 11", "iPhone 12", "iPhone 13"],
  Symphony: ["Symphony Z60", "Symphony Z47", "Symphony i18"],
  Itel: ["Itel A70", "Itel S23", "Itel P40"],
  Nokia: ["Nokia C32", "Nokia G21", "Nokia C22"],
};

type SeedProduct = {
  sku: string;
  name: string;
  category: ProductCategory;
  costPrice: string;
  sellPrice: string;
  stockQty: string;
};

const PRODUCTS: readonly SeedProduct[] = [
  {
    sku: "TG-GENERIC",
    name: "Tempered glass",
    category: ProductCategory.ACCESSORY,
    costPrice: "80.00",
    sellPrice: "150.00",
    stockQty: "20.00",
  },
  {
    sku: "PORT-TYPEC",
    name: "Charging port Type-C",
    category: ProductCategory.SPARE_PART,
    costPrice: "120.00",
    sellPrice: "350.00",
    stockQty: "10.00",
  },
  {
    sku: "BATT-GENERIC",
    name: "Battery",
    category: ProductCategory.SPARE_PART,
    costPrice: "400.00",
    sellPrice: "900.00",
    stockQty: "5.00",
  },
  {
    sku: "CRED-UNLOCK",
    name: "Software unlock credit",
    category: ProductCategory.SOFTWARE_CREDIT,
    costPrice: "0.00",
    sellPrice: "500.00",
    stockQty: "10.00",
  },
];

type DbClient = PrismaClient | Prisma.TransactionClient;

export async function seedCatalog(existing?: DbClient): Promise<void> {
  const owned = existing === undefined ? new PrismaClient() : undefined;
  const db = existing ?? owned!;

  try {
    const shop = await db.shop.findFirst({
      where: { name: SHOP_NAME },
      orderBy: { createdAt: "desc" },
    });
    if (!shop) {
      throw new Error(`Shop not found: ${SHOP_NAME}`);
    }

    for (const name of BRANDS) {
      await db.brand.upsert({
        where: { shopId_name: { shopId: shop.id, name } },
        create: { shopId: shop.id, name },
        update: { isActive: true },
      });
    }

    const brands = await db.brand.findMany({ where: { shopId: shop.id } });
    const brandByName = new Map(brands.map((row) => [row.name, row]));

    for (const brandName of BRANDS) {
      const brand = brandByName.get(brandName);
      if (!brand) continue;

      for (const modelName of BRAND_MODELS[brandName]) {
        await db.deviceModel.upsert({
          where: {
            shopId_brandId_name: {
              shopId: shop.id,
              brandId: brand.id,
              name: modelName,
            },
          },
          create: {
            shopId: shop.id,
            brandId: brand.id,
            name: modelName,
          },
          update: { isActive: true },
        });
      }
    }

    for (const product of PRODUCTS) {
      const costPrice = new Prisma.Decimal(product.costPrice);
      const sellPrice = new Prisma.Decimal(product.sellPrice);
      const stockQty = new Prisma.Decimal(product.stockQty);

      await db.product.upsert({
        where: { shopId_sku: { shopId: shop.id, sku: product.sku } },
        create: {
          shopId: shop.id,
          sku: product.sku,
          name: product.name,
          category: product.category,
          costPrice,
          sellPrice,
          stockQty,
        },
        update: {
          name: product.name,
          category: product.category,
          costPrice,
          sellPrice,
          stockQty,
          isActive: true,
        },
      });
    }

    await seedMvpStaff(db, shop.id);
  } finally {
    if (owned) {
      await owned.$disconnect();
    }
  }
}