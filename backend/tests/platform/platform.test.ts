import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function repoRoot(): string {
  let dir = process.cwd();
  while (!fs.existsSync(path.join(dir, "pnpm-workspace.yaml"))) {
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error("pnpm-workspace.yaml not found");
    dir = parent;
  }
  return dir;
}

const root = repoRoot();

const mappedColumns = [
  "estimate_decision",
  "estimate_decision_note",
  "estimate_decided_at",
  "software_legal_ack",
  "software_tool",
  "software_version_notes",
  "visit_id",
  "discount_reason",
  "delivery_frozen",
  "risk_flag",
  "message_templates",
  "tag_definitions",
  "status_labels",
];

describe("phase-1 schema", () => {
  it("adds the extra columns, lookup tables, staff roles, and decimal money", () => {
    const schema = fs.readFileSync(path.join(root, "backend", "prisma", "schema.prisma"), "utf8");
    for (const column of mappedColumns) {
      expect(schema, column).toContain(column);
    }
    expect(schema).toMatch(/model\s+StockMovement/);
    expect(schema).toMatch(/model\s+Ticket/);
    expect(schema).toMatch(/Decimal\(12,\s*2\)/);
    expect(schema).not.toMatch(/\bFloat\b/);

    const roles = schema.match(/enum\s+UserRole\s*\{([\s\S]*?)\}/)?.[1] ?? "";
    expect(roles.match(/[A-Z_]+/g)?.sort()).toEqual([
      "FRONT_DESK",
      "MANAGER",
      "OWNER",
      "TECHNICIAN",
    ]);
  });
});

describe("scope", () => {
  it("has no login, signup, or portal page and no frontend diff", () => {
    for (const rel of ["frontend/src/app/login", "frontend/src/app/signup", "frontend/src/app/portal"]) {
      expect(fs.existsSync(path.join(root, rel)), rel).toBe(false);
    }
    const diff = execSync("git diff --name-only origin/development -- frontend", {
      cwd: root,
      encoding: "utf8",
    });
    const untracked = execSync("git ls-files --others --exclude-standard -- frontend", {
      cwd: root,
      encoding: "utf8",
    });
    expect(diff.trim()).toBe("");
    expect(untracked.trim()).toBe("");
  });

  it("ignores /data and points Prisma seed at bcryptjs", () => {
    const gitignore = fs.readFileSync(path.join(root, ".gitignore"), "utf8");
    expect(gitignore.split(/\r?\n/)).toContain("/data");
    const pkg = JSON.parse(
      fs.readFileSync(path.join(root, "backend", "package.json"), "utf8"),
    ) as {
      prisma?: { seed?: string };
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    expect(pkg.prisma?.seed).toBe("tsx prisma/seed.ts");
    expect(pkg.dependencies?.bcryptjs).toBeTruthy();
    expect(pkg.devDependencies?.["@types/bcryptjs"]).toBeTruthy();
    const seed = fs.readFileSync(path.join(root, "backend", "prisma", "seed.ts"), "utf8");
    const catalog = fs.readFileSync(
      path.join(root, "backend", "prisma", "seed", "catalog.ts"),
      "utf8",
    );
    expect(seed).toMatch(/seedCatalog\s*\(/);
    expect(catalog).toMatch(/export\s+async\s+function\s+seedCatalog/);
  });
});

describe("seed", () => {
  it("is repeatable and keeps one owner with locked shop settings", async () => {
    process.env.DATABASE_URL ??=
      "postgresql://serviceticket:serviceticket@127.0.0.1:5432/serviceticket";
    process.env.SEED_OWNER_PASSWORD ??= "seed-owner-password";
    const { seed } = await import("../../prisma/seed");
    const { PrismaClient } = await import("@prisma/client");
    const db = new PrismaClient();
    try {
      await seed();
      await seed();
      const shops = await db.shop.findMany({
        where: { name: "Al-Amin Mobile Service" },
      });
      expect(shops).toHaveLength(1);
      expect(shops[0]).toMatchObject({
        address: "Dhaka, Bangladesh",
        phone: "01710000000",
        timezone: "Asia/Dhaka",
        currency: "BDT",
      });
      const settings = await db.shopSettings.findUniqueOrThrow({
        where: { shopId: shops[0].id },
      });
      expect(settings).toMatchObject({
        allowCreditDelivery: true,
        allowWalkinWithoutPhone: true,
        stockDeductOn: "ON_ADD",
        technicianCanCollectPay: true,
        imeiRequiredMode: "WARN",
        defaultPromiseHours: 24,
        unclaimedAfterDays: 30,
        messageTemplates: {},
      });
      const owners = await db.user.count({
        where: { shopId: shops[0].id, username: "owner", role: "OWNER", fullName: "Shop Owner" },
      });
      expect(owners).toBe(1);
    } finally {
      await db.$disconnect();
    }
  });
});
