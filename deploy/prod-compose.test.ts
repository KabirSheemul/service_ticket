import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const devComposeSha256 =
  "cc161f67d46ed19e59242b687174b526a7a2da04a4b6ba0e84584dc4baa4cb38";

function read(relativePath: string): string {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function bashProgram(): string {
  const candidates = ["bash"];
  const git = spawnSync("git", ["--exec-path"], { encoding: "utf8" });
  if (git.status === 0 && git.stdout.trim()) {
    const execPath = git.stdout.trim();
    candidates.push(path.join(execPath, "..", "..", "..", "bin", "bash.exe"));
    candidates.push(path.join(execPath, "..", "..", "bin", "bash.exe"));
    candidates.push(path.join(execPath, "..", "bin", "bash.exe"));
  }
  for (const candidate of candidates) {
    const probe = spawnSync(candidate, ["-c", "echo ok"], { encoding: "utf8" });
    if (probe.status === 0 && probe.stdout.includes("ok")) return candidate;
  }
  throw new Error("bash is required to run scripts/backup.sh");
}

test("prod compose has frontend, backend, and postgres", () => {
  const text = read("deploy/docker-compose.prod.yml");
  assert.match(text, /^  frontend:/m);
  assert.match(text, /^  backend:/m);
  assert.match(text, /^  postgres:/m);
  assert.doesNotMatch(text, /^  app:/m);
  assert.match(text, /http:\/\/backend:4000/);
  assert.match(text, /\/app\/data/);
});

test("dockerfiles are build targets", () => {
  for (const file of ["deploy/backend.Dockerfile", "deploy/frontend.Dockerfile"]) {
    assert.match(read(file), /^FROM /m);
  }
});

test("env example lists the required keys", () => {
  const text = read("deploy/.env.example");
  for (const key of [
    "DATABASE_URL",
    "SESSION_SECRET",
    "SEED_OWNER_PASSWORD",
    "API_URL",
    "PUBLIC_PORT",
  ]) {
    assert.match(text, new RegExp(`^${key}=`, "m"));
  }
});

test("dev docker-compose.yml is unchanged", () => {
  const bytes = fs.readFileSync(path.join(root, "docker-compose.yml"));
  const hash = createHash("sha256").update(bytes).digest("hex");
  assert.equal(hash, devComposeSha256);
});

test("backup scripts refuse an empty DATABASE_URL", () => {
  const env = { ...process.env };
  delete env.DATABASE_URL;

  const ps1 = path.join(root, "scripts/backup.ps1");
  assert.equal(fs.existsSync(ps1), true);
  const ps = spawnSync(
    "powershell",
    ["-NoProfile", "-File", ps1],
    { cwd: root, env, encoding: "utf8" },
  );
  assert.equal(ps.status, 1);

  const sh = path.join(root, "scripts/backup.sh");
  assert.equal(fs.existsSync(sh), true);
  const shell = spawnSync(bashProgram(), [sh], {
    cwd: root,
    env,
    encoding: "utf8",
  });
  assert.equal(shell.status, 1);
});

test("backup scripts use pg_dump custom format", () => {
  for (const file of ["scripts/backup.sh", "scripts/backup.ps1"]) {
    const text = read(file);
    assert.match(text, /pg_dump/);
    assert.match(text, /--format=custom/);
  }
});

test("backups gitkeep exists and is empty", () => {
  const gitkeep = path.join(root, "backups", ".gitkeep");
  assert.equal(fs.existsSync(gitkeep), true);
  assert.equal(fs.statSync(gitkeep).size, 0);
});

test("deploy doc covers bring-up, migrate, proxy, and backup", () => {
  const text = read("Docs/DEPLOY.md");
  assert.match(text, /docker compose -f deploy\/docker-compose\.prod\.yml up -d --build/);
  assert.match(text, /prisma migrate deploy/);
  assert.match(text, /seed/);
  assert.match(text, /Caddy/);
  assert.match(text, /nginx/);
  assert.match(text, /nightly/);
  assert.match(text, /one shop/i);
});
