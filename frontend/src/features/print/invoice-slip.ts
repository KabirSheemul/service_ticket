import { formatBdt } from "./model";

export type InvoiceLine = {
  description: string;
  lineTotal: string;
  unitCost?: string;
};

export type InvoicePayment = {
  entryType: string;
  method: string;
  amount: string;
  voidedAt: string | null;
};

export type InvoiceSlipModel = {
  items: InvoiceLine[];
  payments: InvoicePayment[];
  dueTotal: string;
};

const METHOD_LABELS: Record<string, string> = {
  CASH: "Cash",
  BKASH: "bKash",
  NAGAD: "Nagad",
  ROCKET: "Rocket",
  BANK: "Bank",
  ADJUSTMENT: "Adjustment",
};

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function methodLabel(method: string): string {
  return METHOD_LABELS[method] ?? method;
}

export function invoiceSlipHtml(model: InvoiceSlipModel): string {
  const itemRows = model.items
    .map(
      (item) =>
        `<div class="print-item"><span class="print-item-desc">${escapeHtml(item.description)}</span><span class="print-item-amt">${escapeHtml(formatBdt(item.lineTotal))}</span></div>`,
    )
    .join("\n");

  const paymentRows = model.payments
    .filter((row) => !row.voidedAt)
    .map((row) => {
      const prefix = row.entryType === "REFUND" ? "Refund " : "";
      return `<div class="print-item"><span class="print-item-desc">${escapeHtml(prefix + methodLabel(row.method))}</span><span class="print-item-amt">${escapeHtml(formatBdt(row.amount))}</span></div>`;
    })
    .join("\n");

  const warranty =
    "Warranty as noted on the job. Physical damage and liquid damage are excluded unless written.";

  return `<article class="print-slip print-slip--invoice">
<h1 class="print-heading">Money receipt</h1>
<section class="print-section">
<h2 class="print-subheading">Lines</h2>
${itemRows}
</section>
<section class="print-section">
<h2 class="print-subheading">Payments</h2>
${paymentRows}
</section>
<div class="print-due"><span>Due</span><span>${escapeHtml(formatBdt(model.dueTotal))}</span></div>
<p class="print-warranty">${escapeHtml(warranty)}</p>
</article>`;
}