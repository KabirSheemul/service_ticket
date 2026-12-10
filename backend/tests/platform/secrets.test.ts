import { afterEach, describe, expect, it } from "vitest";

import { decryptSecret, encryptSecret } from "../../src/lib/secrets";

const previous = process.env.SESSION_SECRET;

afterEach(() => {
  if (previous === undefined) delete process.env.SESSION_SECRET;
  else process.env.SESSION_SECRET = previous;
});

describe("secrets", () => {
  it("round-trips a passcode", () => {
    process.env.SESSION_SECRET = "s".repeat(32);
    const cipher = encryptSecret("2580");
    expect(cipher).not.toBe("2580");
    expect(cipher).not.toContain("2580");
    expect(decryptSecret(cipher)).toBe("2580");
  });

  it("fails closed when the secret is short", () => {
    process.env.SESSION_SECRET = "short";
    expect(() => encryptSecret("2580")).toThrow();
    expect(() => decryptSecret("not-a-cipher")).toThrow();
  });
});
