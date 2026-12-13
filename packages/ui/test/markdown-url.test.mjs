import assert from "node:assert/strict";
import { test } from "node:test";
import { sanitizeMarkdownUrl } from "../src/markdown-url.ts";

test("allows http, https, and mailto URLs case-insensitively after trimming", () => {
  assert.equal(sanitizeMarkdownUrl("https://example.com/docs?q=1#top"), "https://example.com/docs?q=1#top");
  assert.equal(sanitizeMarkdownUrl("  HTTPS://Example.COM/Path  "), "https://Example.COM/Path");
  assert.equal(sanitizeMarkdownUrl("http://localhost:3000/status"), "http://localhost:3000/status");
  assert.equal(sanitizeMarkdownUrl("mailto:support@gaia.test"), "mailto:support@gaia.test");
  assert.equal(sanitizeMarkdownUrl("  MailTo:Support@Gaia.Test?subject=Help "), "mailto:Support@Gaia.Test?subject=Help");
});

test("rejects dangerous, relative, malformed, and empty URLs", () => {
  assert.equal(sanitizeMarkdownUrl("javascript:alert(1)"), null);
  assert.equal(sanitizeMarkdownUrl("  JaVaScRiPt:alert(1)"), null);
  assert.equal(sanitizeMarkdownUrl("java\tscript:alert(1)"), null);
  assert.equal(sanitizeMarkdownUrl("data:text/html,<script>alert(1)</script>"), null);
  assert.equal(sanitizeMarkdownUrl("vbscript:msgbox(1)"), null);
  assert.equal(sanitizeMarkdownUrl("tel:+41220000000"), null);
  assert.equal(sanitizeMarkdownUrl("/relative/path"), null);
  assert.equal(sanitizeMarkdownUrl("#anchor"), null);
  assert.equal(sanitizeMarkdownUrl("http:example.com"), null);
  assert.equal(sanitizeMarkdownUrl("https://"), null);
  assert.equal(sanitizeMarkdownUrl("mailto:"), null);
  assert.equal(sanitizeMarkdownUrl(""), null);
  assert.equal(sanitizeMarkdownUrl("   "), null);
  assert.equal(sanitizeMarkdownUrl(undefined), null);
  assert.equal(sanitizeMarkdownUrl(null), null);
});
