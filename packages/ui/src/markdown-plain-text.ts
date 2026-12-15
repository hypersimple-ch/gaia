import type { List, ListItem, PhrasingContent, Root, RootContent, Table } from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";

const markdownParser = unified().use(remarkParse).use(remarkGfm).freeze();

function phrasingToText(nodes: readonly PhrasingContent[]): string {
  return nodes.map((node) => {
    switch (node.type) {
      case "text":
      case "inlineCode":
        return node.value;
      case "break":
        return "\n";
      case "html":
        return /^<br\s*\/?>$/i.test(node.value.trim()) ? "\n" : "";
      case "image":
      case "imageReference":
        return node.alt ?? "";
      case "footnoteReference":
        return `[${node.label ?? node.identifier}]`;
      case "strong":
      case "emphasis":
      case "delete":
      case "link":
      case "linkReference":
        return phrasingToText(node.children);
      default:
        return "";
    }
  }).join("");
}

function indentLines(text: string, prefix: string): string {
  return text.split("\n").map((line) => (line ? `${prefix}${line}` : "")).join("\n");
}

function itemMarker(list: List, item: ListItem, index: number): string {
  if (typeof item.checked === "boolean") return item.checked ? "[x] " : "[ ] ";
  if (list.ordered) return `${(list.start ?? 1) + index}. `;
  return "• ";
}

function listItemToText(list: List, item: ListItem, index: number, depth: number): string {
  const indent = "  ".repeat(depth);
  const marker = itemMarker(list, item, index);
  const parts: string[] = [];

  for (const child of item.children) {
    if (child.type === "list") {
      const nested = listToText(child, depth + 1);
      if (nested) parts.push(parts.length === 0 ? `${indent}${marker.trimEnd()}\n${nested}` : nested);
      continue;
    }
    const text = blockToText(child);
    if (!text) continue;
    if (parts.length === 0) {
      const [firstLine, ...rest] = text.split("\n");
      const continuation = rest.length ? `\n${indentLines(rest.join("\n"), `${indent}  `)}` : "";
      parts.push(`${indent}${marker}${firstLine}${continuation}`);
    } else {
      parts.push(indentLines(text, `${indent}  `));
    }
  }

  return parts.join("\n");
}

function listToText(list: List, depth = 0): string {
  return list.children
    .map((item, index) => listItemToText(list, item, index, depth))
    .filter(Boolean)
    .join("\n");
}

function tableToText(table: Table): string {
  return table.children
    .map((row) =>
      row.children
        .map((cell) => phrasingToText(cell.children).replace(/\s*\n\s*/g, " ").trim())
        .join(" | ")
        .trimEnd(),
    )
    .filter(Boolean)
    .join("\n");
}

function blocksToText(nodes: readonly RootContent[]): string {
  return nodes.map((node) => blockToText(node)).filter(Boolean).join("\n\n");
}

function blockToText(node: RootContent): string {
  switch (node.type) {
    case "heading":
    case "paragraph":
      return phrasingToText(node.children);
    case "code":
      return node.value;
    case "blockquote":
      return blocksToText(node.children);
    case "list":
      return listToText(node);
    case "table":
      return tableToText(node);
    case "footnoteDefinition": {
      const body = blocksToText(node.children);
      return body ? `[${node.label ?? node.identifier}] ${body}` : "";
    }
    case "html":
    case "thematicBreak":
    case "definition":
    case "yaml":
      return "";
    default:
      return "";
  }
}

/** Convert GFM Markdown into clean, deterministic plain text for clipboard copy. */
export function markdownToPlainText(markdown: string): string {
  if (!markdown.trim()) return "";
  const tree = markdownParser.parse(markdown) as Root;
  return blocksToText(tree.children);
}
