import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { localStorage } from "../../src/lib/storage";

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

describe("localStorage", () => {
  it("round-trips a file under data/uploads and rejects path escape", async () => {
    const storage = localStorage();
    const key = `platform-test/${Date.now()}-slip.bin`;
    const body = Buffer.from("slip");
    const stored = path.join(root, "data", "uploads", key);

    try {
      await storage.put(key, body);
      expect(fs.existsSync(stored)).toBe(true);
      expect(Buffer.compare(await storage.get(key), body)).toBe(0);
      await expect(storage.put("../outside.txt", body)).rejects.toThrow();
      await storage.delete(key);
      expect(fs.existsSync(stored)).toBe(false);
      await expect(storage.get(key)).rejects.toThrow();
    } finally {
      fs.rmSync(path.dirname(stored), { recursive: true, force: true });
    }
  });
});
