export function normalizeWaPhone(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const digits = raw.replace(/\s/g, "");
  if (digits === "") return null;
  if (/^0\d{10}$/.test(digits)) {
    return `880${digits.slice(1)}`;
  }
  if (digits.startsWith("880")) {
    return digits;
  }
  return null;
}

export function buildWaUrl(phone: string | null | undefined, text: string): string | null {
  const normalized = normalizeWaPhone(phone);
  if (!normalized) return null;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(text)}`;
}