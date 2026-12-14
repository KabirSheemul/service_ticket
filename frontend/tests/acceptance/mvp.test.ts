import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { claimSlipHtml, type ClaimSlipModel } from "../../src/features/print/claim-slip";
import { buildSalePlan } from "../../src/features/tickets/quick-sale";

const root = path.resolve(__dirname, "../..");
const bannedPage = /signup|sign-up|register|portal|customer-login/i;

const claim: ClaimSlipModel = {
  shopName: "Al-Amin Mobile Service",
  shopPhone: "01710000000",
  ticketNo: "D20261215-0001",
  claimCode: "G-001",
  customerName: "Rahim",
  customerPhone: "01811111111",
  brandName: "Samsung",
  modelName: "Galaxy A15",
  imei: "490154203237518",
  title: "No power",
  promisedLabel: "16 Dec 2026, 00:30",
  advance: "500.00",
  footerBn: "ধন্যবাদ",
  footerEn: "Collect with this slip.",
};

function walk(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      found.push(...walk(full));
    } else {
      found.push(full);
    }
  }
  return found;
}

describe("ST-030 claim slip and quick sale", () => {
  it("shows claim code, IMEI, advance, shop phone, and a Bangla claim label", () => {
    const html = claimSlipHtml(claim);
    expect(html).toContain("G-001");
    expect(html).toContain("490154203237518");
    expect(html).toContain("01710000000");
    expect(html).toContain("BDT 500.00");
    expect(html).toContain("দাবি কোড");
  });

  it("builds a product sale without an IMEI", () => {
    const plan = buildSalePlan({
      customerId: "00000000-0000-4000-8000-0000000000aa",
      ticketType: "SALE_PRODUCT",
      lines: [{ productId: "00000000-0000-4000-8000-000000000001", qty: "1.00" }],
      paymentAmount: "150.00",
    });
    expect(plan[0]?.body.ticketType).toBe("SALE_PRODUCT");
    expect(JSON.stringify(plan)).not.toMatch(/imei/i);
  });

  it("offers staff login and no customer registration or customer login page", () => {
    const pages = walk(path.join(root, "src", "app")).filter((file) =>
      bannedPage.test(file),
    );
    expect(pages).toEqual([]);
    expect(
      statSync(path.join(root, "src", "app", "login", "page.tsx")).isFile(),
    ).toBe(true);
  });
});
