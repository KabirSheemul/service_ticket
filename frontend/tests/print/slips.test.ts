import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { claimSlipHtml, type ClaimSlipModel } from "../../src/features/print/claim-slip";
import { invoiceSlipHtml, type InvoiceSlipModel } from "../../src/features/print/invoice-slip";
import {
  advanceTotal,
  canReadTicket,
  formatPromisedAt,
  loginPath,
} from "../../src/features/print/model";
import { printPaths } from "../../src/features/tickets/print-menu";

const INTERNAL = "INTERNAL-NOTE-9f3c";

const claim: ClaimSlipModel = {
  shopName: "Sheemul Mobile",
  shopPhone: "01711000000",
  ticketNo: "D20260115-0042",
  claimCode: "G-042",
  customerName: "Rahim",
  customerPhone: "01811111111",
  brandName: "Samsung",
  modelName: "A54",
  imei: "490154203237518",
  title: "No power",
  promisedLabel: "16 Jan 2026, 00:30",
  advance: "500.00",
  footerBn: "ধন্যবাদ",
  footerEn: "Collect with this slip.",
};

function readTree(dir: string): string {
  const entries = readdirSync(dir);
  const chunks: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      chunks.push(readTree(full));
    } else {
      chunks.push(readFileSync(full, "utf8"));
    }
  }
  return chunks.join("\n");
}

describe("claim and invoice print", () => {
  it("puts ticket number, claim code, IMEI, and shop phone on the claim slip", () => {
    const html = claimSlipHtml({
      ...claim,
      internalComment: INTERNAL,
    } as ClaimSlipModel);
    expect(html).toContain("D20260115-0042");
    expect(html).toContain("G-042");
    expect(html).toContain("490154203237518");
    expect(html).toContain("01711000000");
    expect(html).toContain("দাবি কোড");
    expect(html).toContain("ধন্যবাদ");
    expect(html).toContain("Collect with this slip.");
    expect(html).toContain("BDT 500.00");
    expect(html).not.toContain(INTERNAL);
  });

  it("keeps the Bangla claim label when the footer is empty", () => {
    const html = claimSlipHtml({ ...claim, footerBn: "", footerEn: null });
    expect(html).toContain("দাবি কোড");
    expect(html).toContain("G-042");
  });

  it("renders the claim slip when the customer phone is missing", () => {
    const html = claimSlipHtml({ ...claim, customerPhone: "" });
    expect(html).toContain("D20260115-0042");
    expect(html).toContain('<span class="print-label">Phone</span><span class="print-value"></span>');
  });

  it("lists the line description, a live payment, the due, and the warranty note", () => {
    const html = invoiceSlipHtml({
      items: [
        {
          description: "Screen replacement",
          lineTotal: "1500.00",
          unitCost: "777.77",
        },
      ],
      payments: [
        { entryType: "PAYMENT", method: "CASH", amount: "500.00", voidedAt: null },
        {
          entryType: "PAYMENT",
          method: "BKASH",
          amount: "88.88",
          voidedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
      dueTotal: "1000.00",
      internalComment: INTERNAL,
    } as InvoiceSlipModel);
    expect(html).toContain("Screen replacement");
    expect(html).toContain("BDT 1000.00");
    expect(html).toContain("Cash");
    expect(html).toContain("500.00");
    expect(html).toContain(
      "Warranty as noted on the job. Physical damage and liquid damage are excluded unless written.",
    );
    expect(html).not.toContain("88.88");
    expect(html).not.toContain("777.77");
    expect(html).not.toContain(INTERNAL);
  });

  it("sums non-void payment amounts as decimal strings", () => {
    const total = advanceTotal([
      { entryType: "PAYMENT", method: "CASH", amount: "500.00", voidedAt: null },
      { entryType: "PAYMENT", method: "CASH", amount: "250.50", voidedAt: null },
      {
        entryType: "PAYMENT",
        method: "CASH",
        amount: "100.00",
        voidedAt: "2026-01-01T00:00:00.000Z",
      },
      { entryType: "REFUND", method: "CASH", amount: "20.00", voidedAt: null },
    ]);
    expect(typeof total).toBe("string");
    expect(total).toBe("750.50");
    expect(
      advanceTotal([
        { entryType: "PAYMENT", method: "CASH", amount: "0.10", voidedAt: null },
        { entryType: "PAYMENT", method: "CASH", amount: "0.20", voidedAt: null },
      ]),
    ).toBe("0.30");
    expect(
      advanceTotal([
        { entryType: "PAYMENT", method: "CASH", amount: "1.005", voidedAt: null },
      ]),
    ).toBe("1.01");
  });

  it("formats the promised time in Asia/Dhaka", () => {
    expect(formatPromisedAt("2026-01-15T18:30:00.000Z")).toBe("16 Jan 2026, 00:30");
    expect(formatPromisedAt(null)).toBe("—");
  });

  it("links the menu to the print routes and leaves printing to those pages", () => {
    expect(printPaths("abc")).toEqual({
      claim: "/print/tickets/abc/claim",
      invoice: "/print/tickets/abc/invoice",
    });
    const menu = readFileSync(
      path.resolve(process.cwd(), "src/features/tickets/print-menu.tsx"),
      "utf8",
    );
    expect(menu).toContain("printPaths");
    expect(menu).not.toContain("window.print");
    const claimPage = readFileSync(
      path.resolve(process.cwd(), "src/app/print/tickets/[id]/claim/page.tsx"),
      "utf8",
    );
    const invoicePage = readFileSync(
      path.resolve(process.cwd(), "src/app/print/tickets/[id]/invoice/page.tsx"),
      "utf8",
    );
    expect(claimPage).toContain("window.print");
    expect(invoicePage).toContain("window.print");
  });

  it("requires ticket.read and sends an anonymous visitor to login", () => {
    expect(canReadTicket(["ticket.read"])).toBe(true);
    expect(canReadTicket(["customer.read"])).toBe(false);
    expect(loginPath("/print/tickets/abc/claim")).toBe(
      "/login?from=%2Fprint%2Ftickets%2Fabc%2Fclaim",
    );
    const middleware = readFileSync(
      path.resolve(process.cwd(), "src/middleware.ts"),
      "utf8",
    );
    expect(middleware).toContain("st_session");
    expect(middleware).toContain('"/login"');
    expect(middleware).toContain("from");
    expect(middleware).not.toContain('"/print"');
  });

  it("does not load comments and targets 80mm paper outside the app shell", () => {
    const sources = [
      readTree(path.resolve(process.cwd(), "src/features/print")),
      readTree(path.resolve(process.cwd(), "src/app/print")),
    ].join("\n");
    expect(sources).not.toContain("/comments");
    const css = readFileSync(path.resolve(process.cwd(), "src/app/print/print.css"), "utf8");
    expect(css).toContain("80mm");
    expect(css).toContain("@media print");
    const layout = readFileSync(
      path.resolve(process.cwd(), "src/app/print/layout.tsx"),
      "utf8",
    );
    expect(layout).toContain("print.css");
    expect(layout).not.toContain("Shell");
  });
});
