// Finds the style contexts of a TSX component: SVG paint attributes and style objects. Text the component
// displays (labels, help texts) is not style, even when it names a colour.

const blank = (match) => match.replace(/[^\n]/g, ' ');

// A string or template literal. A quote in JSX text (« l'aide ») opens no string: quoted strings stay on one line.
const stringLiteral = String.raw`"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|` + '`' + String.raw`(?:[^` + '`' + String.raw`\\]|\\.)*` + '`';
const stringAt = new RegExp(stringLiteral, 'y');

// Comments are blanked out, keeping offsets and lines. Strings are matched so that a `//` inside one does not
// start a comment, and a `//` after a colon (a URL in JSX text) is not one either.
function withoutComments(text) {
  return text.replace(new RegExp(`${stringLiteral}|(?<![:\\w])//[^\\n]*|/\\*[\\s\\S]*?\\*/`, 'g'),
    (match) => (match.startsWith('/') ? blank(match) : match));
}

// The index of the bracket that closes the one at `open`, skipping strings.
function closing(source, open) {
  const pairs = { '{': '}', '(': ')', '[': ']' };
  const stack = [];
  for (let index = open; index < source.length; index += 1) {
    const character = source[index];
    if (pairs[character]) stack.push(pairs[character]);
    else if (character === stack.at(-1)) {
      stack.pop();
      if (stack.length === 0) return index;
    } else if (/["'`]/.test(character)) {
      stringAt.lastIndex = index;
      if (stringAt.exec(source)) index = stringAt.lastIndex - 1;
    }
  }
  return source.length;
}

// The attributes of every JSX tag, with the offset of their value. A `<` after a name or a bracket is a
// generic or a comparison, not a tag; a tag stops being read where it no longer parses as attributes.
function* attributes(source) {
  for (const tag of source.matchAll(/(?<![\w)\]$.])<[A-Za-z][\w.:-]*/g)) {
    let index = tag.index + tag[0].length;
    for (;;) {
      index += /^\s*/.exec(source.slice(index, index + 200))[0].length;
      if (source[index] === '{') { index = closing(source, index) + 1; continue; }
      const name = /^[A-Za-z_][\w:-]*/.exec(source.slice(index, index + 100))?.[0];
      if (!name) break;
      index += name.length;
      const equals = /^\s*=\s*/.exec(source.slice(index, index + 200));
      if (!equals) continue;
      index += equals[0].length;
      if (source[index] === '{') {
        const close = closing(source, index);
        yield { name, expression: source.slice(index + 1, close), index: index + 1 };
        index = close + 1;
      } else {
        stringAt.lastIndex = index;
        const string = stringAt.exec(source);
        if (!string) break;
        yield { name, string: string[0].slice(1, -1), index: index + 1 };
        index = stringAt.lastIndex;
      }
    }
  }
}

// Top-level `key: value` and `...spread` entries of an object literal, with their offset in the text.
function* entries(source, start, end) {
  let from = start;
  for (let index = start; index <= end; index += 1) {
    if ('{(['.includes(source[index])) index = closing(source, index);
    else if (/["'`]/.test(source[index])) {
      stringAt.lastIndex = index;
      if (stringAt.exec(source)) index = stringAt.lastIndex - 1;
    }
    if (source[index] !== ',' && index < end) continue;
    const text = source.slice(from, Math.min(index, end));
    const offset = from + text.search(/\S|$/);
    const trimmed = text.trim();
    if (trimmed.startsWith('...')) yield { spread: true, offset };
    else if (trimmed) {
      // A key is a name, a quoted name, or a computed key holding a quoted name (`['--gaia-accent']`).
      const key = /^(?:(["']?)([\w-]+)\1|\[\s*(["'])([\w-]+)\3\s*\])\s*:/.exec(trimmed);
      const keyLength = key?.[0].length ?? trimmed.length;
      yield { key: key?.[2] ?? key?.[4] ?? trimmed, value: trimmed.slice(keyLength), valueOffset: offset + keyLength, offset };
    }
    from = index + 1;
  }
}

// String contents in an expression, with their offset: the `${…}` parts of a template are left out, and so
// is a string compared with `===` or `!==`, which is data, not a value.
function* stringContents(expression, offset) {
  for (const match of expression.matchAll(new RegExp(stringLiteral, 'g'))) {
    const before = expression.slice(0, match.index);
    const after = expression.slice(match.index + match[0].length);
    if (/[=!]==?\s*$/.test(before) || /^\s*[=!]==?/.test(after)) continue;
    yield { value: match[0].slice(1, -1).replace(/\$\{[^}]*\}/g, blank), index: offset + match.index + 1 };
  }
}

const paintAttributes = new Set(['fill', 'stroke', 'stopColor', 'stop-color', 'floodColor', 'flood-color', 'lightingColor', 'lighting-color']);
const kebab = (name) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

// The offsets of the object literals an expression yields: `{ … }` itself, or the branches of a condition
// (`open ? { … } : undefined`). Objects nested in a call or in another object are not the style itself.
function* objectLiterals(source, start, end) {
  for (let index = start; index < end; index += 1) {
    if (source[index] === '{') {
      yield index;
      index = closing(source, index);
    } else if ('(['.includes(source[index])) index = closing(source, index);
    else if (/["'`]/.test(source[index])) {
      stringAt.lastIndex = index;
      if (stringAt.exec(source)) index = stringAt.lastIndex - 1;
    }
  }
}

// The style of a component: its style values, as `property: value` with the offset of the value in the
// text like the declarations of a stylesheet, its literal `style={{ … }}` objects with their entries, and
// the contents of its strings, where class names are written.
export function componentStyle(text) {
  const source = withoutComments(text);
  const values = [];
  const objects = [];
  const strings = [...stringContents(source, 0)];
  for (const attribute of attributes(source)) {
    if (paintAttributes.has(attribute.name)) {
      const property = kebab(attribute.name);
      if (attribute.string !== undefined) values.push({ property, value: attribute.string, index: attribute.index });
      else for (const string of stringContents(attribute.expression, attribute.index)) values.push({ property, ...string });
    } else if (attribute.name === 'style' && attribute.expression !== undefined) {
      for (const open of objectLiterals(source, attribute.index, attribute.index + attribute.expression.length)) {
        const list = [...entries(source, open + 1, closing(source, open))];
        objects.push({ index: open, entries: list });
        for (const entry of list.filter((item) => !item.spread)) {
          for (const string of stringContents(entry.value, entry.valueOffset)) values.push({ property: kebab(entry.key), ...string });
        }
      }
    }
  }
  return { values, objects, strings };
}
