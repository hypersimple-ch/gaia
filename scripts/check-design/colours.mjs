// Reads literal CSS colours and turns them into sRGB, so that any notation of a palette colour matches it.

export const isHexColour = (text) => /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(text);

// A colour as red, green and blue from 0 to 255; alpha is never part of the comparison.
export function hexToRgb(hex) {
  let digits = hex.replace(/^#/, '');
  if (digits.length <= 4) digits = [...digits].map((digit) => digit + digit).join('');
  return [0, 2, 4].map((start) => Number.parseInt(digits.slice(start, start + 2), 16));
}

// Two colours as sRGB bytes are the same colour, channel for channel.
export const sameRgb = (one, other) => one.every((channel, index) => channel === other[index]);

// A colour as sRGB bytes, written #RRGGBB.
export const rgbToHex = (rgb) => `#${rgb.map((channel) => channel.toString(16).padStart(2, '0')).join('').toUpperCase()}`;

// CSS named colours (CSS Color 4). System colours, `transparent` and `currentColor` are not literal colours.
const namedColours = new Map(`aliceblue:f0f8ff antiquewhite:faebd7 aqua:00ffff aquamarine:7fffd4 azure:f0ffff beige:f5f5dc bisque:ffe4c4
black:000000 blanchedalmond:ffebcd blue:0000ff blueviolet:8a2be2 brown:a52a2a burlywood:deb887 cadetblue:5f9ea0
chartreuse:7fff00 chocolate:d2691e coral:ff7f50 cornflowerblue:6495ed cornsilk:fff8dc crimson:dc143c cyan:00ffff
darkblue:00008b darkcyan:008b8b darkgoldenrod:b8860b darkgray:a9a9a9 darkgreen:006400 darkgrey:a9a9a9 darkkhaki:bdb76b
darkmagenta:8b008b darkolivegreen:556b2f darkorange:ff8c00 darkorchid:9932cc darkred:8b0000 darksalmon:e9967a
darkseagreen:8fbc8f darkslateblue:483d8b darkslategray:2f4f4f darkslategrey:2f4f4f darkturquoise:00ced1
darkviolet:9400d3 deeppink:ff1493 deepskyblue:00bfff dimgray:696969 dimgrey:696969 dodgerblue:1e90ff firebrick:b22222
floralwhite:fffaf0 forestgreen:228b22 fuchsia:ff00ff gainsboro:dcdcdc ghostwhite:f8f8ff gold:ffd700 goldenrod:daa520
gray:808080 green:008000 greenyellow:adff2f grey:808080 honeydew:f0fff0 hotpink:ff69b4 indianred:cd5c5c indigo:4b0082
ivory:fffff0 khaki:f0e68c lavender:e6e6fa lavenderblush:fff0f5 lawngreen:7cfc00 lemonchiffon:fffacd lightblue:add8e6
lightcoral:f08080 lightcyan:e0ffff lightgoldenrodyellow:fafad2 lightgray:d3d3d3 lightgreen:90ee90 lightgrey:d3d3d3
lightpink:ffb6c1 lightsalmon:ffa07a lightseagreen:20b2aa lightskyblue:87cefa lightslategray:778899
lightslategrey:778899 lightsteelblue:b0c4de lightyellow:ffffe0 lime:00ff00 limegreen:32cd32 linen:faf0e6
magenta:ff00ff maroon:800000 mediumaquamarine:66cdaa mediumblue:0000cd mediumorchid:ba55d3 mediumpurple:9370db
mediumseagreen:3cb371 mediumslateblue:7b68ee mediumspringgreen:00fa9a mediumturquoise:48d1cc mediumvioletred:c71585
midnightblue:191970 mintcream:f5fffa mistyrose:ffe4e1 moccasin:ffe4b5 navajowhite:ffdead navy:000080 oldlace:fdf5e6
olive:808000 olivedrab:6b8e23 orange:ffa500 orangered:ff4500 orchid:da70d6 palegoldenrod:eee8aa palegreen:98fb98
paleturquoise:afeeee palevioletred:db7093 papayawhip:ffefd5 peachpuff:ffdab9 peru:cd853f pink:ffc0cb plum:dda0dd
powderblue:b0e0e6 purple:800080 rebeccapurple:663399 red:ff0000 rosybrown:bc8f8f royalblue:4169e1 saddlebrown:8b4513
salmon:fa8072 sandybrown:f4a460 seagreen:2e8b57 seashell:fff5ee sienna:a0522d silver:c0c0c0 skyblue:87ceeb
slateblue:6a5acd slategray:708090 slategrey:708090 snow:fffafa springgreen:00ff7f steelblue:4682b4 tan:d2b48c
teal:008080 thistle:d8bfd8 tomato:ff6347 turquoise:40e0d0 violet:ee82ee wheat:f5deb3 white:ffffff whitesmoke:f5f5f5
yellow:ffff00 yellowgreen:9acd32`.split(/\s+/).map((pair) => {
  const [name, hex] = pair.split(':');
  return [name, hexToRgb(hex)];
}));

// Arguments of a colour function: numbers with their unit, `none` counting as zero. Anything else (var(),
// calc(), relative colour syntax…) cannot be resolved without rendering.
function numbers(inner) {
  const parts = inner.trim().split(/\s*[\s,/]\s*/);
  const values = [];
  for (const part of parts) {
    if (/^none$/i.test(part)) { values.push({ number: 0, unit: '' }); continue; }
    const match = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(%|deg|rad|grad|turn)?$/i.exec(part);
    if (!match) return null;
    values.push({ number: Number(match[1]), unit: (match[2] ?? '').toLowerCase() });
  }
  return values;
}

// A number, or a percentage of `full`.
const amount = ({ number, unit }, full) => (unit === '%' ? (number / 100) * full : number);
const degrees = ({ number, unit }) => ({ rad: (number * 180) / Math.PI, grad: number * 0.9, turn: number * 360 }[unit] ?? number);
const toByte = (channel) => Math.round(Math.min(1, Math.max(0, channel)) * 255);
const gamma = (linear) => (Math.abs(linear) <= 0.0031308 ? 12.92 * linear : Math.sign(linear) * (1.055 * Math.abs(linear) ** (1 / 2.4) - 0.055));
const multiply = (matrix, vector) => matrix.map((row) => row.reduce((sum, value, index) => sum + value * vector[index], 0));

function hslToRgb(angle, saturation, lightness) {
  const hue = ((angle % 360) + 360) % 360;
  const channel = (n) => {
    const k = (n + hue / 30) % 12;
    return lightness - saturation * Math.min(lightness, 1 - lightness) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [channel(0), channel(8), channel(4)];
}

function hwbToRgb(hue, white, black) {
  if (white + black >= 1) return Array(3).fill(white / (white + black));
  return hslToRgb(hue, 1, 0.5).map((channel) => channel * (1 - white - black) + white);
}

// Matrices from CSS Color 4: CIE Lab (D50) through XYZ to linear sRGB.
const d50ToD65 = [
  [0.955473421488075, -0.02309845494876471, 0.06325924320057072],
  [-0.0283697093338637, 1.0099953980813041, 0.021041441191917323],
  [0.012314014864481998, -0.020507649298898964, 1.330365926242124],
];
const xyzToLinearSrgb = [
  [3.2409699419045226, -1.537383177570094, -0.4986107602930034],
  [-0.9692436362808796, 1.8759675015077202, 0.04155505740717559],
  [0.05563007969699366, -0.20397695888897652, 1.0569715142428786],
];

function labToRgb(lightness, a, b) {
  const kappa = 24389 / 27, epsilon = 216 / 24389;
  const fy = (lightness + 16) / 116, fx = a / 500 + fy, fz = fy - b / 200;
  const xyz = [
    fx ** 3 > epsilon ? fx ** 3 : (116 * fx - 16) / kappa,
    lightness > kappa * epsilon ? fy ** 3 : lightness / kappa,
    fz ** 3 > epsilon ? fz ** 3 : (116 * fz - 16) / kappa,
  ].map((value, index) => value * [0.3457 / 0.3585, 1, (1 - 0.3457 - 0.3585) / 0.3585][index]);
  return multiply(xyzToLinearSrgb, multiply(d50ToD65, xyz)).map(gamma);
}

function oklabToRgb(lightness, a, b) {
  const lms = [
    lightness + 0.3963377774 * a + 0.2158037573 * b,
    lightness - 0.1055613458 * a - 0.0638541728 * b,
    lightness - 0.0894841775 * a - 1.291485548 * b,
  ].map((value) => value ** 3);
  return multiply([
    [4.0767416621, -3.3077115913, 0.2309699292],
    [-1.2684380046, 2.6097574011, -0.3413193965],
    [-0.0041960863, -0.7034186147, 1.707614701],
  ], lms).map(gamma);
}

const polar = (chroma, hue) => [chroma * Math.cos((hue * Math.PI) / 180), chroma * Math.sin((hue * Math.PI) / 180)];

// sRGB channels from 0 to 1 for a colour function, or null when it cannot be resolved statically.
function evaluate(name, inner) {
  let space = name;
  let text = inner;
  if (name === 'color') {
    const match = /^\s*([\w-]+)\s+([\s\S]*)$/.exec(inner);
    if (!match) return null;
    [, space, text] = match;
    space = `color-${space.toLowerCase()}`;
  }
  const values = numbers(text);
  if (!values || values.length < 3) return null;
  const [x, y, z] = values;
  switch (space) {
    case 'rgb': case 'rgba': return [x, y, z].map((value) => amount(value, 255) / 255);
    case 'hsl': case 'hsla': return hslToRgb(degrees(x), amount(y, 100) / 100, amount(z, 100) / 100);
    case 'hwb': return hwbToRgb(degrees(x), amount(y, 100) / 100, amount(z, 100) / 100);
    case 'lab': return labToRgb(amount(x, 100), amount(y, 125), amount(z, 125));
    case 'lch': return labToRgb(amount(x, 100), ...polar(amount(y, 150), degrees(z)));
    case 'oklab': return oklabToRgb(amount(x, 1), amount(y, 0.4), amount(z, 0.4));
    case 'oklch': return oklabToRgb(amount(x, 1), ...polar(amount(y, 0.4), degrees(z)));
    case 'color-srgb': return [x, y, z].map((value) => amount(value, 1));
    case 'color-srgb-linear': return [x, y, z].map((value) => gamma(amount(value, 1)));
    default: return null;
  }
}

const colourFunctions = new Set(['rgb', 'rgba', 'hsl', 'hsla', 'hwb', 'lab', 'lch', 'oklab', 'oklch', 'color']);

function closingParenthesis(text, open) {
  let depth = 0;
  for (let index = open; index < text.length; index += 1) {
    if (text[index] === '(') depth += 1;
    else if (text[index] === ')' && --depth === 0) return index;
  }
  return text.length;
}

function namedColourCounts(names, value, offset) {
  if (names !== 'in-functions') return names === 'all';
  const before = value.slice(0, offset);
  return before.split('(').length > before.split(')').length;
}

// Literal colours in a CSS value, with their offset in it and their sRGB value. A colour function that
// cannot be resolved (a var() argument, relative colour syntax…) is not one, but literals inside it are.
// A word may be a name (a font, an animation) as well as a colour: `names` says where a named colour counts,
// 'all' of the value, only 'in-functions' (color-mix(), gradients…) or 'none'.
export function* colourLiterals(value, { names = 'all' } = {}) {
  const token = /(?<![\w#-])#[0-9a-f]+(?![\w-])|(?<![\w-])([a-z][\w-]*)(\()?/gi;
  let match;
  while ((match = token.exec(value))) {
    const [text, word, call] = match;
    if (!word) {
      if (isHexColour(text)) yield { text, offset: match.index, rgb: hexToRgb(text) };
    } else if (call && colourFunctions.has(word.toLowerCase())) {
      const open = match.index + text.length - 1;
      const close = closingParenthesis(value, open);
      const channels = evaluate(word.toLowerCase(), value.slice(open + 1, close));
      if (channels) {
        yield { text: value.slice(match.index, close + 1), offset: match.index, rgb: channels.map(toByte) };
        token.lastIndex = close + 1;
      }
    } else if (!call && namedColours.has(word.toLowerCase()) && namedColourCounts(names, value, match.index)) {
      yield { text, offset: match.index, rgb: namedColours.get(word.toLowerCase()) };
    }
  }
}

// A computed colour as sRGB bytes and alpha, whatever notation Chromium serialises it in.
export function renderedColour(text) {
  const [literal] = colourLiterals(text, { names: 'none' });
  if (!literal || literal.text !== text.trim()) return null;
  const alpha = /^rgba\(.*,\s*([^,)]+)\)$/.exec(literal.text) ?? /\/\s*([^)]+)\)$/.exec(literal.text);
  const opacity = !alpha ? 1 : alpha[1].trim().endsWith('%') ? Number.parseFloat(alpha[1]) / 100 : Number(alpha[1]);
  return { rgb: literal.rgb, alpha: opacity };
}
