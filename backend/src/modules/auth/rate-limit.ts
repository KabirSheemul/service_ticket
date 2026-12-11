/** In-memory login failure counter; single-process only (Phase 1). */

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 10;

type Entry = { failures: number; windowStart: number };

const failuresByUsername = new Map<string, Entry>();

export function clearLoginFailures(username: string): void {
  failuresByUsername.delete(username);
}

export function isLoginRateLimited(username: string): boolean {
  const now = Date.now();
  const entry = failuresByUsername.get(username);
  if (!entry) return false;
  if (now - entry.windowStart > WINDOW_MS) {
    failuresByUsername.delete(username);
    return false;
  }
  return entry.failures >= MAX_FAILURES;
}

export function recordLoginFailure(username: string): void {
  const now = Date.now();
  const entry = failuresByUsername.get(username);
  if (!entry || now - entry.windowStart > WINDOW_MS) {
    failuresByUsername.set(username, { failures: 1, windowStart: now });
    return;
  }
  entry.failures += 1;
}