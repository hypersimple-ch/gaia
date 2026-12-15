type DelimiterKind = "**" | "*" | "__" | "_" | "~~";

type OpenDelimiter = {
  kind: DelimiterKind;
  openedAt: number;
};

type FenceState = {
  char: "`" | "~";
  length: number;
};

const ASCII_PUNCT_RE = /^[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]$/;
const PUNCTUATION_RE = /[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~\p{P}\p{S}]/u;
const WHITESPACE_RE = /\s/;
const OPEN_FENCE_RE = /^(?: {0,3}>\s?)* {0,3}(`{3,}|~{3,})(.*)$/;
const CLOSE_FENCE_RE = /^(?: {0,3}>\s?)* {0,3}(`{3,}|~{3,})[ \t]*$/;
const ATX_HEADING_RE = /^ {0,3}#{1,6}(?:[ \t]|$)/;

function isFlanking(text: string, start: number, end: number, marker: string) {
  const prev = start > 0 ? text[start - 1] : "\n";
  const next = end < text.length ? text[end] : "\n";
  const prevSpace = WHITESPACE_RE.test(prev);
  const nextSpace = WHITESPACE_RE.test(next);
  const prevPunct = PUNCTUATION_RE.test(prev);
  const nextPunct = PUNCTUATION_RE.test(next);

  const leftFlanking = !nextSpace && (!nextPunct || prevSpace || prevPunct);
  const rightFlanking = !prevSpace && (!prevPunct || nextSpace || nextPunct);

  if (marker === "_" || marker === "__") {
    return {
      canOpen: leftFlanking && (!rightFlanking || prevPunct),
      canClose: rightFlanking && (!leftFlanking || nextPunct),
    };
  }
  return { canOpen: leftFlanking, canClose: rightFlanking };
}

function pushOrPopDelimiter(
  stack: OpenDelimiter[],
  kind: DelimiterKind,
  openedAt: number,
  canOpen: boolean,
  canClose: boolean,
): void {
  if (canClose) {
    for (let idx = stack.length - 1; idx >= 0; idx--) {
      if (stack[idx].kind === kind) {
        stack.splice(idx);
        return;
      }
    }
  }
  if (canOpen) {
    stack.push({ kind, openedAt });
  }
}

function lastIndexOfKind(stack: OpenDelimiter[], kind: DelimiterKind): number {
  for (let idx = stack.length - 1; idx >= 0; idx--) {
    if (stack[idx].kind === kind) return idx;
  }
  return -1;
}

/**
 * Closes incomplete inline Markdown tokens at the tail of a streaming message
 * so CommonMark/GFM renders formatted typography live without raw markers.
 * Leaves open fenced code blocks untouched and ignores `_` inside identifiers.
 */
export function stabilizeStreamingMarkdown(markdown: string): string {
  if (!markdown) return markdown;

  const stack: OpenDelimiter[] = [];
  const labelStackBases: number[] = [];
  let fence: FenceState | null = null;
  let openBackticks = 0;
  let codeStart = 0;
  let inLinkDest = false;
  let linkParenDepth = 0;
  let trailingEscape = false;
  let prevLineWasHeading = false;

  function resetInlineState() {
    stack.length = 0;
    labelStackBases.length = 0;
    openBackticks = 0;
    codeStart = 0;
    inLinkDest = false;
    linkParenDepth = 0;
    trailingEscape = false;
  }

  let offset = 0;
  const rawLines = markdown.split("\n");

  for (let lineIdx = 0; lineIdx < rawLines.length; lineIdx++) {
    const rawLine = rawLines[lineIdx];
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    const lineStart = offset;
    offset += rawLine.length + (lineIdx < rawLines.length - 1 ? 1 : 0);

    if (fence !== null) {
      const closeMatch = CLOSE_FENCE_RE.exec(line);
      if (closeMatch) {
        const marker = closeMatch[1];
        if (marker[0] === fence.char && marker.length >= fence.length) {
          fence = null;
          resetInlineState();
        }
      }
      continue;
    }

    const openMatch = OPEN_FENCE_RE.exec(line);
    if (openMatch) {
      const marker = openMatch[1];
      const info = openMatch[2];
      const fenceChar = marker[0] as "`" | "~";
      if (fenceChar === "~" || !info.includes("`")) {
        fence = { char: fenceChar, length: marker.length };
        resetInlineState();
        prevLineWasHeading = false;
        continue;
      }
    }

    if (/^[ \t]*$/.test(line)) {
      if (lineIdx < rawLines.length - 1 || line.length > 0) {
        resetInlineState();
        prevLineWasHeading = false;
      }
      continue;
    }

    if (prevLineWasHeading) {
      resetInlineState();
      prevLineWasHeading = false;
    }

    if (ATX_HEADING_RE.test(line)) {
      prevLineWasHeading = true;
    }

    trailingEscape = false;
    let i = 0;

    while (i < line.length) {
      const ch = line[i];

      if (openBackticks > 0) {
        if (ch === "`") {
          let end = i;
          while (end < line.length && line[end] === "`") end++;
          if (end - i === openBackticks) {
            openBackticks = 0;
          }
          i = end;
        } else {
          i++;
        }
        continue;
      }

      if (ch === "\\") {
        if (i + 1 >= line.length) {
          if (lineIdx === rawLines.length - 1) {
            trailingEscape = true;
          }
          i++;
        } else if (ASCII_PUNCT_RE.test(line[i + 1])) {
          i += 2;
        } else {
          i++;
        }
        continue;
      }

      if (inLinkDest) {
        if (ch === "(") {
          linkParenDepth++;
        } else if (ch === ")") {
          linkParenDepth--;
          if (linkParenDepth === 0) {
            inLinkDest = false;
          }
        }
        i++;
        continue;
      }

      if (ch === "`") {
        let end = i;
        while (end < line.length && line[end] === "`") end++;
        openBackticks = end - i;
        codeStart = lineStart + end;
        i = end;
        continue;
      }

      if (ch === "[") {
        labelStackBases.push(stack.length);
        i++;
        continue;
      }

      if (ch === "]" && labelStackBases.length > 0) {
        const base = labelStackBases.pop()!;
        if (line[i + 1] === "(") {
          stack.length = Math.min(stack.length, base);
          inLinkDest = true;
          linkParenDepth = 1;
          i += 2;
          continue;
        }
        i++;
        continue;
      }

      if (ch === "*" || ch === "_") {
        let end = i;
        while (end < line.length && line[end] === ch) end++;
        const runLen = end - i;
        const { canOpen, canClose } = isFlanking(line, i, end, ch);
        const absEnd = lineStart + end;
        if (runLen >= 2 && runLen % 2 === 0) {
          const dbl: DelimiterKind = ch === "*" ? "**" : "__";
          for (let k = 0; k < runLen / 2; k++) {
            pushOrPopDelimiter(stack, dbl, absEnd, canOpen, canClose);
          }
        } else if (runLen >= 3) {
          const dbl: DelimiterKind = ch === "*" ? "**" : "__";
          const sgl: DelimiterKind = ch;
          if (canClose && lastIndexOfKind(stack, sgl) > lastIndexOfKind(stack, dbl)) {
            pushOrPopDelimiter(stack, sgl, absEnd, canOpen, canClose);
            for (let k = 0; k < Math.floor((runLen - 1) / 2); k++) {
              pushOrPopDelimiter(stack, dbl, absEnd, canOpen, canClose);
            }
          } else {
            for (let k = 0; k < Math.floor(runLen / 2); k++) {
              pushOrPopDelimiter(stack, dbl, absEnd, canOpen, canClose);
            }
            pushOrPopDelimiter(stack, sgl, absEnd, canOpen, canClose);
          }
        } else {
          pushOrPopDelimiter(stack, ch, absEnd, canOpen, canClose);
        }
        i = end;
        continue;
      }

      if (ch === "~" && line[i + 1] === "~") {
        let end = i;
        while (end < line.length && line[end] === "~") end++;
        if (end - i === 2) {
          const { canOpen, canClose } = isFlanking(line, i, end, "~~");
          pushOrPopDelimiter(stack, "~~", lineStart + end, canOpen, canClose);
        }
        i = end;
        continue;
      }

      i++;
    }
  }

  if (fence !== null) return markdown;

  let result = markdown;
  const closedInlineCode = openBackticks > 0 && codeStart < markdown.length;
  if (closedInlineCode) {
    result += "`".repeat(openBackticks);
  } else if (openBackticks > 0) {
    return result;
  }

  if (trailingEscape) return result;

  if (inLinkDest) {
    result += ")".repeat(linkParenDepth);
  }

  if (stack.length === 0) return result;

  const trailingWs = closedInlineCode || inLinkDest ? "" : (result.match(/\s+$/)?.[0] ?? "");
  const head = trailingWs ? result.slice(0, -trailingWs.length) : result;
  const closers = stack
    .filter((item) => item.openedAt < head.length)
    .reverse()
    .map((item) => item.kind)
    .join("");

  if (!closers) return result;
  return `${head}${closers}${trailingWs}`;
}
