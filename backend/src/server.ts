import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import Fastify, { type FastifyInstance } from "fastify";

import { loadEnvFile, parseEnv } from "./lib/env.js";
import { AppError } from "./lib/errors.js";
import { log } from "./lib/log.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function walkTypeScript(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const files: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkTypeScript(full));
    } else if (/\.(ts|js|mjs|cjs)$/.test(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

async function autoloadRoutes(app: FastifyInstance): Promise<void> {
  const routesDir = path.join(__dirname, "routes");
  for (const file of walkTypeScript(routesDir)) {
    const mod = await import(pathToFileURL(file).href);
    if (typeof mod.default === "function") {
      await app.register(mod.default);
    }
  }
}

async function main(): Promise<void> {
  loadEnvFile(path.resolve(__dirname, "../../.env"));
  const env = parseEnv();
  const app = Fastify({ logger: false });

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
    log("error", "request_failed", {
      message: error instanceof Error ? error.message : String(error),
    });
    return reply.status(500).send({
      error: {
        code: "BAD_STATE",
        message: "Internal server error",
      },
    });
  });

  await autoloadRoutes(app);

  await app.listen({ host: "0.0.0.0", port: env.PORT });
  log("info", "server_listening", { port: env.PORT });
}

main().catch((error) => {
  log("error", "server_boot_failed", {
    message: error instanceof Error ? error.message : String(error),
  });
  process.exit(1);
});