// The rules of contrast and distinction of the rendered design check, from what the page survey measured:
// every text reaches 4.5:1 against its background; a control's boundary, where it is the only cue that the
// control is one (the survey leaves out a button or a link a text it shows names, and a field one can only
// read), a selection indicator and a focus indicator reach 3:1 against what is behind them; a boundary or a
// selection indicator in the couleur primaire of its screen reaches 1.3:1 on white instead; the primary
// action and a disabled control stay apart from the destructive action and from the same control enabled by
// 1.5:1. Ratios are those of WCAG.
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

  for (const { label, node } of destructive ? survey.primaryFills : []) {
    const fill = backdrop(nodes, node);
    const measured = fill && weakest(fill, [destructive.rgb]);
    if (!measured || measured.ratio >= thresholds.distinction) continue;
    const found = `${hexOf(measured.seen)} contre ${destructive.label} (${showRatio(measured.ratio)})`;
    add('distinction-destructive', label, found, showRatio(thresholds.distinction),
      `l’action principale se confond avec l’action destructive : fond ${found}, attendu ${showRatio(thresholds.distinction)} au moins ; élément ${label}.`);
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

// The rules of the focus indicator, measured on their own, after every other reading of a page.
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
// its element (`primaire`, as the page read it): the colour itself, not one drawn from it, nor a fill under
// an image.
function carriesPrimary(nodes, { node, kind, colour, primaire }) {
  const [paint, primary] = [colour, primaire ?? ''].map((text) => renderedColour(text));
  if (!paint || !primary || paint.alpha !== 1 || primary.alpha !== 1) return false;
  return sameRgb(paint.rgb, primary.rgb) && (kind !== 'fond' || nodes[node].image === 'none');
}

// The mark in the couleur primaire that stands out most on white, among those that can be told from what is
// behind them; null when the marks show none. It is measured as it is seen, opacity included, on white,
// whatever lies behind it: the theme of the espace corrects a couleur primaire against white.
function clearestPrimary(nodes, marks) {
  return marks.filter((mark) => carriesPrimary(nodes, mark) && drawn(measure(nodes, mark)))
    .map((mark) => ({ kind: mark.kind, ...weakest(appearance(nodes, mark), [canvas.rgb]) })).reduce(clearer, null);
}
