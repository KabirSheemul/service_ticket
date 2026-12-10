import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const frontend = path.resolve(process.cwd(), "../frontend/src");

function source(relativePath: string): string {
  return fs.readFileSync(path.join(frontend, relativePath), "utf8");
}

describe("auth shell contract", () => {
  it("enforces dashboard.view on the server page", () => {
    const page = source("app/(app)/dashboard/page.tsx");
    expect(page).not.toMatch(/["']use client["']/);
    expect(page).toMatch(/\/api\/auth\/session/);
    expect(page).toMatch(/dashboard\.view/);

    const shell = source("app/(app)/shell.tsx");
    expect(shell).not.toMatch(/dashboard\.view/);
  });

  it("skips next assets and favicon in the middleware matcher", () => {
    const middleware = source("middleware.ts");
    expect(middleware).toMatch(/matcher/);
    expect(middleware).toMatch(/_next/);
    expect(middleware).toMatch(/favicon\.ico/);
    expect(middleware).not.toMatch(/dashboard\.view/);
    expect(middleware).not.toMatch(/accounts\.view/);
  });

  it("does not redirect /login to /dashboard when a cookie exists", () => {
    const middleware = source("middleware.ts");
    const loginBranch =
      /if\s*\(\s*pathname\s*===\s*["']\/login["']\s*\)\s*\{([\s\S]*?)\n\s*\}/.exec(
        middleware,
      );
    expect(loginBranch).toBeTruthy();
    expect(loginBranch![1]).not.toMatch(/\/dashboard/);
    expect(loginBranch![1]).toMatch(/NextResponse\.next/);
  });
});
