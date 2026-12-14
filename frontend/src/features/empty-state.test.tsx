import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

const appDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../app/(app)",
);

const emptyPages = [
  {
    file: "customers/page.tsx",
    copy: "No customers match this search.",
  },
  {
    file: "inventory/page.tsx",
    copy: "No products match this search.",
  },
  {
    file: "audit/page.tsx",
    copy: "No audit events for this filter.",
  },
  {
    file: "accounts/dues/page.tsx",
    copy: "Nobody owes money.",
  },
];

function emptyBranch(relativeFile: string): string {
  const source = readFileSync(path.join(appDir, relativeFile), "utf8");
  const marker = "empty ? (";
  const start = source.indexOf(marker);
  expect(start, `${relativeFile} empty branch`).toBeGreaterThanOrEqual(0);
  const after = source.slice(start + marker.length);
  const end = after.indexOf(") : (");
  expect(end, `${relativeFile} empty branch end`).toBeGreaterThanOrEqual(0);
  return after.slice(0, end);
}

describe("empty lists", () => {
  it("uses EmptyState on customers, inventory, audit, and dues when the list is empty", () => {
    for (const page of emptyPages) {
      const branch = emptyBranch(page.file);
      expect(branch, page.file).toContain("<EmptyState");
      expect(branch, page.file).toContain(page.copy);
    }
  });

  it("shows a clear message when a list has no rows", async () => {
    const { EmptyState } = await import("./empty-state");
    const html = renderToStaticMarkup(
      createElement(EmptyState, {
        title: "No customers",
        description: "No customers match this search.",
      }),
    );

    expect(html).toContain("No customers");
    expect(html).toContain("No customers match this search.");
    expect(html).toContain('data-slot="empty-state"');
  });
});
