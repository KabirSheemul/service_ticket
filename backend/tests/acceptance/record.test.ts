import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "../../..");
const bannedRoute = /signup|sign-up|register|portal|customer-login/i;

function walk(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const found: string[] = [];
  for (const entry of fs.readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (fs.statSync(full).isDirectory()) {
      found.push(...walk(full));
    } else {
      found.push(full);
    }
  }
  return found;
}

describe("ST-030 acceptance record", () => {
  it("marks all ten items pass with a date and an account", () => {
    const file = path.join(root, "Docs", "tickets", "ACCEPTANCE.md");
    const text = fs.readFileSync(file, "utf8");
    expect(text).toMatch(/\d{4}-\d{2}-\d{2}/);
    for (let item = 1; item <= 10; item += 1) {
      expect(text).toMatch(
        new RegExp(`^\\|\\s*${item}\\s*\\|\\s*pass\\s*\\|\\s*\\S+`, "im"),
      );
    }
  });

  it("has no customer signup, registration, portal, or customer-login route", () => {
    const routes = walk(path.join(root, "backend", "src", "routes")).filter((file) =>
      bannedRoute.test(file),
    );
    expect(routes).toEqual([]);
  });
});
