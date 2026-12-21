// The rules of the design check. Each rule receives a file (its text, its path, whether it belongs to the
// shared UI package, its component style when it is a TSX file), the allowed values read from DESIGN.md and
// the custom properties the repository defines (`variables`, see variables.mjs), and returns its findings:
// line, rule, value found and message.
import { colourLiterals } from './colours.mjs';
import { isLength, lengthLiterals, pixels } from './lengths.mjs';
import { motionFindings, scriptedFinding, scriptedMotion } from './motion.mjs';
import { arbitraryValues } from './tailwind.mjs';
import { blank, lineAt } from './text.mjs';
import { unknownVariableRule } from './variables.mjs';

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
const cssNoise = /\/\*[\s\S]*?\*\/|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|(?<=\burl\()[^)]*/gi;

// Each `property: value` of a stylesheet, with the offset of its value in the text.
function* cssDeclarations(text) {
  const source = text.replace(cssNoise, blank);
  for (const match of source.matchAll(/([\w-]+)\s*:([^;{}]*)(?=[;}])/g)) {
    yield { property: match[1].toLowerCase(), value: match[2], index: match.index + match[0].length - match[2].length };
  }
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

// The shared UI package may also name nuit beside its other colours, as `--nuit: <nuit>`, so that the fallback
// reads var(--gaia-accent, var(--nuit)). A reference to that property anywhere else is nuit written in hard.
const nuitProperty = `--${accent.colour}`;
const nuitReference = new RegExp(`var\\(\\s*${nuitProperty}\\s*\\)`, 'g');
const definesNuit = (shared, property, valuePrefix) => shared && property === nuitProperty && /^\s*$/.test(valuePrefix);

const accentFinding = (text) => ({
  rule: 'accent',
  value: text,
  message: `nuit écrit en dur « ${text} » : il resterait nuit pour chaque client ; autorisé : var(${accent.property}), la couleur de l’apparence de l’espace (nuit seulement comme sa valeur de secours), ou une exception dans DESIGN.md.`,
});

// The references to --nuit of a value that are not the direct fallback of the accent, with their offset.
const nuitReferences = (value) => [...value.matchAll(nuitReference)]
  .filter((match) => !accentFallback.test(value.slice(0, match.index)))
  .map((match) => ({ offset: match.index, finding: accentFinding(match[0]) }));

// The finding for a literal colour, if any. `nuitDefinition` is true where the shared UI package defines --nuit.
function colourFinding(literal, valuePrefix, colours, nuitDefinition = false) {
  const match = colours.find((colour) => sameRgb(colour.rgb, literal.rgb));
  if (isLiteralAccent(match, valuePrefix) && !nuitDefinition) return accentFinding(literal.text);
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
function colourRule({ text, component, shared, design: { colours } }) {
  const findings = [];
  const declarations = component ? component.values : cssDeclarations(text);
  for (const { property, value, index } of declarations) {
    const names = namedColoursIn(property, value);
    for (const literal of colourLiterals(value, { names })) {
      const prefix = value.slice(0, literal.offset);
      const finding = colourFinding(literal, prefix, colours, definesNuit(shared, property, prefix));
      if (finding) findings.push({ line: lineAt(text, index + literal.offset), ...finding });
    }
    for (const { offset, finding } of nuitReferences(value)) findings.push({ line: lineAt(text, index + offset), ...finding });
  }
  return findings;
}

// The custom properties of the apparence de l'espace theme, as packages/ui/src/theme.ts computes them from
// the client's colour.
const themeProperties = new Set(['--gaia-accent', '--gaia-accent-text', '--gaia-accent-soft', '--gaia-primary-hover',
  '--gaia-secondary-hover', '--gaia-sidebar-hover', '--gaia-gradient-top', '--gaia-panel-shadow', '--gaia-sidebar-top',
  '--gaia-sidebar-bottom', '--gaia-user-bubble', '--gaia-field-border', '--auth-neutral-surface', '--auth-modifier-text']);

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
      for (const { offset: at, finding } of nuitReferences(value)) push(at, finding);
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

// Every movement of a stylesheet is one the motion list of DESIGN.md names: its duration, its delay and its curve.
// A component does not move anything itself (element.animate): the stylesheet does, where the list is checked.
function motionRule({ text, path, design: { motion } }) {
  const findings = [];
  if (path.endsWith('.css')) {
    for (const declaration of cssDeclarations(text)) {
      for (const { offset, ...finding } of motionFindings(declaration, motion)) {
        findings.push({ line: lineAt(text, declaration.index + offset), ...finding });
      }
    }
  } else {
    const source = text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, blank);
    for (const match of source.matchAll(scriptedMotion)) findings.push({ line: lineAt(text, match.index), ...scriptedFinding });
  }
  return findings;
}

export const rules = [importRule, colourRule, inlineStyleRule, radiusRule, fontSizeRule, shadowRule, tailwindRule, motionRule, unknownVariableRule];
