// Reads the DESIGN.md front matter, the only source of truth of the design checks: its header for both
// checks, the allowed values and exceptions of the source check, the component entries of the rendered
// check, the declarative rendered rule registry, and the shared component property descriptors.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isMap, LineCounter, parseDocument } from 'yaml';
import { hexToRgb, isHexColour, rgbToHex } from './colours.mjs';
import { pixels } from './lengths.mjs';

// A DESIGN.md that cannot be read: the check stops in every mode rather than pass silently.
export class DesignError extends Error {}
const fail = (message) => { throw new DesignError(message); };

// A YAML table: keys and values, not a list nor a single value.
const isTable = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// Declarative registry of every rule the rendered check applies to page elements (those a selector exception
// can name). `shape`, `focus`, and `logo` derive the specialised subsets used by page.mjs, contrast.mjs, and
// ratchet.mjs from this single source.
export const ruleRegistry = {
  fond: {},
  texte: {},
  rayon: { shape: true },
  'angle-continu': { shape: true },
  typographie: { shape: true },
  hauteur: { shape: true },
  'hauteur-min': { shape: true },
  dimensions: { shape: true },
  largeur: { shape: true },
  'marge-interne': { shape: true },
  contour: {},
  'contour-epaisseur': {},
  apparence: {},
  'sans-fiche': {},
  'contraste-texte': {},
  'contraste-controle': {},
  'contraste-selection': {},
  'contraste-focus': { focus: true },
  'focus-coupe': { focus: true },
  'focus-navigateur': { focus: true },
  'distinction-destructive': {},
  'distinction-desactive': {},
  'erreur-sans-phrase': {},
  debordement: {},
  'texte-coupe': {},
  'contenu-etire': {},
  'couleurs-forcees': {},
  'pictogramme-ligne': {},
  'pictogramme-taille': {},
  'logo-contraste': { logo: true },
  'logo-proportions': { logo: true },
  'logo-place': { logo: true },
  'logo-echec': { logo: true },
  'mouvement-reduit': {},
};

export const screenRules = Object.keys(ruleRegistry);
export const shapeRules = new Set(Object.entries(ruleRegistry).filter(([, meta]) => meta.shape).map(([rule]) => rule));
export const focusRules = Object.entries(ruleRegistry).filter(([, meta]) => meta.focus).map(([rule]) => rule);
export const ofLogo = (rule) => Boolean(ruleRegistry[rule]?.logo);

// The DESIGN.md front matter of a checkout: its keys, and the DESIGN.md line of each of its values.
function readHeader(root) {
  let text;
  try { text = readFileSync(join(root, 'DESIGN.md'), 'utf8'); }
  catch (error) {
    if (error.code === 'ENOENT') fail(`DESIGN.md introuvable dans ${root}.`);
    throw error;
  }
  const header = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  if (!header) fail('DESIGN.md doit commencer par un en-tête YAML entre deux lignes « --- ».');
  // The leading newline stands for the opening « --- », so lines match DESIGN.md.
  const lineCounter = new LineCounter();
  const document = parseDocument(`\n${header[1]}`, { lineCounter });
  if (document.errors.length) fail(`en-tête YAML de DESIGN.md illisible : ${document.errors[0].message}`);
  const tokens = document.toJS();
  if (tokens === null || typeof tokens !== 'object' || Array.isArray(tokens)) {
    fail('l’en-tête YAML de DESIGN.md doit être une table de clés (colors, rounded, typography…).');
  }
  // The DESIGN.md line of a value of the header, given by its path (['exceptions', 0, 'valeurs', 1]). A value
  // of a table is found on the line of its key, where a list written below its key still reads.
  const lineOf = (path) => {
    const parent = document.getIn(path.slice(0, -1), true);
    const pair = isMap(parent) ? parent.items.find((item) => item.key?.value === path.at(-1)) : undefined;
    const node = pair?.key ?? document.getIn(path, true);
    return node?.range ? lineCounter.linePos(node.range[0]).line : 1;
  };
  return { tokens, lineOf };
}

// Sanctioned deviations live in DESIGN.md only, so that each one passes through the design owner. A file
// exception exempts its values in its file from every rule of the source check; a selector exception exempts
// the elements it matches from every rule of the rendered check, or from the one rule it names (`regle`). No
// comment in the source silences a finding. Both checks read the whole list, so that a malformed entry stops
// either of them.
const shape = 'fichier et valeurs, ou selecteur (et regle), avec raison';
function readExceptions({ tokens, lineOf }) {
  const list = tokens.exceptions ?? [];
  if (!Array.isArray(list)) fail(`exceptions, dans DESIGN.md, doit être une liste d’entrées (${shape}).`);
  const files = [];
  const selectors = [];
  for (const [position, entry] of list.entries()) {
    const where = `exception n° ${position + 1} de DESIGN.md`;
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) fail(`${where} : une entrée est attendue (${shape}).`);
    const byFile = entry.fichier !== undefined;
    const bySelector = entry.selecteur !== undefined;
    if (byFile && bySelector) fail(`${where} : fichier ou selecteur, pas les deux.`);
    if (!byFile && !bySelector) fail(`${where} : fichier (avec valeurs) ou selecteur est attendu.`);
    if (typeof entry.raison !== 'string' || !entry.raison.trim()) fail(`${where} : raison doit dire pourquoi l’écart est admis.`);
    if (bySelector) {
      if (typeof entry.selecteur !== 'string' || !entry.selecteur.trim()) fail(`${where} : selecteur doit donner un sélecteur CSS.`);
      if (entry.valeurs !== undefined) fail(`${where} : valeurs ne s’emploie qu’avec fichier ; un selecteur exempte les éléments qu’il désigne de toutes les règles.`);
      if (entry.regle !== undefined && !screenRules.includes(entry.regle)) {
        fail(`${where} : regle doit nommer une seule règle de la vérification à l’écran (${screenRules.join(', ')}), reçu « ${entry.regle} ».`);
      }
      selectors.push({ selector: entry.selecteur.trim(), rule: entry.regle ?? null, line: lineOf(['exceptions', position, 'selecteur']) });
      continue;
    }
    if (entry.regle !== undefined) fail(`${where} : regle ne s’emploie qu’avec selecteur ; une exception par fichier exempte ses valeurs de toutes les règles.`);
    if (typeof entry.fichier !== 'string' || !entry.fichier.trim()) fail(`${where} : fichier doit donner le chemin d’un fichier.`);
    const { valeurs } = entry;
    if (!Array.isArray(valeurs) || valeurs.length === 0 || valeurs.some((value) => !['string', 'number'].includes(typeof value))) {
      fail(`${where} : valeurs doit être une liste non vide des valeurs exemptées.`);
    }
    files.push({
      // Paths are relative to the root, with forward slashes, as findings name their files.
      file: entry.fichier.trim().replaceAll('\\', '/').replace(/^(?:\.\/)+/, ''),
      values: valeurs.map((value, index) => ({ text: String(value), line: lineOf(['exceptions', position, 'valeurs', index]) })),
    });
  }
  return { files, selectors };
}

// Lenient view of exceptions for diff reporting (ratchet.mjs), read as written without failing on malformed entries.
function rawExceptionEntries(tokens) {
  const list = Array.isArray(tokens.exceptions) ? tokens.exceptions : [];
  return list.flatMap((entry) => {
    if (entry === null || typeof entry !== 'object') return [{ what: JSON.stringify(entry), reason: '' }];
    const reason = String(entry.raison ?? '').trim();
    if (entry.selecteur !== undefined) return [{ selector: true, what: String(entry.selecteur).trim(), reason }];
    return [entry.valeurs].flat().map((value) => ({ what: `${entry.fichier} · ${value}`, reason }));
  });
}

// Values are compared as written, ignoring letter case and spacing: a colour is exempted in the notation
// the code uses.
const normalised = (value) => String(value).trim().replace(/\s+/g, ' ').toLowerCase();
const sameValue = (a, b) => normalised(a) === normalised(b);

// Drops the findings an exception covers, and reports each exception value that covers nothing, so that the
// list stays honest.
export function applyExceptions(findings, exceptions) {
  const used = new Set();
  const kept = findings.filter((finding) => {
    const covering = exceptions.filter((exception) => exception.file === finding.file)
      .flatMap((exception) => exception.values)
      .find((value) => sameValue(value.text, finding.value));
    if (covering) used.add(covering);
    return !covering;
  });
  const stale = exceptions.flatMap((exception) => exception.values.filter((value) => !used.has(value)).map((value) => ({
    file: 'DESIGN.md',
    line: value.line,
    rule: 'exception',
    value: value.text,
    message: `exception sans effet : « ${value.text} » ne couvre aucun écart dans ${exception.file} ; à retirer de DESIGN.md, ou à corriger.`,
  })));
  return [...kept, ...stale];
}

function palette(tokens) {
  const colors = tokens.colors ?? {};
  if (typeof colors !== 'object' || Array.isArray(colors)) fail('colors, dans DESIGN.md, doit être une table nom : couleur.');
  return Object.entries(colors).map(([name, value]) => {
    if (typeof value !== 'string' || !isHexColour(value)) {
      fail(`la couleur ${name} de DESIGN.md doit s’écrire en hexadécimal (#RRGGBB), reçu « ${value} ».`);
    }
    return { name, value, rgb: hexToRgb(value) };
  });
}

// The nuances de marque: the palette colours that follow the hue of the couleur primaire of the displayed
// espace, each at its own lightness (`nuances`, a list of names of `colors`). nuit-doux is one, listed or
// not; nuit is the couleur primaire itself. A malformed list stops the check, as an unreadable header does.
function readNuances({ tokens }) {
  const list = tokens.nuances ?? [];
  const colors = isTable(tokens.colors) ? tokens.colors : {};
  if (!Array.isArray(list)) fail('nuances, dans DESIGN.md, doit être une liste de noms de couleurs de colors.');
  for (const name of list) {
    if (typeof name !== 'string' || name === 'nuit' || typeof colors[name] !== 'string' || !isHexColour(colors[name])) {
      fail(`nuances, dans DESIGN.md : « ${name} » doit être une couleur de colors écrite en hexadécimal, autre que nuit.`);
    }
  }
  return [...new Set(['nuit-doux', ...list])];
}

// Length tokens, given as [path in DESIGN.md, name, value]: rounded, or each typography style's fontSize.
function lengthTokens(entries) {
  return entries.map(([path, name, value]) => {
    const px = pixels(value);
    if (px === null) fail(`${path}, dans DESIGN.md, doit être une longueur en px ou rem, reçu « ${value} ».`);
    return { name, value: String(value), px };
  });
}

// The motion list, as @google/design.md 0.5.0 writes and validates it: a name for each movement, with its
// duration, its delay (0ms when it has none) and its timing function. Durations are in ms only, and the
// timing functions are those the Google checker knows. A malformed list stops the check, as an unreadable
// header does: a movement nobody can read would otherwise pass unchecked.
const motionProperties = ['duration', 'delay', 'timingFunction'];
const duration = /^\d+(\.\d+)?ms$/;
const timingFunction = /^(linear|ease|ease-in|ease-out|ease-in-out|steps\(.+\)|cubic-bezier\(.+\))$/;
function readMotion({ tokens }) {
  const motion = tokens.motion ?? {};
  if (!isTable(motion)) fail('motion, dans DESIGN.md, doit être une table nom : { duration, delay, timingFunction }.');
  return Object.entries(motion).map(([name, entry]) => {
    const at = `motion.${name}`;
    if (!isTable(entry)) fail(`${at}, dans DESIGN.md, doit être une table { duration, delay, timingFunction }.`);
    for (const property of Object.keys(entry)) {
      if (!motionProperties.includes(property)) fail(`${at}.${property}, dans DESIGN.md, n’est pas une propriété de mouvement (${motionProperties.join(', ')}).`);
    }
    const time = (property, value) => {
      if (value === undefined) fail(`${at}.${property} manque, dans DESIGN.md : une durée en ms est attendue (100ms, par exemple).`);
      if (!duration.test(String(value))) fail(`${at}.${property}, dans DESIGN.md, doit être une durée en ms (100ms, par exemple), reçu « ${value} ».`);
      return Number.parseFloat(value);
    };
    if (entry.timingFunction === undefined) fail(`${at}.timingFunction manque, dans DESIGN.md : une courbe CSS est attendue (ease-out, cubic-bezier(…)…).`);
    const curve = String(entry.timingFunction).trim();
    if (!timingFunction.test(curve)) {
      fail(`${at}.timingFunction, dans DESIGN.md, doit être linear, ease, ease-in, ease-out, ease-in-out, steps(…) ou cubic-bezier(…), reçu « ${entry.timingFunction} ».`);
    }
    return { name, duration: time('duration', entry.duration), delay: time('delay', entry.delay ?? '0ms'), timingFunction: curve };
  });
}

// --- Component entries & shared property descriptors --------------------------------------------------------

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

// Shared descriptor table for every component property compared by the rendered check and drawn by the
// verification page. Adding or renaming a property here propagates to design.mjs, page.mjs, and verification.mjs.
export const componentProperties = {
  backgroundColor: {
    read: colour,
    label: 'fond',
    mockup: 'background',
    entryStyle: (value) => ({ background: rgbToHex(value.rgb) }),
    foundStyle: (found) => {
      // « transparent, sur #F1F4F8 » shows the surface behind.
      const foundColour = [...found.matchAll(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi)].at(-1)?.[0];
      return { background: foundColour ?? (found.startsWith('transparent') ? 'transparent' : found) };
    },
  },
  textColor: {
    read: colour,
    label: 'couleur du texte',
    mockup: 'color',
    entryStyle: (value) => ({ color: rgbToHex(value.rgb) }),
    foundStyle: (found) => ({ color: found }),
  },
  rounded: {
    read: radius,
    label: 'rayon',
    mockup: 'radius',
    entryStyle: (value) => {
      // One radius when the four corners share it, each corner in the order of CSS otherwise.
      const corners = value.corners.map(({ px }) => `${px}px`);
      return { 'border-radius': new Set(corners).size === 1 ? corners[0] : corners.join(' ') };
    },
    foundStyle: (found) => ({ 'border-radius': found }),
  },
  typography: {
    read: typography,
    subproperties: [
      { label: 'police', mockup: 'fontFamily', css: 'font-family', format: (t) => t.fontFamily },
      { label: 'taille du texte', mockup: 'fontSize', css: 'font-size', format: (t) => (t.fontSize !== undefined ? `${t.fontSize}px` : undefined) },
      { label: 'graisse', mockup: 'fontWeight', css: 'font-weight', format: (t) => (t.fontWeight !== undefined ? String(t.fontWeight) : undefined) },
      { label: 'interligne', mockup: 'lineHeight', css: 'line-height', format: (t) => (t.lineHeight ? `${t.lineHeight.px}px` : undefined) },
      { label: 'interlettrage', mockup: 'letterSpacing', css: 'letter-spacing', format: (t) => (t.letterSpacing ? `${t.letterSpacing.px}px` : undefined) },
    ],
    entryStyle: (value) => {
      const style = {};
      if (value.fontFamily) style['font-family'] = value.fontFamily;
      if (value.fontSize !== undefined) style['font-size'] = `${value.fontSize}px`;
      if (value.fontWeight !== undefined) style['font-weight'] = String(value.fontWeight);
      if (value.lineHeight) style['line-height'] = `${value.lineHeight.px}px`;
      if (value.letterSpacing) style['letter-spacing'] = `${value.letterSpacing.px}px`;
      return style;
    },
  },
  height: {
    read: (_tokens, value, where) => dimension(value, where),
    label: 'hauteur',
    mockup: 'height',
    entryStyle: (value) => ({ height: `${value.px}px` }),
    foundStyle: (found) => ({ height: found }),
  },
  minHeight: {
    read: (_tokens, value, where) => dimension(value, where),
    label: 'hauteur minimale',
    mockup: 'minHeight',
    entryStyle: (value) => ({ 'min-height': `${value.px}px` }),
    foundStyle: (found) => ({ 'min-height': found }),
  },
  size: {
    read: (_tokens, value, where) => dimension(value, where),
    label: 'largeur × hauteur',
    entryStyle: (value) => ({ width: `${value.px}px`, height: `${value.px}px` }),
    foundStyle: (found) => {
      const [width, height] = found.split(' × ');
      return height ? { width, height } : null;
    },
  },
  width: {
    read: (_tokens, value, where) => dimension(value, where),
    label: 'largeur',
    mockup: 'width',
    entryStyle: (value) => ({ width: `${value.px}px` }),
    foundStyle: (found) => ({ width: found }),
  },
  padding: {
    read: (_tokens, value, where) => fourSides(value, where),
    label: 'marge intérieure',
    mockup: 'padding',
    entryStyle: (value) => ({ padding: value.sides.map((side) => `${side}px`).join(' ') }),
    foundStyle: (found) => ({ padding: found }),
  },
  // Unknown to @google/design.md 0.5.0, which warns about them: these warnings are known (README).
  borderColor: {
    read: colour,
    label: 'couleur du contour',
    mockup: 'borderColor',
    entryStyle: (value) => ({ 'border-color': rgbToHex(value.rgb) }),
    foundStyle: (found) => (found === 'aucun contour' ? { 'border-color': 'transparent' } : { 'border-color': found }),
  },
  borderWidth: {
    read: (_tokens, value, where) => fourSides(value, where),
    label: 'épaisseur du contour',
    mockup: 'borderWidth',
    entryStyle: (value) => ({ 'border-width': value.sides.map((side) => `${side}px`).join(' ') }),
    foundStyle: (found) => ({ 'border-width': found }),
  },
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
  for (const [property, { read }] of Object.entries(componentProperties)) {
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
function readComponents({ tokens }) {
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

// Parses a DESIGN.md header ({ tokens, lineOf }) into the complete design specification.
// Callers never inspect raw header.tokens directly.
export function parseDesign({ tokens, lineOf = () => 1 }) {
  const header = { tokens, lineOf };
  const colours = palette(tokens);
  const colors = Object.fromEntries(colours.map(({ name, value }) => [name, value]));
  const typography = Object.entries(tokens.typography ?? {}).filter(([, style]) => style?.fontSize !== undefined);
  return {
    colours,
    colors,
    colorHex: (name) => colors[name],
    radii: lengthTokens(Object.entries(tokens.rounded ?? {}).map(([name, value]) => [`rounded.${name}`, name, value])),
    fontSizes: lengthTokens(typography.map(([name, style]) => [`typography.${name}.fontSize`, name, style.fontSize])),
    motion: readMotion(header),
    exceptions: readExceptions(header),
    exceptionEntries: rawExceptionEntries(tokens),
    nuances: readNuances(header),
    components: readComponents(header),
    lineOf,
  };
}

// Reads and parses DESIGN.md from a checkout root.
export function loadDesign(root) {
  return parseDesign(readHeader(root));
}

// Leniently reads raw exception entries from DESIGN.md for diff reporting even when other sections are invalid.
export function loadExceptionEntries(root) {
  return rawExceptionEntries(readHeader(root).tokens);
}
