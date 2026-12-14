import { isValidElement, type ReactElement, type ReactNode } from "react";

function collectNodeText(node: ReactNode): string {
  if (typeof node === "string") return node;
  if (typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(collectNodeText).join("");
  if (isValidElement<{ children?: ReactNode; "data-gaia-cursor"?: unknown }>(node)) {
    if ("data-gaia-cursor" in node.props) return "";
    return collectNodeText(node.props.children);
  }
  return "";
}

function findCodeElement(node: ReactNode): ReactElement<{ children?: ReactNode }> | null {
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findCodeElement(item);
      if (found) return found;
    }
    return null;
  }
  if (isValidElement<{ children?: ReactNode }>(node)) {
    if (node.type === "code") return node;
    return findCodeElement(node.props.children);
  }
  return null;
}

/**
 * Extracts raw code text from a Markdown `<pre>` child tree, preferring its
 * `<code>` descendant and stripping at most the single trailing newline remark
 * appends to fenced code blocks.
 */
export function extractCodeBlockText(children: ReactNode): string {
  const codeElement = findCodeElement(children);
  const raw = codeElement ? collectNodeText(codeElement.props.children) : collectNodeText(children);
  return raw.replace(/\r?\n$/, "");
}
