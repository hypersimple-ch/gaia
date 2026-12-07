// The rules of the logo of the rendered design check, from what the page survey measured on each image of
// the logo's address: a logo that loads must stand out from the bar behind it, keep its own proportions and
// stay whole inside its place; a logo that fails to load must take no room, so that the name of the company
// is shown without a hole.
import { clearestOf, showPair, showRatio, thresholds, withFills } from './contrast.mjs';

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
  const add = (rule, element, found, expected, message) => findings.push({ rule, element, apparence: apparence.nom, found, expected, message });
  for (const logo of logos) {
    const { label, nodes, node, colours, unreadable, failed } = logo;
    if (failed) {
      const { width, height, margin, gap } = failed;
      if (!(width > 0 || height > 0 || margin || gap > 0)) continue;
      const found = [`${showPixels(width)} × ${showPixels(height)} px`, ...(margin ? ['avec une marge'] : []),
        ...(gap > 0 ? [`écart de ${showPixels(gap)} px avec ses voisins`] : [])].join(', ');
      add('logo-echec', label, found, 'aucune place',
        `le logo ne se charge pas et laisse une place vide ou une icône d’image cassée (${found}) ; attendu aucune place, le nom de l’entreprise seul ; élément ${label}.`);
      continue;
    }
    const { natural, box, content, place } = logo;
    // A drawing without a size of its own has no proportions to keep.
    const picture = natural.width > 0 && natural.height > 0 ? pictureOf(logo) : { ...content, width: 0, height: 0 };
    // Its proportions, on its shorter side: the side the longer one, as drawn, gives.
    const wide = natural.width >= natural.height;
    const expected = wide ? [picture.width, (picture.width * natural.height) / natural.width] : [(picture.height * natural.width) / natural.height, picture.height];
    if (picture.width > 0 && Math.abs(wide ? picture.height - expected[1] : picture.width - expected[0]) > tolerance) {
      const found = `${showPixels(picture.width)} × ${showPixels(picture.height)} px`;
      const wanted = `${expected.map(showPixels).join(' × ')} px (proportions ${natural.width} × ${natural.height})`;
      add('logo-proportions', label, found, wanted, `logo déformé : dessiné en ${found}, attendu ${wanted} ; élément ${label}.`);
    }
    // Its place: the bar that holds it, and its own box, which cuts its picture.
    const [outside, cut] = [place ? pastOf(box, place) : 0, pastOf(picture, content)];
    if (outside > tolerance || cut > tolerance) {
      const found = outside > tolerance ? `dépasse sa place de ${showPixels(outside)} px` : `image coupée de ${showPixels(cut)} px`;
      add('logo-place', label, found, 'dans sa place, entier', `logo plus grand que sa place : ${found} ; attendu dans sa place, entier ; élément ${label}.`);
    }
    if (unreadable) throw Error(`les pixels du logo ${apparence.logo.url} n’ont pas pu être lus pour mesurer son contraste (${unreadable}).`);
    // Its clearest pixels, each drawn over the boxes behind it; a pixel that is transparent is not drawn.
    const clearest = clearestOf(withFills(nodes), colours.map((colour) => ({ node, kind: 'logo', colour, over: true, inside: true })));
    if (clearest && clearest.ratio >= thresholds.marque) continue;
    const found = clearest ? `${showPair(clearest)} (${showRatio(clearest.ratio)})` : 'aucun pixel visible';
    add('logo-contraste', label, found, showRatio(thresholds.marque),
      `le logo se distingue mal de la barre derrière lui, ses pixels les plus nets : ${found}, attendu ${showRatio(thresholds.marque)} au moins ; élément ${label}.`);
  }
  return findings;
}
