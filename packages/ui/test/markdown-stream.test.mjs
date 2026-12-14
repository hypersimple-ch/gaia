import assert from "node:assert/strict";
import { test } from "node:test";
import { stabilizeStreamingMarkdown } from "../src/markdown-stream.ts";

test("returns empty, plain, or already-closed Markdown unchanged", () => {
  assert.equal(stabilizeStreamingMarkdown(""), "");
  assert.equal(stabilizeStreamingMarkdown("Bonjour"), "Bonjour");
  assert.equal(stabilizeStreamingMarkdown("**gras** et *italique* et ~~barré~~"), "**gras** et *italique* et ~~barré~~");
});

test("closes unclosed **, *, and ~~ inline markers at the tail", () => {
  assert.equal(stabilizeStreamingMarkdown("Texte avec **gras incomplet"), "Texte avec **gras incomplet**");
  assert.equal(stabilizeStreamingMarkdown("Texte avec *italique"), "Texte avec *italique*");
  assert.equal(stabilizeStreamingMarkdown("Texte avec ~~barré"), "Texte avec ~~barré~~");
  assert.equal(stabilizeStreamingMarkdown("**gras *italique"), "**gras *italique***");
});

test("places closing emphasis markers before trailing whitespace so CommonMark still formats", () => {
  assert.equal(stabilizeStreamingMarkdown("**En "), "**En** ");
  assert.equal(stabilizeStreamingMarkdown("~~barré "), "~~barré~~ ");
  assert.equal(stabilizeStreamingMarkdown("- **point\n"), "- **point**\n");
  assert.equal(stabilizeStreamingMarkdown("## **Titre\n"), "## **Titre**\n");
});

test("closes unclosed inline code spans and ignores emphasis markers inside them", () => {
  assert.equal(stabilizeStreamingMarkdown("Voir `code"), "Voir `code`");
  assert.equal(stabilizeStreamingMarkdown("Voir ``code ` interne"), "Voir ``code ` interne``");
  assert.equal(stabilizeStreamingMarkdown("**`code**"), "**`code**`**");
  assert.equal(stabilizeStreamingMarkdown("**`code`** et **reste"), "**`code`** et **reste**");
  assert.equal(stabilizeStreamingMarkdown("**`code` et **reste"), "**`code` et **reste****");
  assert.equal(stabilizeStreamingMarkdown("Voir `"), "Voir `");
});

test("closes _ and __ only at emphasis boundaries and never inside snake_case_identifier", () => {
  assert.equal(stabilizeStreamingMarkdown("snake_case_identifier"), "snake_case_identifier");
  assert.equal(stabilizeStreamingMarkdown("a_b et c_d_e"), "a_b et c_d_e");
  assert.equal(stabilizeStreamingMarkdown("Texte _italique"), "Texte _italique_");
  assert.equal(stabilizeStreamingMarkdown("Texte _italic_text"), "Texte _italic_text_");
  assert.equal(stabilizeStreamingMarkdown("Texte __gras"), "Texte __gras__");
});

test("respects backslash escapes and ignores list bullets or spaced operators", () => {
  assert.equal(stabilizeStreamingMarkdown("Échappé \\*italique"), "Échappé \\*italique");
  assert.equal(stabilizeStreamingMarkdown("Échappé \\*\\*gras"), "Échappé \\*\\*gras");
  assert.equal(stabilizeStreamingMarkdown("Échappé \\**gras"), "Échappé \\**gras*");
  assert.equal(stabilizeStreamingMarkdown("Échappé \\`code"), "Échappé \\`code");
  assert.equal(stabilizeStreamingMarkdown("**gras \\*étoile"), "**gras \\*étoile**");
  assert.equal(stabilizeStreamingMarkdown("**gras\\"), "**gras\\");
  assert.equal(stabilizeStreamingMarkdown("**gras\\\\"), "**gras\\\\**");
  assert.equal(stabilizeStreamingMarkdown("* élément de liste"), "* élément de liste");
  assert.equal(stabilizeStreamingMarkdown("Calcul : 2 * 3"), "Calcul : 2 * 3");
});

test("leaves open fenced code blocks untouched and ignores markers inside closed fences", () => {
  const openBacktickFence = "```ts\nconst x = '**unclosed';\nconst y = `foo";
  assert.equal(stabilizeStreamingMarkdown(openBacktickFence), openBacktickFence);

  const openTildeFence = "~~~\n*unclosed\n";
  assert.equal(stabilizeStreamingMarkdown(openTildeFence), openTildeFence);

  const nestedFence = "````md\n```\n**inside\n```\nStill inside";
  assert.equal(stabilizeStreamingMarkdown(nestedFence), nestedFence);

  assert.equal(
    stabilizeStreamingMarkdown("```js\nconst a = '**ignored';\n```\n\nSuite **gras"),
    "```js\nconst a = '**ignored';\n```\n\nSuite **gras**",
  );
});

test("resets inline state across blank lines and completed ATX headings", () => {
  assert.equal(stabilizeStreamingMarkdown("**abandonné\n\nParagraphe"), "**abandonné\n\nParagraphe");
  assert.equal(stabilizeStreamingMarkdown("**abandonné\n\n**actif"), "**abandonné\n\n**actif**");
  assert.equal(stabilizeStreamingMarkdown("## **Titre\nParagraphe"), "## **Titre\nParagraphe");
  assert.equal(stabilizeStreamingMarkdown("## **Titre"), "## **Titre**");
});

test("closes trailing partial inline links and ignores delimiters inside URLs", () => {
  assert.equal(stabilizeStreamingMarkdown("Voir [Guide](https://example.test/gui"), "Voir [Guide](https://example.test/gui)");
  assert.equal(stabilizeStreamingMarkdown("Voir [Doc](https://example.test/foo_bar"), "Voir [Doc](https://example.test/foo_bar)");
  assert.equal(stabilizeStreamingMarkdown("Voir [Doc](https://example.test/a_(b)"), "Voir [Doc](https://example.test/a_(b))");
  assert.equal(stabilizeStreamingMarkdown("Voir [Doc](https://example.test/a_(b))"), "Voir [Doc](https://example.test/a_(b))");
  assert.equal(stabilizeStreamingMarkdown("Voir [Doc]("), "Voir [Doc]()");
  assert.equal(stabilizeStreamingMarkdown("**Gras [Doc](https://example.test"), "**Gras [Doc](https://example.test)**");
});
