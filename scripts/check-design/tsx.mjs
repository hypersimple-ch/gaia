// Finds the style contexts of a TSX component: SVG paint attributes and style objects. Text the component
// displays (labels, help texts) is not style, even when it names a colour.

const blank = (match) => match.replace(/[^\n]/g, ' ');

// Comments are blanked out, keeping offsets and lines. Strings are matched only so that a `//` inside one
// (a URL) does not start a comment.
function withoutComments(text) {
  return text.replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`|\/\/[^\n]*|\/\*[\s\S]*?\*\//g,
    (match) => (match.startsWith('/') ? blank(match) : match));
}

const kebab = (name) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

function closing(text, open, [opener, closer]) {
  let depth = 0;
  for (let index = open; index < text.length; index += 1) {
    if (text[index] === opener) depth += 1;
    else if (text[index] === closer && --depth === 0) return index;
  }
  return text.length;
}

// Top-level `key: value` and `...spread` entries of an object literal, with their offset in the text.
function* entries(text, start, end) {
  let depth = 0;
  let from = start;
  for (let index = start; index <= end; index += 1) {
    const character = text[index];
    if ('([{'.includes(character)) depth += 1;
    else if (')]}'.includes(character)) depth -= 1;
    else if (/["'`]/.test(character)) {
      const string = /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`/y;
      string.lastIndex = index;
      if (string.exec(text)) index = string.lastIndex - 1;
    }
    if ((character === ',' && depth === 0) || index === end) {
      const source = text.slice(from, index);
      const offset = from + source.search(/\S|$/);
      const trimmed = source.trim();
      if (trimmed.startsWith('...')) yield { spread: true, offset };
      else if (trimmed) {
        const key = /^(["']?)([\w-]+)\1\s*:/.exec(trimmed) ?? /^([\w-]+)$/.exec(trimmed);
        const name = key?.[2] ?? key?.[1] ?? trimmed;
        yield { key: name, value: trimmed.slice(key?.[0].length ?? 0), valueOffset: offset + (key?.[0].length ?? 0), offset };
      }
      from = index + 1;
    }
  }
}

// Each literal `style={{ … }}` object, with its entries.
export function* styleObjects(text) {
  const source = withoutComments(text);
  for (const match of source.matchAll(/\bstyle\s*=\s*\{\s*\{/g)) {
    const open = match.index + match[0].length - 1;
    const close = closing(source, open, '{}');
    yield { index: match.index, entries: [...entries(source, open + 1, close)] };
  }
}

// String contents of a value (string or template literal, without its `${…}` parts), with their offset.
function* strings(value, offset) {
  for (const match of value.matchAll(/"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g)) {
    const content = (match[1] ?? match[2] ?? match[3]).replace(/\$\{[^}]*\}/g, blank);
    yield { value: content, index: offset + match.index + 1 };
  }
}

// Whether an offset sits between the `<` that opens a tag and its `>`; an arrow `=>` closes nothing.
function insideTag(source, offset) {
  for (let index = offset - 1; index >= 0; index -= 1) {
    if (source[index] === '<') return true;
    if (source[index] === '>' && source[index - 1] !== '=') return false;
  }
  return false;
}

const paintAttributes = /\b(fill|stroke|stopColor|stop-color|floodColor|flood-color|lightingColor|lighting-color)\s*=\s*(?:"([^"]*)"|'([^']*)'|\{\s*(["'`])((?:(?!\4)[^\\]|\\.)*)\4\s*\})/g;

// Each style value of a component, as `property: value` with the offset of the value in the text, like
// the declarations of a stylesheet.
export function* styleValues(text) {
  const source = withoutComments(text);
  for (const match of source.matchAll(paintAttributes)) {
    if (!insideTag(source, match.index)) continue;
    const value = match[2] ?? match[3] ?? match[5];
    yield { property: kebab(match[1]), value, index: match.index + match[0].lastIndexOf(value, match[0].length - 1) };
  }
  for (const { entries: list } of styleObjects(text)) {
    for (const entry of list) {
      if (entry.spread) continue;
      for (const string of strings(entry.value, entry.valueOffset)) yield { property: kebab(entry.key), ...string };
    }
  }
}
