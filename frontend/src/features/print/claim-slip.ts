import { formatBdt } from "./model";

export type ClaimSlipModel = {
  shopName: string;
  shopPhone: string;
  ticketNo: string;
  claimCode: string;
  customerName: string;
  customerPhone: string;
  brandName: string;
  modelName: string;
  imei: string;
  title: string;
  promisedLabel: string;
  advance: string;
  footerBn: string;
  footerEn: string | null;
};

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function line(label: string, value: string): string {
  return `<div class="print-row"><span class="print-label">${escapeHtml(label)}</span><span class="print-value">${escapeHtml(value)}</span></div>`;
}

export function claimSlipHtml(model: ClaimSlipModel): string {
  const device = [model.brandName, model.modelName].filter(Boolean).join(" ");
  const rows = [
    `<h1 class="print-shop">${escapeHtml(model.shopName)}</h1>`,
    model.shopPhone
      ? `<p class="print-muted">${escapeHtml(model.shopPhone)}</p>`
      : "",
    `<hr class="print-rule" />`,
    line("Ticket", model.ticketNo),
    `<div class="print-row"><span class="print-label">দাবি কোড</span><span class="print-value">${escapeHtml(model.claimCode)}</span></div>`,
    line("Customer", model.customerName),
    line("Phone", model.customerPhone),
    device ? line("Device", device) : "",
    model.imei ? line("IMEI", model.imei) : "",
    line("Problem", model.title),
    line("Promised", model.promisedLabel),
    line("Advance", formatBdt(model.advance)),
    model.footerBn
      ? `<p class="print-footer-bn">${escapeHtml(model.footerBn)}</p>`
      : "",
    model.footerEn
      ? `<p class="print-footer-en">${escapeHtml(model.footerEn)}</p>`
      : "",
  ]
    .filter(Boolean)
    .join("\n");

  return `<article class="print-slip print-slip--claim">${rows}</article>`;
}