// postinstall: prisma generate (with DATABASE_URL fallback when unset)
import { spawnSync } from "node:child_process";

const env = { ...process.env };
if (!env.DATABASE_URL) {
  env.DATABASE_URL =
    "postgresql://serviceticket:serviceticket@127.0.0.1:5432/serviceticket";
}

const result = spawnSync("pnpm", ["exec", "prisma", "generate"], {
  env,
  stdio: "inherit",
  shell: true,
});

process.exit(result.status ?? 1);