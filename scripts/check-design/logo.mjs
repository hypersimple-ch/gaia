// The rules of the logo of the rendered design check, from what the page survey measured on each image of
// the logo's address: a logo that loads must stand out from the bar behind it; a logo that fails to load must
// take no room, so that the name of the company is shown without a hole.
import { clearestOf, showPair, showRatio, thresholds, withFills } from './contrast.mjs';

// A length in pixels, without needless decimals.
const showPixels = (px) => String(Number(px.toFixed(2)));

// The findings of the rules of the logo for one surveyed page, under `apparence`. A logo whose pixels cannot
// be read is an error: it must never pass as « no finding ».
export function logoFindings(logos, { apparence }) {
  const findings = [];
  const add = (rule, element, found, expected, message) => findings.push({ rule, element, apparence: apparence.nom, found, expected, message });
  for (const { label, nodes, node, colours, unreadable, failed } of logos) {
    if (failed) {
      const { width, height, margin, gap } = failed;
      if (!(width > 0 || height > 0 || margin || gap > 0)) continue;
      const found = [`${showPixels(width)} × ${showPixels(height)} px`, ...(margin ? ['avec une marge'] : []),
        ...(gap > 0 ? [`écart de ${showPixels(gap)} px avec ses voisins`] : [])].join(', ');
      add('logo-echec', label, found, 'aucune place',
        `le logo ne se charge pas et laisse une place vide ou une icône d’image cassée (${found}) ; attendu aucune place, le nom de l’entreprise seul ; élément ${label}.`);
      continue;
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
