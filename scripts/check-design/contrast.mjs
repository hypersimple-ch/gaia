// The rules of contrast and distinction of the rendered design check, from what the page survey measured:
// every text reaches 4.5:1 against its background; a control's boundary, where it is the only cue that the
// control is one (the survey leaves out a button or a link a text it shows names, and a field one can only
// read), a selection indicator and a focus indicator reach 3:1 against what is behind them; a boundary or a
// selection indicator in the couleur primaire of its screen reaches 1.3:1 on white instead; a disabled control
// stays apart from the same control enabled by 1.5:1; the primary action stays apart from the destructive
// action by 1.5:1, or by its hue, in normal vision as with a deuteranopia and a protanopia. Ratios are those
// of WCAG.
//
// The page sends computed values only. Each box (an element or a pseudo-element) is a node: its parent, its
// background (colour and image) and its opacity. Each mark (a text, a fill, a border, an outline, a ring, an
// underline, an icon) names its node, its colour, whether it is drawn over the node's own background and
// whether it is seen against that background (inside) or against what is behind the node (outside); a mark
// of a boundary or of a selection also gives the couleur primaire its screen passes to its element. Here the
// nodes are composed as Chromium paints them, alpha and opacity included, down to the white canvas.
import { colourLiterals, renderedColour, rgbToHex, sameRgb } from './colours.mjs';

export const thresholds = { texte: 4.5, marque: 3, primaire: 1.3, distinction: 1.5 };

const transparent = { rgb: [0, 0, 0], alpha: 0 };
const canvas = { rgb: [255, 255, 255], alpha: 1 };

// One colour over another, both with straight alpha.
function compose(top, bottom) {
  const alpha = top.alpha + bottom.alpha * (1 - top.alpha);
  if (alpha === 0) return transparent;
  return { rgb: top.rgb.map((channel, index) => (channel * top.alpha + bottom.rgb[index] * bottom.alpha * (1 - top.alpha)) / alpha), alpha };
}

// What a node's background paints: its colour, or each stop of its gradients over that colour. An image
// cannot be read from computed values: such a background is unknown (null), and so is all that is seen on it.
function fillsOf({ background, image }) {
  const colour = renderedColour(background) ?? transparent;
  if (image === 'none') return [colour];
  if (/url\(/.test(image) || !/gradient\(/.test(image)) return null;
  const stops = [...colourLiterals(image, { names: 'none' })].map((literal) => renderedColour(literal.text)).filter(Boolean);
  return stops.length ? stops.map((stop) => compose(stop, colour)) : [colour];
}

// At most this many possible colours are followed for one point: each gradient of the chain multiplies them.
// Beyond, the point is unknown, rather than measured on some of them.
const candidates = 32;

// The colours a point of `node` can show, as opaque sRGB channels from 0 to 255 (fractional), with `paint`
// drawn in the node (over its own background if `over`), through the backgrounds and opacities of the node
// and of its ancestors. Several colours when a gradient lies behind; null when an image does, or too many
// gradients.
function seen(nodes, node, paint, over) {
  let colours = [paint];
  for (let id = node, own = true; id !== -1; id = nodes[id].parent, own = false) {
    const { fills, opacity } = nodes[id];
    if (fills === null) return null;
    if (over || !own) colours = colours.flatMap((top) => fills.map((fill) => compose(top, fill)));
    if (colours.length > candidates) return null;
    colours = colours.map(({ rgb, alpha }) => ({ rgb, alpha: alpha * opacity }));
  }
  return colours.map((colour) => compose(colour, canvas).rgb);
}

// What lies behind everything a node paints: its background and those of its ancestors.
const backdrop = (nodes, node) => (node === -1 ? [canvas.rgb] : seen(nodes, node, transparent, true));

// What shows behind a node, where it paints nothing: the backgrounds of its ancestors, down to the canvas.
// Several colours under a gradient; null under an image, or under too many gradients.
export const surfaceBehind = (nodes, node) => backdrop(nodes, nodes[node].parent);

const linear = (channel) => {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
};
const luminance = (rgb) => {
  const [red, green, blue] = rgb.map(linear);
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
};
const ratioOf = (one, other) => {
  const [lighter, darker] = [luminance(one), luminance(other)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
};

// A colour in OKLab (Björn Ottosson), from linear RGB.
function oklab([red, green, blue]) {
  const [l, m, s] = [
    0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue,
    0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue,
    0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue,
  ].map(Math.cbrt);
  return [0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s, 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s];
}

// How a colour is seen, as linear RGB: in normal vision, and with the two commonest colour blindnesses at full
// severity, by the matrices of Machado, Oliveira and Fernandes (2009).
const visions = {
  'vue normale': null,
  deutéranopie: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]],
  protanopie: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
};
const seenWith = (matrix, rgb) => (matrix
  ? matrix.map((row) => Math.min(1, Math.max(0, row.reduce((sum, weight, index) => sum + weight * rgb[index], 0))))
  : rgb);

// The weakest colour difference between two colours, the distance between them in OKLab, among the visions,
// with the vision that gives it.
function colourGap(one, other) {
  const [first, second] = [one, other].map((rgb) => rgb.map(linear));
  return Object.entries(visions).map(([vision, matrix]) => {
    const [seenOne, seenOther] = [first, second].map((rgb) => oklab(seenWith(matrix, rgb)));
    return { vision, gap: Math.hypot(...seenOne.map((value, index) => value - seenOther[index])) };
  }).reduce((weakest, found) => (found.gap < weakest.gap ? found : weakest));
}

// The colour difference that tells two colours apart as well as 1.5:1 from `rgb`: the difference in lightness
// (OKLab) between a grey as luminous as `rgb` and the nearest grey at 1.5:1 from it. Near the fill of the
// destructive action, rouge-bouton-fond (#FAEBEA), 0.128.
function distinctionGap(rgb) {
  const own = luminance(rgb);
  const greys = [(own + 0.05) / thresholds.distinction - 0.05, (own + 0.05) * thresholds.distinction - 0.05]
    .filter((grey) => grey >= 0 && grey <= 1);
  return Math.min(...greys.map((grey) => Math.abs(Math.cbrt(grey) - Math.cbrt(own))));
}

// The weakest contrast between two sets of possible colours, with the two colours that give it.
function weakest(ones, others) {
  let found = null;
  for (const one of ones) {
    for (const other of others) {
      const ratio = ratioOf(one, other);
      if (!found || ratio < found.ratio) found = { ratio, seen: one, against: other };
    }
  }
  return found;
}

// The nodes as the page sent them, with what their backgrounds paint.
export const withFills = (nodes) => nodes.map((node) => ({ ...node, opacity: Number(node.opacity), fills: fillsOf(node) }));

// A mark as it is seen and what it is seen against, with the contrast between them; null when it cannot be
// told (a colour that cannot be read, an image behind) or when it paints nothing.
export function measure(nodes, mark) {
  const shown = appearance(nodes, mark);
  const behind = backdrop(nodes, mark.inside ? mark.node : nodes[mark.node].parent);
  if (!shown || !behind) return null;
  return { kind: mark.kind, ...weakest(shown, behind) };
}

// The colours a mark shows; null when they cannot be told, or when it paints nothing.
function appearance(nodes, { node, kind, colour, over }) {
  if (kind === 'fond') return backdrop(nodes, node);
  const paint = renderedColour(colour);
  if (!paint || paint.alpha === 0) return null;
  return seen(nodes, node, paint, over);
}

// A mark is drawn when it can be told from what is behind it at all.
const drawn = (measured) => measured && measured.ratio > 1.0001;

// A ratio as WCAG compares it, never rounded up: 4.499 shows as 4,49:1.
export const showRatio = (ratio) => `${String(Math.floor(ratio * 100) / 100).replace('.', ',')}:1`;
const hexOf = (rgb) => rgbToHex(rgb.map((channel) => Math.round(channel)));
export const showPair = ({ seen: one, against }) => `${hexOf(one)} sur ${hexOf(against)}`;
// A colour difference, to the thousandth: a difference found never rounded up, one expected never rounded down.
const showGap = (gap, round = Math.floor) => String(round(gap * 1000) / 1000).replace('.', ',');
const showMark = (measured) => `${measured.kind} ${showPair(measured)} (${showRatio(measured.ratio)})`;

// The findings of the rules of contrast and distinction for one surveyed page, under `apparence`.
export function legibilityFindings(survey, { apparence, destructive }) {
  const nodes = withFills(survey.nodes);
  const findings = [];
  const add = (rule, element, found, expected, message) => findings.push({ rule, element, apparence: apparence.nom, found, expected, message });

  for (const { label, ...mark } of survey.texts) {
    const measured = measure(nodes, mark);
    if (!measured || measured.ratio >= thresholds.texte) continue;
    const found = `${showPair(measured)} (${showRatio(measured.ratio)})`;
    add('contraste-texte', label, found, showRatio(thresholds.texte),
      `contraste du texte : ${found}, attendu ${showRatio(thresholds.texte)} au moins ; élément ${label}.`);
  }

  // A control's boundary and a selection indicator, by their clearest mark; a control or a selection that
  // paints nothing distinct is told by its text alone. Below 3:1, one drawn in the couleur primaire of its
  // screen is held to what the theme of the espace keeps of a pale couleur primaire: 1.3:1 on white.
  for (const [rule, what, list] of [['contraste-controle', 'contour du contrôle', survey.controls],
    ['contraste-selection', 'indicateur de sélection', survey.selections]]) {
    for (const { label, marks } of list) {
      const clearest = clearestOf(nodes, marks);
      if (!clearest || clearest.ratio >= thresholds.marque) continue;
      const primary = clearestPrimary(nodes, marks);
      if (!primary) {
        const found = showMark(clearest);
        add(rule, label, found, showRatio(thresholds.marque),
          `${what}, sa marque la plus nette : ${found}, attendu ${showRatio(thresholds.marque)} au moins ; élément ${label}.`);
      } else if (primary.ratio < thresholds.primaire) {
        const found = showMark(primary);
        add(rule, label, found, `${showRatio(thresholds.primaire)} sur blanc`,
          `${what}, à la couleur primaire : ${found}, attendu ${showRatio(thresholds.primaire)} au moins sur blanc ; élément ${label}.`);
      }
    }
  }

  // The primary action is told apart from the destructive action by 1.5:1, or by as large a colour difference
  // as 1.5:1 makes in lightness there, under each vision (#257): a hue a colour-blind person still sees.
  const apart = destructive && distinctionGap(destructive.rgb);
  for (const { label, node } of destructive ? survey.primaryFills : []) {
    // Under a gradient, the colour of the fill that comes closest to the destructive action.
    const confused = backdrop(nodes, node)?.map((seen) => ({ seen, ratio: ratioOf(seen, destructive.rgb), ...colourGap(seen, destructive.rgb) }))
      .filter(({ ratio, gap }) => ratio < thresholds.distinction && gap < apart)
      .reduce((closest, found) => (!closest || found.gap < closest.gap ? found : closest), null);
    if (!confused) continue;
    const found = `${hexOf(confused.seen)} contre ${destructive.label} (${showRatio(confused.ratio)}, écart de couleur ${showGap(confused.gap)} en ${confused.vision})`;
    add('distinction-destructive', label, found, `${showRatio(thresholds.distinction)} ou écart de couleur ${showGap(apart, Math.ceil)}`,
      `l’action principale se confond avec l’action destructive : fond ${found}, attendu ${showRatio(thresholds.distinction)} au moins, ou un écart de couleur (OKLab) d’au moins ${showGap(apart, Math.ceil)} en vue normale, en deutéranopie et en protanopie ; élément ${label}.`);
  }

  for (const { label, disabled, enabled } of survey.disabled) {
    const clearest = clearestChange(disabled, enabled);
    if (!clearest || clearest.ratio >= thresholds.distinction) continue;
    add('distinction-desactive', label, clearest.found, showRatio(thresholds.distinction),
      `le contrôle désactivé se confond avec le même contrôle actif, son changement le plus net : ${clearest.found}, attendu ${showRatio(thresholds.distinction)} au moins ; élément ${label}.`);
  }
  return findings;
}

// The labels of the controls of a surveyed page that paint nothing distinct: each is told by its text alone. A
// fill such a control takes under the pointer is a sign of hover, not its boundary: WCAG asks no contrast of a
// hover indicator (understanding of 1.4.11, #320).
export function toldByText(survey) {
  const nodes = withFills(survey.nodes);
  return new Set(survey.controls.filter(({ marks }) => !clearestOf(nodes, marks)).map(({ label }) => label));
}

// The rules of the focus indicator, measured on their own, after every reading of a page at rest.
export const focusRules = ['contraste-focus', 'focus-coupe', 'focus-navigateur'];

// Where a ring is cut, as a finding says it.
const sideNames = { gauche: 'à gauche', droite: 'à droite', haut: 'en haut', bas: 'en bas' };
const showCut = ({ by, sides }) => `${sides.map(({ side, past }) => `${sideNames[side]} (${String(past).replace('.', ',')} px)`).join(', ')} par ${by}`;

// The findings of the rules of the focus indicator for one page, from what keyboard focus changes on each
// control (`focus`, as the page measured it): its clearest mark below 3:1, or none at all (contraste-focus);
// a ring the browser draws, not the one of the application (focus-navigateur); a ring a box cuts off in part
// (focus-coupe). A control is not judged by a rule its exceptions name.
export function focusFindings(focus, { apparence }) {
  const findings = [];
  for (const { label, nodes, marks, browser, cuts, exemptFrom } of focus) {
    const add = (rule, found, expected, message) => {
      if (!exemptFrom.includes(rule)) findings.push({ rule, element: label, apparence: apparence.nom, found, expected, message });
    };
    const clearest = clearestOf(withFills(nodes), marks);
    if (!clearest || clearest.ratio < thresholds.marque) {
      const found = clearest ? showMark(clearest) : 'aucune marque visible';
      add('contraste-focus', found, showRatio(thresholds.marque),
        `indicateur de focus, avec le focus du clavier, sa marque la plus nette : ${found}, attendu ${showRatio(thresholds.marque)} au moins ; élément ${label}.`);
    }
    if (browser) {
      add('focus-navigateur', 'anneau du navigateur (outline-style: auto)', 'l’anneau de l’application',
        `indicateur de focus dessiné par le navigateur (outline-style: auto), à la place de l’anneau de l’application ; élément ${label}.`);
    }
    if (cuts.length) {
      const found = `coupé ${cuts.map(showCut).join(' ; ')}`;
      add('focus-coupe', found, 'anneau entier',
        `anneau de focus ${found} : une boîte qui coupe ce qui dépasse d’elle n’en montre qu’une partie ; élément ${label}.`);
    }
  }
  return findings;
}

// A computed colour as a finding shows it: #RRGGBB when it is opaque, as computed otherwise.
function showComputed(text) {
  const colour = renderedColour(text);
  return colour?.alpha === 1 ? hexOf(colour.rgb) : text;
}

// The findings of the rule of forced colours for one surveyed page, rendered under forced-colours emulation:
// a button or a field whose clearest border or outline stays below 3:1 against what is behind it, or that
// shows none (backgrounds and shadows are gone there: a border is what still draws a control); and a
// pictogram left in a colour of its own, when the text beside it takes the colour its reader chose.
export function forcedColoursFindings({ nodes, controls, pictograms }, { apparence }) {
  const withNodes = withFills(nodes);
  const findings = [];
  for (const { label, marks } of controls) {
    const clearest = clearestOf(withNodes, marks);
    if (clearest && clearest.ratio >= thresholds.marque) continue;
    const found = clearest ? showMark(clearest) : 'aucun contour visible';
    findings.push({
      rule: 'couleurs-forcees', element: label, apparence: apparence.nom, found, expected: showRatio(thresholds.marque),
      message: `en couleurs forcées, contour du bouton ou du champ, sa marque la plus nette : ${found}, attendu un contour à ${showRatio(thresholds.marque)} au moins ; élément ${label}.`,
    });
  }
  for (const { label, box, colours, text } of pictograms) {
    const [found, expected] = [colours.map(showComputed).join(', '), showComputed(text)];
    findings.push({
      rule: 'couleurs-forcees', element: label, box, apparence: apparence.nom, found, expected,
      message: `en couleurs forcées, pictogramme en ${found}, attendu la couleur du texte à côté (${expected}) ou, pour la coche d’un choix sélectionné, la couleur de sélection du système (Highlight) ; élément ${label}.`,
    });
  }
  return findings;
}

// The clearest change between a control disabled and the same control enabled: a mark both show, from one
// colour to the other, or a mark only one shows, against what is behind it. Null when it shows no mark.
function clearestChange(disabled, enabled) {
  const [asDisabled, asEnabled] = [disabled.nodes, enabled.nodes].map(withFills);
  const enabledMarks = new Map(enabled.marks.map((mark) => [mark.key, mark]));
  const changes = [];
  const alone = (nodes, mark, state) => {
    const measured = measure(nodes, mark);
    if (measured) changes.push({ ratio: measured.ratio, found: `${mark.kind} ${showPair(measured)}, ${state} seulement (${showRatio(measured.ratio)})` });
  };
  for (const mark of disabled.marks) {
    const other = enabledMarks.get(mark.key);
    enabledMarks.delete(mark.key);
    if (!other) { alone(asDisabled, mark, 'désactivé'); continue; }
    const [one, two] = [appearance(asDisabled, mark), appearance(asEnabled, other)];
    if (!one || !two) continue;
    const measured = weakest(one, two);
    changes.push({ ratio: measured.ratio, found: `${mark.kind} ${hexOf(measured.seen)} désactivé, ${hexOf(measured.against)} actif (${showRatio(measured.ratio)})` });
  }
  for (const mark of enabledMarks.values()) alone(asEnabled, mark, 'actif');
  return changes.reduce((clearest, change) => (!clearest || change.ratio > clearest.ratio ? change : clearest), null);
}

const clearer = (clearest, measured) => (!clearest || measured.ratio > clearest.ratio ? measured : clearest);

// The mark that stands out most from what is behind it, among those that can be told from it at all; null
// when none can: the element is then told by its text alone.
function clearestOf(nodes, marks) {
  return marks.map((mark) => measure(nodes, mark)).filter(drawn).reduce(clearer, null);
}

// A mark carries the couleur primaire when it paints, opaque, the colour the theme of the espace passes to
// its element, or the hover of that colour (`primaires`, as the page read them): the colour itself, not one
// drawn from it otherwise, nor a fill under an image. The hover mixes the couleur primaire corrigée with the
// colour of its text, which keeps it as far from white (#320).
function carriesPrimary(nodes, { node, kind, colour, primaires = [] }) {
  const paint = renderedColour(colour);
  if (!paint || paint.alpha !== 1 || (kind === 'fond' && nodes[node].image !== 'none')) return false;
  return primaires.map((text) => renderedColour(text)).some((primary) => primary?.alpha === 1 && sameRgb(paint.rgb, primary.rgb));
}

// The mark in the couleur primaire that stands out most on white, among those that can be told from what is
// behind them; null when the marks show none. It is measured as it is seen, opacity included, on white,
// whatever lies behind it: the theme of the espace corrects a couleur primaire against white.
function clearestPrimary(nodes, marks) {
  return marks.filter((mark) => carriesPrimary(nodes, mark) && drawn(measure(nodes, mark)))
    .map((mark) => ({ kind: mark.kind, ...weakest(appearance(nodes, mark), [canvas.rgb]) })).reduce(clearer, null);
}
