// Reads literal CSS lengths, so that a value can be compared with the DESIGN.md tokens in pixels.

const blank = (match) => match.replace(/[^\n]/g, ' ');

// The size of a length in pixels (1rem = 16px), or null when it depends on rendering (em, %, vw…).
export function pixels(text) {
  const match = /^([+-]?(?:\d+\.?\d*|\.\d+))(px|rem)?$/i.exec(String(text).trim());
  if (!match) return null;
  const number = Number(match[1]);
  if (!match[2]) return number === 0 ? 0 : null;
  return match[2].toLowerCase() === 'rem' ? number * 16 : number;
}

// Whether a literal is a length or a percentage, not a bare number, an angle or a time.
export const isLength = (text) => /\d(?:px|rem|em|ex|ch|cap|ic|lh|rlh|vw|vh|vi|vb|vmin|vmax|svh|lvh|dvh|cm|mm|q|in|pt|pc|%)$/i.test(text);

// Calculations (calc(), min(), clamp()…) cannot be resolved without rendering: their lengths are left out.
const calculation = /\b(?:calc|min|max|clamp|round|mod|rem|abs|sign|sin|cos|tan|env|attr|anchor|anchor-size)\(/gi;

function withoutCalculations(value) {
  let result = value;
  for (const match of value.matchAll(calculation)) {
    let depth = 0;
    let end = match.index + match[0].length - 1;
    for (; end < value.length; end += 1) {
      if (value[end] === '(') depth += 1;
      else if (value[end] === ')' && --depth === 0) break;
    }
    result = result.slice(0, match.index) + blank(value.slice(match.index, end + 1)) + result.slice(end + 1);
  }
  return result;
}

// Literal lengths, percentages and numbers of a CSS value, with their offset in it. Custom-property names
// and calculations are not read; var() fallbacks are.
export function* lengthLiterals(value) {
  const source = withoutCalculations(value);
  for (const match of source.matchAll(/(?<![\w#.-])[+-]?(?:\d+\.?\d*|\.\d+)(?:%|[a-z]+)?(?![\w-])/gi)) {
    yield { text: match[0], offset: match.index };
  }
}
