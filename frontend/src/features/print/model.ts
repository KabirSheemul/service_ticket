export type PrintPaymentRow = {
  entryType: string;
  method: string;
  amount: string;
  voidedAt: string | null;
};

export function canReadTicket(permissions: string[]): boolean {
  return permissions.includes("ticket.read");
}

export function loginPath(from: string): string {
  return `/login?from=${encodeURIComponent(from)}`;
}

function decimalPlaces(value: string): number {
  const trimmed = value.trim().replace(/^-/, "");
  const dot = trimmed.indexOf(".");
  return dot === -1 ? 0 : trimmed.length - dot - 1;
}

function toScaledInteger(value: string, scale: number): bigint {
  const negative = value.trim().startsWith("-");
  const unsigned = negative ? value.trim().slice(1) : value.trim();
  const [whole = "0", frac = ""] = unsigned.split(".");
  const paddedFrac = (frac + "0".repeat(scale)).slice(0, scale);
  const digits = `${whole.replace(/^0+(?=\d)/, "") || "0"}${paddedFrac}`.replace(
    /\D/g,
    "",
  );
  const parsed = BigInt(digits || "0");
  return negative ? -parsed : parsed;
}

function fromScaledInteger(value: bigint, scale: number): string {
  const negative = value < BigInt(0);
  const abs = negative ? -value : value;
  const raw = abs.toString().padStart(scale + 1, "0");
  const whole = raw.slice(0, -scale) || "0";
  const frac = scale > 0 ? raw.slice(-scale) : "";
  const joined = scale > 0 ? `${whole}.${frac}` : whole;
  return negative ? `-${joined}` : joined;
}

function addDecimalStrings(a: string, b: string): string {
  const scale = Math.max(decimalPlaces(a), decimalPlaces(b));
  const sum = toScaledInteger(a, scale) + toScaledInteger(b, scale);
  return fromScaledInteger(sum, scale);
}

export function roundMoneyHalfUp(value: string): string {
  const scale = decimalPlaces(value);
  if (scale <= 2) {
    const [whole = "0", frac = ""] = value.trim().replace(/^-/, "").split(".");
    const negative = value.trim().startsWith("-");
    const padded = `${frac}${"0".repeat(2)}`.slice(0, 2);
    const result = `${whole || "0"}.${padded}`;
    return negative && result !== "0.00" ? `-${result}` : result;
  }
  const scaled = toScaledInteger(value, scale);
  const factor = BigInt(10) ** BigInt(scale - 2);
  const half = factor / BigInt(2);
  const negative = scaled < BigInt(0);
  const abs = negative ? -scaled : scaled;
  const rounded = (abs + half) / factor;
  const asString = fromScaledInteger(rounded, 2);
  return negative && asString !== "0.00" ? `-${asString}` : asString;
}

export function formatBdt(value: string): string {
  return `BDT ${roundMoneyHalfUp(value)}`;
}

export function advanceTotal(payments: PrintPaymentRow[]): string {
  let sum = "0";
  for (const row of payments) {
    if (row.entryType !== "PAYMENT") continue;
    if (row.voidedAt) continue;
    sum = addDecimalStrings(sum, row.amount);
  }
  return roundMoneyHalfUp(sum);
}

export function formatPromisedAt(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  const datePart = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dhaka",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
  const timePart = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dhaka",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
  return `${datePart}, ${timePart}`;
}