// The typography of the texts the interface shows (DESIGN.md, « Dates, heures et nombres »): a non-breaking
// space comes before « ? », « ! », « : », « ; » and « » », and after « « », so that none of them is left
// alone at the end or at the start of a line. This module finds the texts of a source file (the strings and
// the templates of a script, the text and the attributes of its JSX, the strings of a stylesheet) and, in
// them, the ordinary spaces that stand at one of these places.
import { blank, lineAt } from './text.mjs';

// What stands for a value in a text composed around it (`Supprimer ${name} ?`): neither a space nor a
// letter, one for each character of the source it replaces, so that offsets stay true.
const hole = '\uFFFC';
// What stands for the indentation and the line breaks JSX drops from a text: no space, and no text either.
const dropped = '\u200b';

// The words after which an expression starts: a `/` there opens a regular expression, a `<` a JSX element.
const beforeExpression = new Set(['return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'void', 'delete', 'throw', 'new', 'yield', 'await', 'default']);

class NotJsx extends Error {}

// The texts of a script (TypeScript or JavaScript, with JSX when `jsx`), comments left out: for each, its
// `kind` (`string`, `template`, `jsx` for a text between two tags, `attribute` for a quoted attribute of a
// tag), its `value` as the source writes it, the values a template is composed around replaced by `hole`, and
// its `index` in the source. The text of a JSX element is given as the browser receives it: a line break of
// the source, with the indentation around it, makes one space between two words, and none next to a tag.
export function scriptTexts(source, { jsx = false } = {}) {
  const texts = [];
  const end = source.length;
  let at = 0;

  const skipSpaceAndComments = () => {
    for (;;) {
      if (/\s/.test(source[at] ?? '')) at += 1;
      else if (source.startsWith('//', at)) at = lineEnd(at);
      else if (source.startsWith('/*', at)) at = blockEnd(at);
      else return;
    }
  };
  const lineEnd = (from) => { const found = source.indexOf('\n', from); return found < 0 ? end : found; };
  const blockEnd = (from) => { const found = source.indexOf('*/', from + 2); return found < 0 ? end : found + 2; };

  // A string in quotes, which stays on its line: `at` is on its opening quote.
  function quoted() {
    const quote = source[at];
    const start = at + 1;
    at = start;
    while (at < end && source[at] !== quote && source[at] !== '\n') at += source[at] === '\\' ? 2 : 1;
    texts.push({ kind: 'string', value: source.slice(start, Math.min(at, end)), index: start });
    at += 1;
  }

  // A template: its text, the values it is composed around read as code and replaced by `hole`.
  function template() {
    const start = at + 1;
    let value = '';
    at = start;
    while (at < end && source[at] !== '`') {
      if (source[at] === '\\') { value += source.slice(at, at + 2); at += 2; continue; }
      if (source.startsWith('${', at)) {
        const from = at;
        at += 2;
        code(true);
        at += 1;
        value += hole.repeat(at - from);
        continue;
      }
      value += source[at];
      at += 1;
    }
    texts.push({ kind: 'template', value, index: start });
    at += 1;
  }

  // A regular expression, if what follows the `/` at `at` is one: it ends on its line.
  function regularExpression() {
    let index = at + 1;
    let inClass = false;
    for (; index < end && source[index] !== '\n'; index += 1) {
      if (source[index] === '\\') index += 1;
      else if (source[index] === '[') inClass = true;
      else if (source[index] === ']') inClass = false;
      else if (source[index] === '/' && !inClass) { at = index + 1; return true; }
    }
    return false;
  }

  // The text between two tags, from `from` to `to`, as the browser receives it; nothing when it is only space.
  function jsxText(from, to) {
    const raw = source.slice(from, to);
    if (!/\S/.test(raw)) return;
    // Each line loses the space at its ends, the first keeps the one it starts with and the last the one it
    // ends with; the lines that hold something are joined by one space, which stands where the break was.
    const lines = raw.split('\n');
    let value = '';
    let pendingBreak = -1;
    lines.forEach((line, number) => {
      const leading = number === 0 ? 0 : /^[ \t\r]*/.exec(line)[0].length;
      const trailing = number === lines.length - 1 ? line.length : line.length - /[ \t\r]*$/.exec(line)[0].length;
      const kept = line.slice(leading, Math.max(leading, trailing));
      if (kept) {
        // The break before this line joins it to the last line that held something.
        if (pendingBreak >= 0) value = `${value.slice(0, pendingBreak)} ${dropped.repeat(value.length - pendingBreak - 1)}`;
        value += dropped.repeat(leading) + kept + dropped.repeat(line.length - leading - kept.length);
        pendingBreak = value.length;
      } else value += dropped.repeat(line.length);
      if (number < lines.length - 1) value += dropped;
    });
    texts.push({ kind: 'jsx', value, index: from });
  }

  // What stands between an opening tag and its closing tag: text, elements and values in braces.
  function children() {
    let from = at;
    for (;;) {
      if (at >= end) throw new NotJsx();
      if (source[at] === '{') {
        jsxText(from, at);
        at += 1;
        code(true);
        at += 1;
        from = at;
      } else if (source[at] === '<') {
        jsxText(from, at);
        if (source[at + 1] === '/') {
          const close = source.indexOf('>', at);
          if (close < 0) throw new NotJsx();
          at = close + 1;
          return;
        }
        element();
        from = at;
      } else at += 1;
    }
  }

  // A JSX element, `at` on its `<`: its attributes, then its children up to its closing tag. Throws NotJsx
  // when what follows does not read as one (a generic of TypeScript, a comparison).
  function element() {
    at += 1;
    if (source[at] === '>') { at += 1; children(); return; }
    const name = /^[A-Za-z][\w.:-]*/.exec(source.slice(at, at + 120))?.[0];
    if (!name) throw new NotJsx();
    at += name.length;
    // `<T extends …>(…) => …` is a generic function of TypeScript.
    if (/^\s+extends\b/.test(source.slice(at, at + 40))) throw new NotJsx();
    for (;;) {
      skipSpaceAndComments();
      if (source.startsWith('/>', at)) { at += 2; return; }
      if (source[at] === '>') { at += 1; children(); return; }
      if (source[at] === '{') { at += 1; code(true); at += 1; continue; }
      const attribute = /^[A-Za-z_$][\w:.-]*/.exec(source.slice(at, at + 120))?.[0];
      if (!attribute) throw new NotJsx();
      at += attribute.length;
      skipSpaceAndComments();
      if (source[at] !== '=') continue;
      at += 1;
      skipSpaceAndComments();
      if (source[at] === '"' || source[at] === "'") {
        // The string of an attribute reads no escape of JavaScript, and may run over several lines.
        const close = source.indexOf(source[at], at + 1);
        if (close < 0) throw new NotJsx();
        texts.push({ kind: 'attribute', value: source.slice(at + 1, close), index: at + 1 });
        at = close + 1;
      } else if (source[at] === '{') { at += 1; code(true); at += 1; }
      else if (source[at] === '<') element();
      else throw new NotJsx();
    }
  }

  // Code, up to the `}` that closes the value it was opened for (`inBraces`), or to the end of the file.
  function code(inBraces) {
    let depth = 0;
    // The last thing read: '' at the start, a word, or a character. A value ends on a word that is no keyword,
    // a number, a string, `)`, `]` or `}`: after one, `/` divides and `<` compares.
    let last = '';
    const expressionExpected = () => last === '' || beforeExpression.has(last) || (last.length === 1 && !/[\w$)\]}'"`]/.test(last));
    while (at < end) {
      const character = source[at];
      if (/\s/.test(character)) { at += 1; continue; }
      if (source.startsWith('//', at)) { at = lineEnd(at); continue; }
      if (source.startsWith('/*', at)) { at = blockEnd(at); continue; }
      if (character === '"' || character === "'") { quoted(); last = '"'; continue; }
      if (character === '`') { template(); last = '`'; continue; }
      if (character === '/' && expressionExpected() && regularExpression()) { last = '"'; continue; }
      if (jsx && character === '<' && expressionExpected() && /[A-Za-z>]/.test(source[at + 1] ?? '')) {
        const [from, found] = [at, texts.length];
        try { element(); last = ')'; continue; }
        catch (error) {
          if (!(error instanceof NotJsx)) throw error;
          at = from;
          texts.length = found;
        }
      }
      if (character === '{') depth += 1;
      else if (character === '}') {
        if (depth === 0 && inBraces) return;
        depth -= 1;
      }
      const word = /^[\w$]+/.exec(source.slice(at, at + 80))?.[0];
      last = word ?? character;
      at += word?.length ?? 1;
    }
    if (inBraces) throw new NotJsx();
  }

  try { code(false); }
  catch (error) { if (!(error instanceof NotJsx)) throw error; }
  return texts;
}

// Comments are no text of a stylesheet; its strings are (`content: " : "`), each on its line.
const cssComment = /\/\*[\s\S]*?\*\//g;
const cssString = /"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'/g;

// The strings of a stylesheet, with their offset.
export function* stylesheetTexts(source) {
  for (const match of source.replace(cssComment, blank).matchAll(cssString)) {
    yield { kind: 'css', value: match[1] ?? match[2], index: match.index + 1 };
  }
}

// A request to a database is no text for a person: its « ? » stand for values.
const sql = /\b(?:SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|PRAGMA|FROM|WHERE|VALUES|SET|RETURNING|CONFLICT)\b/;

// The ordinary spaces of a text that stand before « ? », « ! », « : », « ; » or « » », or after « « », with
// their offset in the text and the mark they stand by. A mark followed at once by a letter is code or an
// address (` :hover`, ` !important`, ` ?page=2`), not a sentence.
const breakable = /[ \t]+\u200b*([?!:;])(?=$|[\s)\]»"'’…?!.,;:<&\\\u200b\uFFFC])|[ \t]+\u200b*(»)|(«)\u200b*[ \t]+/g;
export function* ordinarySpaces(value) {
  for (const match of value.matchAll(breakable)) {
    const mark = match[1] ?? match[2] ?? match[3];
    yield { offset: match[3] ? match.index + 1 : match.index, mark, after: Boolean(match[3]) };
  }
}

// How the non-breaking space is written, visibly, where a text of this kind stands.
const written = { string: '\\u00a0', template: '\\u00a0', jsx: '&nbsp;', attribute: '&nbsp;', css: '\\a0' };

// What a finding shows of the source around the space at `at`: the text it stands in or, when that text holds
// no word (`" : "`), its line; 50 characters on each side when either is long.
function excerpt(source, { index, value }, at) {
  const lineStart = source.lastIndexOf('\n', at - 1) + 1;
  const lineEnd = source.indexOf('\n', at) < 0 ? source.length : source.indexOf('\n', at);
  const [from, to] = /\p{L}/u.test(value) ? [index, index + value.length] : [lineStart, lineEnd];
  const whole = to - from <= 120;
  const [start, end] = whole ? [from, to] : [Math.max(from, at - 50), Math.min(to, at + 50)];
  return `${start > from ? '…' : ''}${source.slice(start, end).replace(/\s+/g, ' ').trim()}${end < to ? '…' : ''}`;
}

// Every text a file writes has a non-breaking space where French typography asks for one.
export function nonBreakingSpaceRule({ text, path }) {
  const texts = path.endsWith('.css') ? stylesheetTexts(text) : scriptTexts(text, { jsx: /\.[jt]sx$/.test(path) });
  const findings = [];
  for (const found of texts) {
    if ((found.kind === 'string' || found.kind === 'template') && sql.test(found.value)) continue;
    for (const { offset, mark, after } of ordinarySpaces(found.value)) {
      const shown = excerpt(text, found, found.index + offset);
      findings.push({
        line: lineAt(text, found.index + offset),
        rule: 'espace-insecable',
        value: shown,
        message: `espace ordinaire ${after ? 'après' : 'devant'} « ${mark} » dans « ${shown} » ; attendu : une espace insécable, écrite ${written[found.kind]}.`,
      });
    }
  }
  return findings;
}
