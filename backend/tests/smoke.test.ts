import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(process.cwd(), "..");

const validEnv = {
  DATABASE_URL:
    "postgresql://serviceticket:serviceticket@127.0.0.1:5432/serviceticket",
  SESSION_SECRET: "x".repeat(32),
  PORT: "4000",
};

const uiComponents = [
  "button",
  "input",
  "label",
  "textarea",
  "select",
  "checkbox",
  "form",
  "card",
  "badge",
  "table",
  "dialog",
  "dropdown-menu",
  "sheet",
  "tabs",
  "sonner",
  "separator",
  "scroll-area",
  "popover",
  "command",
  "avatar",
  "skeleton",
];

function walk(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (["node_modules", ".next", "dist", ".git", "coverage"].includes(entry.name)) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (/\.(ts|tsx|js|mjs|cjs)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function quotedPackageImports(dir: string, pkg: string): string[] {
  const re = new RegExp(`["'][^"']*${pkg}[^"']*["']`);
  return walk(dir).filter((file) => {
    if (file.includes(`${path.sep}tests${path.sep}`)) return false;
    const text = fs.readFileSync(file, "utf8");
    return re.test(text) && /import|require|from/.test(text);
  });
}

describe("parseEnv", () => {
  it("returns DATABASE_URL, SESSION_SECRET, and PORT 4000", async () => {
    const { parseEnv } = await import("../src/lib/env");
    const env = parseEnv(validEnv);
    expect(env.DATABASE_URL).toBe(validEnv.DATABASE_URL);
    expect(env.SESSION_SECRET).toBe(validEnv.SESSION_SECRET);
    expect(env.PORT).toBe(4000);
  });

  it("throws when SESSION_SECRET is shorter than 32 characters", async () => {
    const { parseEnv } = await import("../src/lib/env");
    expect(() => parseEnv({ ...validEnv, SESSION_SECRET: "short" })).toThrow();
  });

  it("throws when DATABASE_URL is missing", async () => {
    const { parseEnv } = await import("../src/lib/env");
    expect(() =>
      parseEnv({
        SESSION_SECRET: validEnv.SESSION_SECRET,
        PORT: validEnv.PORT,
      }),
    ).toThrow();
  });
});

describe("scaffold", () => {
  it("keeps the Prisma generator and PostgreSQL datasource", () => {
    const schemaPath = path.join(root, "backend", "prisma", "schema.prisma");
    expect(fs.existsSync(schemaPath), schemaPath).toBe(true);
    const schema = fs.readFileSync(schemaPath, "utf8");
    expect(schema).toMatch(/generator\s+client/);
    expect(schema).toMatch(/datasource\s+db/);
    expect(schema).toMatch(/provider\s*=\s*"postgresql"/);
    expect(schema).toMatch(/^\s*model\s+/m);
  });

  it("renders ServiceTicket and has no frontend app/api route", () => {
    const page = fs.readFileSync(
      path.join(root, "frontend", "src", "app", "page.tsx"),
      "utf8",
    );
    const layout = fs.readFileSync(
      path.join(root, "frontend", "src", "app", "layout.tsx"),
      "utf8",
    );
    expect(page).toMatch(/ServiceTicket/);
    expect(layout).toMatch(/ServiceTicket/);
    expect(fs.existsSync(path.join(root, "frontend", "src", "app", "api"))).toBe(
      false,
    );
  });

  it("rewrites /api/:path* through API_URL", () => {
    const config = fs.readFileSync(
      path.join(root, "frontend", "next.config.ts"),
      "utf8",
    );
    expect(config).toMatch(/rewrites/);
    expect(config).toContain("/api/:path*");
    expect(config).toContain("API_URL");
  });

  it("includes the shadcn/ui component set", () => {
    for (const name of uiComponents) {
      const file = path.join(root, "frontend", "src", "components", "ui", `${name}.tsx`);
      expect(fs.existsSync(file), file).toBe(true);
    }
  });

  it("does not import across frontend and backend", () => {
    expect(quotedPackageImports(path.join(root, "frontend"), "backend")).toEqual([]);
    expect(quotedPackageImports(path.join(root, "backend"), "frontend")).toEqual([]);
  });

  it("has no customer signup or portal route", () => {
    const customerAuth = /signup|sign-up|portal/i;
    const routes = walk(path.join(root, "backend", "src", "routes")).filter((file) =>
      customerAuth.test(file),
    );
    const pages = walk(path.join(root, "frontend", "src", "app")).filter((file) =>
      customerAuth.test(file),
    );
    expect(routes).toEqual([]);
    expect(pages).toEqual([]);
    expect(
      fs.existsSync(path.join(root, "frontend", "src", "app", "login", "page.tsx")),
    ).toBe(true);
  });

  it("lists frontend and backend as the only workspace packages", () => {
    const workspace = fs.readFileSync(path.join(root, "pnpm-workspace.yaml"), "utf8");
    const packages = [...workspace.matchAll(/^\s*-\s*['"]?([^'"\s#]+)['"]?\s*$/gm)].map(
      (match) => match[1],
    );
    expect([...packages].sort()).toEqual(["backend", "frontend"]);
    expect(fs.existsSync(path.join(root, "frontend", "package.json"))).toBe(true);
    expect(fs.existsSync(path.join(root, "backend", "package.json"))).toBe(true);
  });

  it("generates the Prisma client on install", async () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(root, "backend", "package.json"), "utf8"),
    ) as { scripts: { postinstall: string; typecheck: string; test: string } };
    expect(pkg.scripts.postinstall).toMatch(/prisma-generate/);
    expect(pkg.scripts.typecheck).toBe("tsc --noEmit");
    expect(pkg.scripts.test).toBe("vitest run");
    const script = fs.readFileSync(
      path.join(root, "backend", "scripts", "prisma-generate.mjs"),
      "utf8",
    );
    expect(script).toMatch(/prisma generate/);
    expect(script).toMatch(/DATABASE_URL/);
    const { PrismaClient } = await import("@prisma/client");
    expect(typeof PrismaClient).toBe("function");
  });
});

function stopTree(child: ChildProcess | undefined) {
  if (!child?.pid) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore" });
    return;
  }
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {
    child.kill("SIGTERM");
  }
}

async function waitForHttp(url: string, timeoutMs: number, logs: string[]) {
  const start = Date.now();
  let last = "no response";
  while (Date.now() - start < timeoutMs) {
    try {
      await fetch(url, { redirect: "manual" });
      return;
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  throw new Error(`timed out waiting for ${url}: ${last}\n${logs.join("").slice(-1500)}`);
}

describe("api proxy", () => {
  it("returns Fastify JSON 404 for GET /api through Next", async () => {
    expect(fs.existsSync(path.join(root, "backend", "src", "server.ts"))).toBe(true);
    expect(fs.existsSync(path.join(root, "frontend", "next.config.ts"))).toBe(true);
    const logs: string[] = [];
    const child = spawn("pnpm", ["dev"], {
      cwd: root,
      env: {
        ...process.env,
        ...validEnv,
        API_URL: "http://127.0.0.1:4000",
      },
      shell: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const collect = (chunk: Buffer) => {
      logs.push(chunk.toString());
      if (logs.length > 40) logs.shift();
    };
    child.stdout?.on("data", collect);
    child.stderr?.on("data", collect);
    try {
      await waitForHttp("http://127.0.0.1:4000/api", 60_000, logs);
      await waitForHttp("http://127.0.0.1:3000/", 120_000, logs);
      const direct = await fetch("http://127.0.0.1:4000/api");
      const proxied = await fetch("http://127.0.0.1:3000/api");
      expect(direct.status).toBe(404);
      expect(proxied.status).toBe(404);
      expect(direct.headers.get("content-type") ?? "").toMatch(/json/);
      expect(proxied.headers.get("content-type") ?? "").toMatch(/json/);
      const directBody = (await direct.json()) as { statusCode?: number };
      const proxiedBody = (await proxied.json()) as { statusCode?: number };
      expect(directBody.statusCode).toBe(404);
      expect(proxiedBody).toEqual(directBody);
    } finally {
      stopTree(child);
    }
  }, 180_000);
});
