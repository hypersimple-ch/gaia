// Design check: reports interface code that drifts from DESIGN.md.
// Usage: pnpm check:design [--strict] [root]
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LineCounter, parseDocument } from 'yaml';
import { colourLiterals, hexToRgb, isHexColour } from './check-design/colours.mjs';
import { isLength, lengthLiterals, pixels } from './check-design/lengths.mjs';
import { arbitraryValues } from './check-design/tailwind.mjs';
import { componentStyle } from './check-design/tsx.mjs';

// Interface source the check reads, relative to the inspected root.
const sources = [
  { directory: 'packages/ui', shared: true },
  { directory: 'apps/web', shared: false },
  { directory: 'apps/provider', shared: false },
];

// Dependencies, build output and tests are not shipped interface code. A test folder counts only at
// the root of a package: deeper, a folder named « test » can be a Next.js route.
const skippedEverywhere = new Set(['node_modules', '.next', 'dist', '__tests__']);
const skippedAtPackageRoot = new Set(['test', 'tests']);
const isInterfaceFile = (name) => /\.(css|tsx)$/.test(name) && !/\.(test|spec)\.[^.]+$/.test(name);

function* interfaceFiles(root, directory, atPackageRoot = true) {
  let entries;
  try { entries = readdirSync(join(root, directory), { withFileTypes: true }); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      const skipped = skippedEverywhere.has(entry.name) || (atPackageRoot && skippedAtPackageRoot.has(entry.name));
      if (!skipped) yield* interfaceFiles(root, path, false);
    } else if (entry.isFile() && isInterfaceFile(entry.name)) yield path;
  }
}

const lineAt = (text, index) => text.slice(0, index).split('\n').length;

// Every component goes through @gaia/ui: only the shared UI package may use React Aria directly.
function importRule({ text, shared }) {
  if (shared) return [];
  const findings = [];
  // Static, type-only and re-exported (`… from '…'`), bare `import '…'`, `import('…')` and `require('…')`,
  // subpaths included. A string that merely names the package is not an import.
  const pattern = /\b(?:(?:import|export)\b[^'";]*?\bfrom|import|(?:import|require)\s*\()\s*['"](react-aria-components(?:\/[^'"]*)?)['"]/g;
  for (const match of text.matchAll(pattern)) {
    findings.push({
      line: lineAt(text, match.index),
      rule: 'import',
      value: match[1],
      message: `import direct de « ${match[1]} » ; autorisé : les composants de @gaia/ui.`,
    });
  }
  return findings;
}

// Comments, strings and url() contents are not style: they are blanked out, keeping offsets and lines.
const blank = (match) => match.replace(/[^\n]/g, ' ');
const cssNoise = /\/\*[\s\S]*?\*\/|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|(?<=\burl\()[^)]*/gi;

// Each `property: value` of a stylesheet, with the offset of its value in the text.
function* cssDeclarations(text) {
  const source = text.replace(cssNoise, blank);
  for (const match of source.matchAll(/([\w-]+)\s*:([^;{}]*)(?=[;}])/g)) {
    yield { property: match[1].toLowerCase(), value: match[2], index: match.index + match[0].length - match[2].length };
  }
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

// One step of tolerance absorbs rounding when another notation is converted to sRGB.
const sameRgb = (a, b) => a.every((channel, index) => Math.abs(channel - b[index]) <= 1);
const distance = (a, b) => Math.hypot(...a.map((channel, index) => channel - b[index]));

// Where a word can be a colour name. Elsewhere (fonts, animations, grid areas…) it is a name. A custom
// property may hold either: a word alone, or inside a function such as color-mix(), is a colour.
const colourProperties = /color|background|border|outline|fill|stroke|shadow|caret|column-rule|text-decoration|text-emphasis|filter/;
function namedColoursIn(property, value) {
  if (property.startsWith('--')) return /^\s*[a-z]+\s*$/i.test(value) ? 'all' : 'in-functions';
  return colourProperties.test(property) ? 'all' : 'none';
}

// nuit is Gaia's default accent, which the apparence de l'espace replaces with the client's colour. Written
// literally, it stays nuit for every client while looking right on Gaia's own theme. Its only place is the
// direct fallback of the accent theme property, for an espace without its own colour. The names mirror the
// nuit colour of DESIGN.md and the accent property of packages/ui/src/theme.ts.
const accent = { colour: 'nuit', property: '--gaia-accent' };
const accentFallback = new RegExp(`var\\(\\s*${accent.property}\\s*,\\s*$`);
// `valuePrefix` is the text of the value that precedes the colour.
const isLiteralAccent = (colour, valuePrefix) => colour?.name === accent.colour && !accentFallback.test(valuePrefix);

// The finding for a literal colour, if any.
function colourFinding(literal, valuePrefix, colours) {
  const match = colours.find((colour) => sameRgb(colour.rgb, literal.rgb));
  if (isLiteralAccent(match, valuePrefix)) {
    return {
      rule: 'accent',
      value: literal.text,
      message: `nuit écrit en dur « ${literal.text} » : il resterait nuit pour chaque client ; autorisé : var(${accent.property}), la couleur de l’apparence de l’espace (nuit seulement comme sa valeur de secours), ou une exception dans DESIGN.md.`,
    };
  }
  if (match) return null;
  const nearest = colours.toSorted((a, b) => distance(a.rgb, literal.rgb) - distance(b.rgb, literal.rgb))[0];
  const throughAccent = isLiteralAccent(nearest, valuePrefix) ? `, par var(${accent.property})` : '';
  const hint = nearest ? ` (la plus proche : ${nearest.name} ${nearest.value}${throughAccent})` : '';
  return {
    rule: 'couleur',
    value: literal.text,
    message: `couleur hors palette « ${literal.text} » ; autorisé : une couleur de colors dans DESIGN.md, avec ou sans transparence${hint}.`,
  };
}

// Every literal colour of a stylesheet, or of a component's style, belongs to the DESIGN.md palette.
function colourRule({ text, component, design: { colours } }) {
  const findings = [];
  const declarations = component ? component.values : cssDeclarations(text);
  for (const { property, value, index } of declarations) {
    const names = namedColoursIn(property, value);
    for (const literal of colourLiterals(value, { names })) {
      const finding = colourFinding(literal, value.slice(0, literal.offset), colours);
      if (finding) findings.push({ line: lineAt(text, index + literal.offset), ...finding });
    }
  }
  return findings;
}

// The custom properties of the apparence de l'espace theme, as packages/ui/src/theme.ts computes them from
// the client's colour.
const themeProperties = new Set(['--gaia-accent', '--gaia-accent-text', '--gaia-primary-hover', '--gaia-primary-border',
  '--gaia-gradient-top', '--gaia-panel-shadow', '--auth-neutral-surface', '--auth-modifier-text']);

// Styling belongs to CSS and @gaia/ui. A component may only pass the theme of the apparence de l'espace,
// computed (`style={theme}`) or spread and completed with theme properties.
function inlineStyleRule({ text, component }) {
  if (!component) return [];
  return component.objects
    .filter(({ entries }) => entries.some((entry) => !entry.spread && !themeProperties.has(entry.key)))
    .map(({ index }) => ({
      line: lineAt(text, index),
      rule: 'style',
      value: 'style={{…}}',
      message: 'objet de style écrit dans le composant ; autorisé : une classe CSS ou un composant de @gaia/ui, et le thème de l’apparence de l’espace (style={theme}).',
    }));
}

// The values of a DESIGN.md token group as lengths, e.g. rounded or each typography style's fontSize.
function lengthTokens(group, entries, key = '') {
  return entries.map(([name, value]) => {
    const px = pixels(value);
    if (px === null) fail(`${group}.${name}${key}, dans DESIGN.md, doit être une longueur en px ou rem, reçu « ${value} ».`);
    return { name, value: String(value), px };
  });
}

const sameLength = (tokens, px) => tokens.some((token) => Math.abs(token.px - px) < 0.01);
const nearestLength = (tokens, px) => tokens.toSorted((a, b) => Math.abs(a.px - px) - Math.abs(b.px - px))[0];
const isRadiusProperty = (property) => /^(?:-[a-z]+-)?border(?:-[a-z]+)*-radius$/.test(property) || (property.startsWith('--') && property.includes('radius'));

const lengthHint = (tokens, px, article) => {
  const nearest = nearestLength(tokens, px);
  return nearest ? ` (${article} plus proche : ${nearest.name} ${nearest.value})` : '';
};

// The finding for a radius, if any. 0 and 50% need no token; another percentage is reported; a length that
// depends on rendering (em…) is not.
function radiusFinding(literal, radii) {
  if (Number.parseFloat(literal.text) === 0 || literal.text === '50%') return null;
  const percent = literal.text.endsWith('%');
  const px = percent ? null : pixels(literal.text);
  if (!percent && (px === null || sameLength(radii, px))) return null;
  return {
    rule: 'rayon',
    value: literal.text,
    message: `rayon hors de rounded « ${literal.text} » ; autorisé : un rayon de rounded dans DESIGN.md, 0 ou 50 %${percent ? '' : lengthHint(radii, px, 'le')}.`,
  };
}

// The finding for a font size, if any. A size relative to the parent (em, %) depends on rendering.
function fontSizeFinding(literal, fontSizes) {
  const px = pixels(literal.text);
  // 0 hides a text rather than sizing it.
  if (px === null || px === 0 || sameLength(fontSizes, px)) return null;
  return {
    rule: 'taille',
    value: literal.text,
    message: `taille de texte hors de l’échelle « ${literal.text} » ; autorisé : une taille (fontSize) d’un style de typography dans DESIGN.md${lengthHint(fontSizes, px, 'la')}.`,
  };
}

// Findings for the lengths of a stylesheet's declarations: `lengthsOf` picks the lengths a declaration
// holds for the rule, `judge` gives the finding for one of them. Calculations are not read; var() fallbacks are.
function lengthRule(text, lengthsOf, judge) {
  const findings = [];
  for (const declaration of cssDeclarations(text)) {
    for (const literal of lengthsOf(declaration)) {
      const finding = judge(literal);
      if (finding) findings.push({ line: lineAt(text, declaration.index + literal.offset), ...finding });
    }
  }
  return findings;
}

// Every radius belongs to rounded, its fallbacks included; a var() reference is checked where its property
// is defined.
function radiusRule({ text, path, design: { radii } }) {
  if (!path.endsWith('.css')) return [];
  return lengthRule(text, ({ property, value }) => (isRadiusProperty(property) ? lengthLiterals(value) : []),
    (literal) => radiusFinding(literal, radii));
}

// Every font size belongs to the typography ramp, in font-size as in the font shorthand, where the size is
// the first length (a weight has no unit, an oblique angle is not a length).
function fontSizeRule({ text, path, design: { fontSizes } }) {
  if (!path.endsWith('.css')) return [];
  const sizesOf = ({ property, value }) => {
    if (property === 'font-size') return lengthLiterals(value);
    if (property === 'font') return [...lengthLiterals(value)].filter((literal) => isLength(literal.text)).slice(0, 1);
    return [];
  };
  return lengthRule(text, sizesOf, (literal) => fontSizeFinding(literal, fontSizes));
}

// A shadow is accepted only as none, or as a CSS-wide keyword (inherit…), which writes no shadow.
const noShadow = /^\s*(?:none|inherit|initial|unset|revert|revert-layer)\s*(?:!important\s*)?$/i;
const isShadowProperty = (property) => /^(?:-[a-z]+-)?(?:box|text)-shadow$/.test(property);
const isFilterProperty = (property) => /^(?:-[a-z]+-)?(?:backdrop-)?filter$/.test(property);

const shadowFinding = (value) => ({
  rule: 'ombre',
  value,
  message: `ombre « ${value} » hors de @gaia/ui ; autorisé : none, ou un composant de @gaia/ui qui porte son ombre.`,
});

// Only the shared UI package decides what floats: the application and the console fournisseur write no
// shadow of their own.
function shadowRule({ text, path, shared }) {
  if (shared || !path.endsWith('.css')) return [];
  const findings = [];
  for (const { property, value, index } of cssDeclarations(text)) {
    if (isShadowProperty(property) && !noShadow.test(value)) {
      findings.push({ line: lineAt(text, index + value.search(/\S/)), ...shadowFinding(value.trim()) });
    } else if (isFilterProperty(property)) {
      for (const match of value.matchAll(/\bdrop-shadow\(/gi)) {
        findings.push({ line: lineAt(text, index + match.index), ...shadowFinding('drop-shadow()') });
      }
    }
  }
  return findings;
}

// The `@apply` lists of a stylesheet, where Tailwind classes are written in CSS.
function* cssApplies(text) {
  const source = text.replace(cssNoise, blank);
  for (const match of source.matchAll(/@apply\s+([^;{}]+)/g)) yield { value: match[1], index: match.index + match[0].length - match[1].length };
}

// Hand-written Tailwind arbitrary values follow the same rules: a colour in bg-, border- and text-, a radius
// in rounded-, a font size in text- when it holds no colour, a shadow in shadow-.
function tailwindRule({ text, component, shared, design: { colours, radii, fontSizes } }) {
  const findings = [];
  const holders = component ? component.strings : cssApplies(text);
  for (const holder of holders) {
    for (const { className, utility, typeHint, value, offset } of arbitraryValues(holder.value)) {
      const push = (at, finding) => finding && findings.push({ line: lineAt(text, holder.index + offset + at), ...finding });
      const literalColours = [...colourLiterals(value)];
      for (const literal of literalColours) push(literal.offset, colourFinding(literal, value.slice(0, literal.offset), colours));
      if (utility === 'rounded') {
        for (const literal of lengthLiterals(value)) push(literal.offset, radiusFinding(literal, radii));
      } else if (utility === 'text' && typeHint !== 'color' && literalColours.length === 0) {
        for (const literal of lengthLiterals(value)) push(literal.offset, fontSizeFinding(literal, fontSizes));
      } else if (utility === 'shadow' && !shared && !noShadow.test(value)) {
        push(0, shadowFinding(className));
      }
    }
  }
  return findings;
}

const rules = [importRule, colourRule, inlineStyleRule, radiusRule, fontSizeRule, shadowRule, tailwindRule];

// The DESIGN.md front matter is the only source of allowed values.
function readTokens(root) {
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
function applyExceptions(findings, exceptions) {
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

function check(root, design) {
  const findings = [];
  for (const { directory, shared } of sources) {
    for (const path of interfaceFiles(root, directory)) {
      const text = readFileSync(join(root, path), 'utf8');
      const file = path.split(sep).join('/');
      // A component's style contexts, read once for every rule.
      const component = file.endsWith('.tsx') ? componentStyle(text) : null;
      for (const rule of rules) {
        for (const finding of rule({ text, path: file, component, shared, design })) findings.push({ file, ...finding });
      }
    }
  }
  return findings;
}

function fail(message) {
  console.error(`Vérification du design impossible : ${message}`);
  process.exit(2);
}

const options = process.argv.slice(2);
const strict = options.includes('--strict');
const unknown = options.filter((option) => option.startsWith('-') && option !== '--strict');
if (unknown.length) fail(`option inconnue ${unknown.join(', ')}. Usage : pnpm check:design [--strict] [racine]`);
const roots = options.filter((option) => !option.startsWith('-'));
if (roots.length > 1) fail(`une seule racine à inspecter, reçu ${roots.join(', ')}.`);
const root = resolve(roots[0] ?? fileURLToPath(new URL('../', import.meta.url)));

const { tokens, lineOf } = readTokens(root);
const exceptions = readExceptions(tokens, lineOf);
const findings = applyExceptions(check(root, {
  tokens,
  colours: palette(tokens),
  radii: lengthTokens('rounded', Object.entries(tokens.rounded ?? {})),
  fontSizes: lengthTokens('typography', Object.entries(tokens.typography ?? {})
    .filter(([, style]) => style?.fontSize !== undefined)
    .map(([name, style]) => [name, style.fontSize]), '.fontSize'),
}), exceptions);
// Workflow commands escape their data and, more strictly, their properties.
const escapeData = (value) => value.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
const escapeProperty = (value) => escapeData(value).replaceAll(':', '%3A').replaceAll(',', '%2C');
const inGitHubActions = process.env.GITHUB_ACTIONS === 'true';

for (const { file, line, rule, message } of findings) {
  console.log(`${file}:${line} [${rule}] ${message}`);
  // Shown on the pull request line; file paths are relative to the inspected root.
  if (inGitHubActions) {
    console.log(`::warning file=${escapeProperty(file)},line=${line},title=${escapeProperty(`Design : ${rule}`)}::${escapeData(message)}`);
  }
}

if (findings.length === 0) {
  console.log('Vérification du design : aucun écart.');
} else {
  const counts = Map.groupBy(findings, (finding) => finding.rule);
  console.log(`\nVérification du design : ${findings.length} écart${findings.length > 1 ? 's' : ''}.`);
  for (const [rule, list] of counts) console.log(`  ${rule} : ${list.length}`);
}
if (strict && findings.length) process.exitCode = 1;
