// The rules of the logo of the rendered design check, from what the page survey measured on each image of
// the logo's address: a logo that loads must stand out from the bar behind it, keep its own proportions and
// stay whole inside its place; a logo that fails to load must take no room, so that the name of the company
// is shown without a hole.
import { measure, showPair, showRatio, thresholds, withFills } from './contrast.mjs';

// A length in pixels, without needless decimals.
const showPixels = (px) => String(Number(px.toFixed(2)));

// Lengths drawn are compared in pixels: half a pixel cannot be seen.
const tolerance = 0.5;

// One component of object-position (a length, a percentage, or a keyword) as an offset along a side: the
// room left by the picture is `free`.
function offsetOf(text, free) {
  const keywords = { left: '0%', top: '0%', center: '50%', right: '100%', bottom: '100%' };
  const value = keywords[text] ?? text;
  return value.endsWith('%') ? (Number.parseFloat(value) / 100) * free : Number.parseFloat(value) || 0;
}

// Where the picture of an image is drawn, as CSS places it in the content box: its size by object-fit, its
// offset by object-position (two components; anything else is taken as centred).
function pictureOf({ natural, content, fit, position }) {
  const scaled = (scale) => [natural.width * scale, natural.height * scale];
  const contain = Math.min(content.width / natural.width, content.height / natural.height);
  const [width, height] = {
    contain: scaled(contain),
    cover: scaled(Math.max(content.width / natural.width, content.height / natural.height)),
    none: scaled(1),
    'scale-down': scaled(Math.min(1, contain)),
  }[fit] ?? [content.width, content.height];
  const parts = position.trim().split(/\s+/);
  const [x, y] = parts.length === 2 ? parts : ['50%', '50%'];
  return { left: content.left + offsetOf(x, content.width - width), top: content.top + offsetOf(y, content.height - height), width, height };
}

// How far a rectangle lies past another, on its worst side; 0 when it lies within.
const pastOf = (inner, outer) => Math.max(0, outer.left - inner.left, inner.left + inner.width - outer.left - outer.width,
  outer.top - inner.top, inner.top + inner.height - outer.top - outer.height);

// The findings of the rules of the logo for one surveyed page, under `apparence`. A logo whose pixels cannot
// be read is an error: it must never pass as « no finding ».
export function logoFindings(logos, { apparence }) {
  const findings = [];
  for (const logo of logos) {
    if (logo.unreadable) throw Error(`les pixels du logo ${apparence.logo.name ?? apparence.logo.url} n’ont pas pu être lus pour mesurer son contraste (${logo.unreadable}).`);
    const found = logo.failed ? [failure(logo)] : [proportions(logo), place(logo), contrast(logo)];
    for (const { rule, found: value, expected, message } of found.filter(Boolean)) {
      findings.push({ rule, element: logo.label, apparence: apparence.nom, found: value, expected, message: `${message} ; élément ${logo.label}.` });
    }
  }
  return findings;
}

// A logo that fails to load and still takes room: a box, a margin, or the gap of its bar beside the others.
function failure({ failed: { width, height, margin, gap } }) {
  if (!(width > 0 || height > 0 || margin || gap > 0)) return null;
  const found = [`${showPixels(width)} × ${showPixels(height)} px`, ...(margin ? ['avec une marge'] : []),
    ...(gap > 0 ? [`écart de ${showPixels(gap)} px avec ses voisins`] : [])].join(', ');
  return { rule: 'logo-echec', found, expected: 'aucune place',
    message: `le logo ne se charge pas et laisse une place vide ou une icône d’image cassée (${found}) ; attendu aucune place, le nom de l’entreprise seul` };
}

// A logo drawn with other proportions than its own, measured on its shorter side: the length its longer
// side, as drawn, gives it. A drawing without a size of its own has no proportions to keep.
function proportions(logo) {
  const { natural } = logo;
  if (!(natural.width > 0 && natural.height > 0)) return null;
  const { width, height } = pictureOf(logo);
  const wide = natural.width >= natural.height;
  const [keptWidth, keptHeight] = wide ? [width, (width * natural.height) / natural.width] : [(height * natural.width) / natural.height, height];
  if (Math.abs(wide ? height - keptHeight : width - keptWidth) <= tolerance) return null;
  const found = `${showPixels(width)} × ${showPixels(height)} px`;
  const expected = `${showPixels(keptWidth)} × ${showPixels(keptHeight)} px (proportions ${natural.width} × ${natural.height})`;
  return { rule: 'logo-proportions', found, expected, message: `logo déformé : dessiné en ${found}, attendu ${expected}` };
}

// A logo larger than its place: past the bar that holds it, or cut by its own box.
function place(logo) {
  const { natural, box, content, place: bar } = logo;
  const outside = bar ? pastOf(box, bar) : 0;
  const cut = natural.width > 0 && natural.height > 0 ? pastOf(pictureOf(logo), content) : 0;
  if (outside <= tolerance && cut <= tolerance) return null;
  const found = outside > tolerance ? `dépasse sa place de ${showPixels(outside)} px` : `image coupée de ${showPixels(cut)} px`;
  return { rule: 'logo-place', found, expected: 'dans sa place, entier', message: `logo plus grand que sa place : ${found} ; attendu dans sa place, entier` };
}

// A logo whose clearest pixels, each drawn over the boxes behind it, stay below 3:1 against them, or that
// shows no pixel. A pixel that is transparent is not drawn. When what lies behind cannot be told (an image),
// nothing is measured, as for a text.
function contrast({ nodes, node, colours }) {
  const withNodes = withFills(nodes);
  const measured = colours.map((colour) => measure(withNodes, { node, kind: 'logo', colour, over: true, inside: true }));
  if (measured.includes(null)) return null;
  const clearest = measured.reduce((best, one) => (!best || one.ratio > best.ratio ? one : best), null);
  if (clearest && clearest.ratio >= thresholds.marque) return null;
  const found = clearest ? `${showPair(clearest)} (${showRatio(clearest.ratio)})` : 'aucun pixel visible';
  const expected = showRatio(thresholds.marque);
  return { rule: 'logo-contraste', found, expected,
    message: `le logo se distingue mal de la barre derrière lui, ses pixels les plus nets : ${found}, attendu ${expected} au moins` };
}
