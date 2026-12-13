import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, Fragment } from "react";
import { extractCodeBlockText } from "../src/markdown-code.ts";

test("extracts raw code from a code element and strips at most one trailing newline", () => {
  const node = createElement("code", { className: "language-ts" }, "const x = 1;\n");
  assert.equal(extractCodeBlockText(node), "const x = 1;");
});

test("preserves internal blank lines and strips only a single trailing newline", () => {
  const node = createElement("code", null, "line 1\n\nline 2\n\n");
  assert.equal(extractCodeBlockText(node), "line 1\n\nline 2\n");
});

test("preserves code without a trailing newline such as during streaming", () => {
  const node = createElement("code", { className: "language-js" }, "const partial = true;");
  assert.equal(extractCodeBlockText(node), "const partial = true;");
});

test("returns empty string for empty or single-newline code blocks", () => {
  assert.equal(extractCodeBlockText(createElement("code", null, "")), "");
  assert.equal(extractCodeBlockText(createElement("code", null, "\n")), "");
  assert.equal(extractCodeBlockText(createElement("code", null)), "");
  assert.equal(extractCodeBlockText(undefined), "");
});

test("extracts text from nested arrays/fragments inside code and ignores wrapper siblings", () => {
  const node = [
    " ",
    createElement("code", null, [
      "const a = ",
      createElement(Fragment, null, "1"),
      ";\r\n",
    ]),
    " ",
  ];
  assert.equal(extractCodeBlockText(node), "const a = 1;");
});
