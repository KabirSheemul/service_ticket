import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { fail } from "./errors";

export interface Storage {
  put(key: string, body: Buffer): Promise<void>;
  get(key: string): Promise<Buffer>;
  delete(key: string): Promise<void>;
}

function repoRoot(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  while (!existsSync(path.join(dir, "pnpm-workspace.yaml"))) {
    const parent = path.dirname(dir);
    if (parent === dir) {
      fail("BAD_STATE", "Could not find the repository root", 500);
    }
    dir = parent;
  }
  return dir;
}

function resolveKey(key: string): string {
  const base = path.resolve(repoRoot(), "data", "uploads");
  const target = path.resolve(base, key);
  const relative = path.relative(base, target);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    fail("VALIDATION", "Storage key escapes the uploads directory", 400);
  }
  return target;
}

export function localStorage(): Storage {
  return {
    async put(key, body) {
      const file = resolveKey(key);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, body);
    },
    async get(key) {
      const file = resolveKey(key);
      try {
        return await fs.readFile(file);
      } catch {
        fail("NOT_FOUND", "Stored file was not found", 404);
      }
    },
    async delete(key) {
      const file = resolveKey(key);
      await fs.rm(file, { force: true });
    },
  };
}
