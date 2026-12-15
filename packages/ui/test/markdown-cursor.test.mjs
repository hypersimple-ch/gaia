import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { rehypeAttachCursor } from "../src/markdown-cursor.ts";

function renderWithCursor(markdown) {
  return renderToStaticMarkup(
    createElement(
      Markdown,
      {
        remarkPlugins: [remarkGfm],
        rehypePlugins: [rehypeAttachCursor],
        components: {
          span(props) {
            if ("data-gaia-cursor" in props) {
              return createElement("span", { className: "chat-writing-cursor", "aria-hidden": "true" });
            }
            const { node: _node, ...rest } = props;
            return createElement("span", rest);
          },
        },
      },
      markdown,
    ),
  );
}

const CURSOR = '<span class="chat-writing-cursor" aria-hidden="true"></span>';

test("attaches cursor inline at the end of trailing paragraph or heading", () => {
  assert.equal(
    renderWithCursor("Premier\n\nDernier paragraphe"),
    `<p>Premier</p>\n<p>Dernier paragraphe${CURSOR}</p>`,
  );
  assert.equal(
    renderWithCursor("Texte\n\n## Titre final"),
    `<p>Texte</p>\n<h2>Titre final${CURSOR}</h2>`,
  );
});

test("attaches cursor recursively into the last list item or nested list item", () => {
  assert.equal(
    renderWithCursor("- Un\n- Deux\n  - Sous-élément"),
    `<ul>\n<li>Un</li>\n<li>Deux\n<ul>\n<li>Sous-élément${CURSOR}</li>\n</ul>\n</li>\n</ul>`,
  );
  const looseTree = renderWithCursor("1. Un\n\n2. Deux");
  assert.equal(
    looseTree,
    `<ol>\n<li>\n<p>Un</p>\n</li>\n<li>\n<p>Deux${CURSOR}</p>\n</li>\n</ol>`,
  );

  assert.equal(
    renderWithCursor("- **gras**"),
    `<ul>\n<li><strong>gras</strong>${CURSOR}</li>\n</ul>`,
  );
  assert.equal(
    renderWithCursor("- [x] **fait**"),
    `<ul class="contains-task-list">\n<li class="task-list-item"><input type="checkbox" disabled="" checked=""/> <strong>fait</strong>${CURSOR}</li>\n</ul>`,
  );
});

test("attaches cursor recursively inside blockquotes and pre > code", () => {
  assert.equal(
    renderWithCursor("> Citation\n>\n> Suite"),
    `<blockquote>\n<p>Citation</p>\n<p>Suite${CURSOR}</p>\n</blockquote>`,
  );
  assert.equal(
    renderWithCursor("```js\nconst x = 1;\n"),
    `<pre><code class="language-js">const x = 1;\n${CURSOR}</code></pre>`,
  );
});

test("falls back to trailing marker for empty documents, tables, and horizontal rules", () => {
  assert.equal(renderWithCursor(""), CURSOR);
  assert.equal(renderWithCursor("Texte\n\n---"), `<p>Texte</p>\n<hr/>${CURSOR}`);
  assert.equal(
    renderWithCursor("| A | B |\n| - | - |\n| 1 | 2 |"),
    `<table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>${CURSOR}`,
  );
});
