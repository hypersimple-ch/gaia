// Reads what the rendered design check compares: the component entries of the DESIGN.md front matter, each
// with the values its properties resolve to, and the CSS selectors that carry it on screen (`selecteurs`).
import { hexToRgb, isHexColour } from './colours.mjs';
import { DesignError, isTable } from './design.mjs';
import { pixels } from './lengths.mjs';

const fail = (message) => { throw new DesignError(message); };

// A component entry that no screen shows yet says so in `selecteurs`, instead of listing selectors.
const planned = 'prevue';

// The value of a property: a `{group.name}` reference to a token of the header, or a literal.
function tokenOf(tokens, group, value, where) {
  const reference = /^\{([\w-]+)\.([\w-]+)\}$/.exec(String(value).trim());
  if (!reference) return { token: null, value };
  const [, referenced, token] = reference;
  const found = isTable(tokens[referenced]) ? tokens[referenced][token] : undefined;
  if (referenced !== group || found === undefined) fail(`${where}, dans DESIGN.md : « ${value} » ne désigne aucun jeton de ${group}.`);
  return { token, value: found };
}

// Expected values keep the name of their token, to say what DESIGN.md expects in its own words.
const named = (token, text) => (token ? `${token} ${text}` : String(text));

function colour(tokens, value, where) {
  const { token, value: hex } = tokenOf(tokens, 'colors', value, where);
  if (typeof hex !== 'string' || !isHexColour(hex)) fail(`${where}, dans DESIGN.md, doit être une couleur en hexadécimal (#RRGGBB), reçu « ${hex} ».`);
  // The token is kept: nuit and nuit-doux stand for colours of the displayed espace.
  return { token, rgb: hexToRgb(hex), label: named(token, hex) };
}

function length(value, where) {
  const px = pixels(value);
  if (px === null) fail(`${where}, dans DESIGN.md, doit être une longueur en px ou rem, reçu « ${value} ».`);
  return px;
}

// A radius as CSS writes it, from one to four: top left, top right, bottom right, bottom left, each a token of
// rounded or a length. A circle is a radius whose corners are all the token cercle.
function radius(tokens, value, where) {
  const parts = String(value).trim().split(/\s+/);
  if (parts.length > 4) fail(`${where}, dans DESIGN.md, doit donner un à quatre rayons, reçu « ${value} ».`);
  const read = parts.map((part) => {
    const { token, value: text } = tokenOf(tokens, 'rounded', part, where);
    return { px: length(text, where), label: named(token, text), token };
  });
  const [topLeft, topRight = topLeft, bottomRight = topLeft, bottomLeft = topRight] = read;
  const corners = [topLeft, topRight, bottomRight, bottomLeft];
  return { corners, label: read.map((corner) => corner.label).join(' '), circle: corners.every(({ token }) => token === 'cercle') };
}

const dimension = (value, where) => ({ px: length(value, where), label: String(value) });

// A padding or a border width as CSS writes it, from one to four lengths: top, right, bottom, left.
function fourSides(value, where) {
  const parts = String(value).trim().split(/\s+/);
  if (parts.length > 4) fail(`${where}, dans DESIGN.md, doit donner une à quatre longueurs, reçu « ${value} ».`);
  const [top, right = top, bottom = top, left = right] = parts.map((part) => length(part, where));
  return { sides: [top, right, bottom, left], label: String(value) };
}

// A typography style, with its line height and letter spacing in pixels: a unitless line height and a
// letter spacing in em are multiples of the font size of the style.
function typography(tokens, value, where) {
  const { token, value: style } = tokenOf(tokens, 'typography', value, where);
  if (!token || !isTable(style)) fail(`${where}, dans DESIGN.md, doit désigner un style de typography, reçu « ${value} ».`);
  const at = `typography.${token}`;
  const expected = { token };
  if (style.fontFamily !== undefined) expected.fontFamily = String(style.fontFamily);
  if (style.fontSize !== undefined) expected.fontSize = length(style.fontSize, `${at}.fontSize`);
  if (style.fontWeight !== undefined) {
    expected.fontWeight = Number(style.fontWeight);
    if (!Number.isFinite(expected.fontWeight)) fail(`${at}.fontWeight, dans DESIGN.md, doit être un nombre, reçu « ${style.fontWeight} ».`);
  }
  const relative = (property, unit) => {
    const text = String(style[property]).trim();
    const factor = unit.exec(text);
    if (!factor) return { px: length(text, `${at}.${property}`), label: text };
    if (expected.fontSize === undefined) fail(`${at}.${property}, dans DESIGN.md, dépend de fontSize, qui manque à ce style.`);
    return { px: Number(factor[1]) * expected.fontSize, label: text };
  };
  if (style.lineHeight !== undefined) expected.lineHeight = relative('lineHeight', /^(\d*\.?\d+)$/);
  if (style.letterSpacing !== undefined) expected.letterSpacing = relative('letterSpacing', /^([+-]?\d*\.?\d+)em$/);
  return expected;
}

// The properties an entry may declare. Another property is not compared.
const readers = {
  backgroundColor: colour,
  textColor: colour,
  rounded: radius,
  typography,
  height: (_tokens, value, where) => dimension(value, where),
  minHeight: (_tokens, value, where) => dimension(value, where),
  size: (_tokens, value, where) => dimension(value, where),
  width: (_tokens, value, where) => dimension(value, where),
  padding: (_tokens, value, where) => fourSides(value, where),
  // Unknown to @google/design.md 0.5.0, which warns about them: these warnings are known (README).
  borderColor: colour,
  borderWidth: (_tokens, value, where) => fourSides(value, where),
};

function selectorsOf(name, value) {
  if (value === planned) return [];
  const valid = Array.isArray(value) && value.length > 0 && value.every((selector) => typeof selector === 'string' && selector.trim());
  if (!valid) fail(`selecteurs.${name}, dans DESIGN.md, doit être une liste de sélecteurs CSS, ou ${planned}.`);
  return value.map((selector) => selector.trim());
}

// What an entry expects, property by property.
function expectedOf(tokens, name, entry) {
  if (!isTable(entry)) fail(`components.${name}, dans DESIGN.md, doit être une table de propriétés.`);
  const expected = {};
  for (const [property, read] of Object.entries(readers)) {
    if (entry[property] !== undefined) expected[property] = read(tokens, entry[property], `components.${name}.${property}`);
  }
  return expected;
}

// The suffixes of the variants of an entry: `login-card-telephone` takes the place of `login-card` at a phone's
// width, `button-primary-survol` that of `button-primary` on a control under the pointer (#320), on the elements
// of its selectors.
const variantSuffixes = { phone: '-telephone', hover: '-survol' };
const variantWords = { phone: 'pour téléphone', hover: 'de survol' };
const suffixOf = (name) => Object.entries(variantSuffixes).find(([, suffix]) => name.endsWith(suffix));

// The component entries of a DESIGN.md header: for each, what it expects and where it shows, and its variants
// for a phone (`phone`) and under the pointer (`hover`): their name and what they expect, if it has them. A
// `selecteurs` key that does not cover exactly the component entries but their variants, which take the
// selectors of their entry, stops the check: an entry nobody linked to the screen would otherwise pass unseen.
export function readComponents({ tokens }) {
  const components = tokens.components ?? {};
  if (!isTable(components)) fail('components, dans DESIGN.md, doit être une table de fiches de composants.');
  const selecteurs = tokens.selecteurs ?? {};
  if (!isTable(selecteurs)) fail(`selecteurs, dans DESIGN.md, doit être une table fiche : liste de sélecteurs CSS, ou ${planned}.`);
  const variants = new Map();
  const variantNames = new Set();
  for (const name of Object.keys(components)) {
    const [kind, suffix] = suffixOf(name) ?? [];
    if (!kind) continue;
    const base = name.slice(0, -suffix.length);
    const words = variantWords[kind];
    if (suffixOf(base)) fail(`la fiche « ${name} » de DESIGN.md : une variante ${words} n’a pas elle-même de variante.`);
    if (!Object.hasOwn(components, base)) {
      fail(`la fiche « ${name} » de DESIGN.md est la variante ${words} de « ${base} », qui n’est pas une fiche de components.`);
    }
    if (Object.hasOwn(selecteurs, name)) {
      fail(`selecteurs, dans DESIGN.md, nomme « ${name} » : une variante ${words} prend les sélecteurs de sa fiche, « ${base} ».`);
    }
    variants.set(base, { ...variants.get(base), [kind]: name });
    variantNames.add(name);
  }
  for (const name of Object.keys(selecteurs)) {
    if (!Object.hasOwn(components, name)) fail(`selecteurs, dans DESIGN.md, nomme « ${name} », qui n’est pas une fiche de components.`);
  }
  return Object.entries(components).filter(([name]) => !variantNames.has(name)).map(([name, entry]) => {
    const expected = expectedOf(tokens, name, entry);
    if (!Object.hasOwn(selecteurs, name)) {
      fail(`la fiche « ${name} » de DESIGN.md manque à selecteurs : y donner sa liste de sélecteurs CSS, ou ${planned}.`);
    }
    const variant = (kind) => {
      const own = variants.get(name)?.[kind];
      return own ? { name: own, expected: expectedOf(tokens, own, components[own]) } : null;
    };
    return { name, planned: selecteurs[name] === planned, selectors: selectorsOf(name, selecteurs[name]), expected, phone: variant('phone'), hover: variant('hover') };
  });
}
