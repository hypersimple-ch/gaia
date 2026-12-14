const ALLOWED_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);
const CONTROL_CHARACTERS = /[\u0000-\u001F\u007F]/;

/**
 * Validates and normalizes a Markdown link URL, allowing only http:, https:, and mailto:.
 * Returns null for unsafe, relative, malformed, or empty URLs.
 */
export function sanitizeMarkdownUrl(rawUrl: string | null | undefined): string | null {
  if (typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || CONTROL_CHARACTERS.test(trimmed)) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  const protocol = parsed.protocol.toLowerCase();
  if (!ALLOWED_PROTOCOLS.has(protocol)) return null;
  if (protocol === "mailto:") {
    return parsed.pathname.length > 0 || parsed.search.length > 0
      ? `${protocol}${trimmed.slice(protocol.length)}`
      : null;
  }
  if (!/^https?:\/\//i.test(trimmed) || !parsed.hostname) return null;
  return `${protocol}${trimmed.slice(protocol.length)}`;
}
