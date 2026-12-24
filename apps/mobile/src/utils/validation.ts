/**
 * Shared client-side input normalization and validation helpers.
 */

export function normalizePhone(raw: string): string {
  return raw.trim().replace(/[\s\-()+]/g, "");
}

export function isValidPhone(raw: string): boolean {
  return /^\d{10,15}$/.test(normalizePhone(raw));
}

export function isValidPin(raw: string): boolean {
  return /^\d{4,8}$/.test(raw.trim());
}

export function isValidUpi(raw: string): boolean {
  return /^[\w.-]{2,}@[a-zA-Z0-9.-]{2,}$/.test(raw.trim());
}

export function parseIntInRange(raw: string, min: number, max: number): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number.parseInt(trimmed, 10);
  if (parsed < min || parsed > max) return null;
  return parsed;
}
