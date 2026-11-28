export function normalizeProviderEmail(value: string) {
  return value.trim().toLowerCase();
}

export function isProviderEmail(normalized: string) {
  return normalized.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized);
}
