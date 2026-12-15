type HastNode = {
  type: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
};

type HastElement = {
  type: "element";
  tagName: string;
  properties: Record<string, unknown>;
  children: HastNode[];
};

type HastRoot = {
  type: "root";
  children: HastNode[];
};

const INLINE_BLOCK_TAGS = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6"]);
const CONTAINER_BLOCK_TAGS = new Set(["ul", "ol", "blockquote", "li", "pre", "table", "hr"]);

function isElement(node: HastNode | undefined): node is HastElement {
  return node?.type === "element" && typeof node.tagName === "string" && Array.isArray(node.children);
}

function findLastElement(nodes: HastNode[]): HastElement | null {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const node = nodes[i];
    if (isElement(node)) return node;
  }
  return null;
}

function attachToElement(element: HastElement, marker: HastElement): boolean {
  if (INLINE_BLOCK_TAGS.has(element.tagName)) {
    element.children.push(marker);
    return true;
  }

  if (element.tagName === "pre") {
    const code = element.children.find((child) => isElement(child) && child.tagName === "code");
    if (!isElement(code)) return false;
    code.children.push(marker);
    return true;
  }

  if (element.tagName === "ul" || element.tagName === "ol") {
    const lastItem = findLastElement(element.children);
    return lastItem ? attachToElement(lastItem, marker) : false;
  }

  if (element.tagName === "blockquote") {
    const lastChild = findLastElement(element.children);
    if (!lastChild) {
      element.children.push(marker);
      return true;
    }
    return attachToElement(lastChild, marker);
  }

  if (element.tagName === "li") {
    const lastChild = findLastElement(element.children);
    if (!lastChild) {
      element.children.push(marker);
      return true;
    }
    if (INLINE_BLOCK_TAGS.has(lastChild.tagName) || CONTAINER_BLOCK_TAGS.has(lastChild.tagName)) {
      return attachToElement(lastChild, marker);
    }
    element.children.push(marker);
    return true;
  }

  return false;
}

/**
 * Rehype plugin that appends a `<span data-gaia-cursor="true">` marker inline at
 * the end of the last inline-capable block, or trails the document when empty
 * or ending with a table or horizontal rule.
 */
export function rehypeAttachCursor() {
  return (tree: HastRoot) => {
    const marker: HastElement = {
      type: "element",
      tagName: "span",
      properties: { dataGaiaCursor: "true" },
      children: [],
    };
    const last = findLastElement(tree.children);
    if (!last || !attachToElement(last, marker)) {
      tree.children.push(marker);
    }
  };
}
