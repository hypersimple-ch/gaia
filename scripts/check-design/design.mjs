// Reads the DESIGN.md front matter, the only source of truth of the design checks: its header for both
// checks, then the allowed values and the exceptions of the source check.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LineCounter, parseDocument } from 'yaml';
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
  // The DESIGN.md line of a value of the header, given by its path (['exceptions', 0, 'valeurs', 1]).
  const lineOf = (path) => {
    const node = document.getIn(path, true);
    return node?.range ? lineCounter.linePos(node.range[0]).line : 1;
  };
  return { tokens, lineOf };
}

// Sanctioned deviations live in DESIGN.md only, so that each one passes through the design owner: an
// exception exempts its values in its file from every rule. No comment in the source silences a finding.
function readExceptions(tokens, lineOf) {
  const list = tokens.exceptions ?? [];
  if (!Array.isArray(list)) fail('exceptions, dans DESIGN.md, doit être une liste d’entrées avec fichier, valeurs et raison.');
  return list.map((entry, position) => {
    const where = `exception n° ${position + 1} de DESIGN.md`;
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) fail(`${where} : une entrée avec fichier, valeurs et raison est attendue.`);
    if (typeof entry.fichier !== 'string' || !entry.fichier.trim()) fail(`${where} : fichier doit donner le chemin d’un fichier.`);
    const { valeurs } = entry;
    if (!Array.isArray(valeurs) || valeurs.length === 0 || valeurs.some((value) => !['string', 'number'].includes(typeof value))) {
      fail(`${where} : valeurs doit être une liste non vide des valeurs exemptées.`);
    }
    if (typeof entry.raison !== 'string' || !entry.raison.trim()) fail(`${where} : raison doit dire pourquoi l’écart est admis.`);
    return {
      // Paths are relative to the root, with forward slashes, as findings name their files.
      file: entry.fichier.trim().replaceAll('\\', '/').replace(/^(?:\.\/)+/, ''),
      values: valeurs.map((value, index) => ({ text: String(value), line: lineOf(['exceptions', position, 'valeurs', index]) })),
    };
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

// Length tokens, given as [path in DESIGN.md, name, value]: rounded, or each typography style's fontSize.
function lengthTokens(entries) {
  return entries.map(([path, name, value]) => {
    const px = pixels(value);
    if (px === null) fail(`${path}, dans DESIGN.md, doit être une longueur en px ou rem, reçu « ${value} ».`);
    return { name, value: String(value), px };
  });
}

// The allowed values: the palette, the radii, the font sizes and the exceptions.
export function readDesign(root) {
  const { tokens, lineOf } = readHeader(root);
  const typography = Object.entries(tokens.typography ?? {}).filter(([, style]) => style?.fontSize !== undefined);
  return {
    colours: palette(tokens),
    radii: lengthTokens(Object.entries(tokens.rounded ?? {}).map(([name, value]) => [`rounded.${name}`, name, value])),
    fontSizes: lengthTokens(typography.map(([name, style]) => [`typography.${name}.fontSize`, name, style.fontSize])),
    exceptions: readExceptions(tokens, lineOf),
  };
}
