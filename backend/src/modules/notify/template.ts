export const TEMPLATE_KEYS = ["received", "estimate", "ready", "overdue"] as const;
export type TemplateKey = (typeof TEMPLATE_KEYS)[number];

const PLACEHOLDER_KEYS = [
  "customer",
  "ticket",
  "claim",
  "device",
  "due",
  "promise",
  "shop",
  "phone",
] as const;

export type TemplateVars = Partial<Record<(typeof PLACEHOLDER_KEYS)[number], string>>;

export const DEFAULT_TEMPLATES: Record<TemplateKey, string> = {
  received:
    "Hello {customer}, we received your device ({device}) at {shop}. Ticket {ticket}. We will update you soon. — {shop} ({phone})",
  estimate:
    "Hello {customer}, your repair estimate for ticket {ticket} ({device}) is BDT {due}. Claim code {claim}. Please reply to approve. — {shop}",
  ready:
    "Hello {customer}, your device is ready for pickup. Ticket {ticket}. Claim code: {claim}. Amount due: BDT {due}. — {shop} ({phone})",
  overdue:
    "Hello {customer}, ticket {ticket} for {device} is overdue (promised {promise}). Please collect or contact us. Due: BDT {due}. — {shop} ({phone})",
};

export function renderTemplate(template: string, vars: TemplateVars): string {
  let result = template;
  for (const key of PLACEHOLDER_KEYS) {
    if (Object.prototype.hasOwnProperty.call(vars, key)) {
      const value = vars[key];
      if (value !== undefined) {
        result = result.replaceAll(`{${key}}`, value);
      }
    }
  }
  return result;
}