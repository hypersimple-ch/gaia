// Reads the DESIGN.md front matter, the only source of truth of the design checks: its header for both
// checks, then the allowed values and the exceptions of the source check.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isMap, LineCounter, parseDocument } from 'yaml';
import { hexToRgb, isHexColour } from './colours.mjs';
import { pixels } from './lengths.mjs';

// A DESIGN.md that cannot be read: the check stops in every mode rather than pass silently.
export class DesignError extends Error {}
const fail = (message) => { throw new DesignError(message); };

// The DESIGN.md front matter of a checkout: its keys, and the DESIGN.md line of each of its values.
export function readHeader(root) {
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

// The rules the rendered check applies to the elements of a page: those a selector exception can name.
export const screenRules = [
  'fond', 'texte', 'rayon', 'angle-continu', 'typographie', 'hauteur', 'hauteur-min', 'dimensions', 'largeur', 'marge-interne', 'contour',
  'contour-epaisseur', 'apparence', 'sans-fiche', 'contraste-texte', 'contraste-controle', 'contraste-selection', 'contraste-focus',
  'focus-coupe', 'focus-navigateur', 'distinction-destructive', 'distinction-desactive', 'erreur-sans-phrase', 'debordement',
  'texte-coupe', 'contenu-etire', 'couleurs-forcees', 'pictogramme-ligne', 'pictogramme-taille', 'logo-contraste', 'logo-proportions', 'logo-place',
  'logo-echec', 'mouvement-reduit',
];

// Sanctioned deviations live in DESIGN.md only, so that each one passes through the design owner. A file
// exception exempts its values in its file from every rule of the source check; a selector exception exempts
// the elements it matches from every rule of the rendered check, or from the one rule it names (`regle`). No
// comment in the source silences a finding. Both checks read the whole list, so that a malformed entry stops
// either of them.
const shape = 'fichier et valeurs, ou selecteur (et regle), avec raison';
export function readExceptions({ tokens, lineOf }) {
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
export function readNuances({ tokens }) {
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
// A YAML table: keys and values, not a list nor a single value.
export const isTable = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const timingFunction = /^(linear|ease|ease-in|ease-out|ease-in-out|steps\(.+\)|cubic-bezier\(.+\))$/;
export function readMotion({ tokens }) {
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

// The allowed values: the palette, the radii, the font sizes, the motion list and the file exceptions.
export function readDesign(root) {
  const header = readHeader(root);
  const { tokens } = header;
  const typography = Object.entries(tokens.typography ?? {}).filter(([, style]) => style?.fontSize !== undefined);
  return {
    colours: palette(tokens),
    radii: lengthTokens(Object.entries(tokens.rounded ?? {}).map(([name, value]) => [`rounded.${name}`, name, value])),
    fontSizes: lengthTokens(typography.map(([name, style]) => [`typography.${name}.fontSize`, name, style.fontSize])),
    motion: readMotion(header),
    exceptions: readExceptions(header).files,
  };
}
