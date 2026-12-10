import fs from "node:fs";
import path from "node:path";

export type NavItem = {
  href: string;
  label: string;
  permission: string;
};

const DASHBOARD_ITEM: NavItem = {
  href: "/dashboard",
  label: "Dashboard",
  permission: "dashboard.view",
};

function normalizeNavExport(value: unknown): NavItem[] {
  if (!value) return [];
  if (Array.isArray(value)) {
    return value.filter(
      (item): item is NavItem =>
        typeof item === "object" &&
        item !== null &&
        "href" in item &&
        "label" in item &&
        "permission" in item,
    );
  }
  if (
    typeof value === "object" &&
    "href" in value &&
    "label" in value &&
    "permission" in value
  ) {
    return [value as NavItem];
  }
  return [];
}

export async function discoverNav(): Promise<NavItem[]> {
  const items: NavItem[] = [DASHBOARD_ITEM];
  const featuresDir = path.join(process.cwd(), "src", "features");
  if (!fs.existsSync(featuresDir)) {
    return items;
  }

  const featureDirs = fs
    .readdirSync(featuresDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  for (const feature of featureDirs) {
    const navPath = path.join(featuresDir, feature, "nav.ts");
    if (!fs.existsSync(navPath)) continue;
    try {
      const mod = (await import(`../features/${feature}/nav`)) as {
        nav?: unknown;
        default?: unknown;
      };
      const exported = mod.nav ?? mod.default;
      items.push(...normalizeNavExport(exported));
    } catch {
      // Missing or broken feature nav is skipped.
    }
  }

  return items;
}