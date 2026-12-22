// The five fictitious apparences de l'espace the rendered design check shows the application with, as five
// different clients would set it: Gaia's own, then four that break the interface in different ways. Their
// logos are files the check sends to the espace with the apparence, as the console fournisseur does (#232):
// the espace serves them at its own address, which replaces the fictitious one once they are sent. The tests
// of the check show the fictitious address in pages of their own, which the check serves itself, by
// intercepting the browser's requests: no logo request leaves the machine.
import { brandActionPalette, brandShades, correctedPrimary } from '../../packages/provisioning/src/appearance.js';
import { hexToRgb, isHexColour, rgbToHex } from './colours.mjs';

// The fictitious address of the logos. `.invalid` is never resolved (RFC 2606).
export const logoOrigin = 'https://logos.invalid';

// Logos as SVG drawings, without text, so that no font changes their look.
// A wide banner, pale and of several colours, without a background: too clear for the light backgrounds, the
// application sets it on its white plate (#353). Its small dark dot, far less than a quarter of its surface,
// keeps it above the 3:1 the check asks of a logo.
const wideBanner = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="96" viewBox="0 0 480 96">
  <circle cx="48" cy="48" r="36" fill="#F2C94C"/>
  <circle cx="48" cy="48" r="12" fill="#3B2F0B"/>
  <rect x="104" y="24" width="360" height="20" rx="10" fill="#F2C94C"/>
  <rect x="104" y="56" width="240" height="16" rx="8" fill="#9CCDF1"/>
</svg>`;

// A pale logo of several colours, too clear too: the entreprise gave a logo for a light background, shown in its place.
const pastel = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="96" viewBox="0 0 256 96">
  <circle cx="48" cy="48" r="32" fill="#9CCDF1"/>
  <rect x="96" y="34" width="128" height="28" rx="14" fill="#FBBC51"/>
</svg>`;

const square = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <rect width="256" height="256" fill="#111111"/>
  <path d="M64 64h128v128H64z" fill="none" stroke="#FFFFFF" stroke-width="20"/>
  <circle cx="128" cy="128" r="24" fill="#FFFFFF"/>
</svg>`;

// White shapes on nothing: on the white bar, the logo disappears.
const whiteOnTransparent = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="96" viewBox="0 0 240 96">
  <circle cx="48" cy="48" r="32" fill="#FFFFFF"/>
  <rect x="96" y="34" width="128" height="28" rx="14" fill="#FFFFFF"/>
</svg>`;

// Each apparence: its name in findings and screenshots, the company name the screen shows, its couleur
// primaire, and its logo, if any: the name of its file, which the findings show, its address, what that
// address answers (an SVG drawing, or nothing: a file that does not draw, HTTP 404 at the fictitious address)
// and what Gaia does with it when it is too clear, as the console measures it (#233, #353): the pale banner of
// « Jaune » is set on the white plate, and the white logo of « Rouge » is shown at the couleur primaire. The
// pale logo of « Presque noir » is too clear too, but the entreprise gave a logo for a light background
// (`logoFondClair`), its square, shown in its place; a symbol: its name shows under it (`nomSousLogo`, #235).
export const apparences = [
  { nom: 'Gaia par défaut', entreprise: 'Gaia', couleurPrimaire: '#263E6C', logo: null },
  {
    nom: 'Jaune', entreprise: 'Boulangerie du Soleil', couleurPrimaire: '#F2C94C',
    logo: { name: 'banniere-large.svg', url: `${logoOrigin}/banniere-large.svg`, svg: wideBanner, correction: 'plate' },
  },
  {
    nom: 'Presque noir', entreprise: 'Carbone Architectes', couleurPrimaire: '#111111', nomSousLogo: true,
    logo: { name: 'pastel.svg', url: `${logoOrigin}/pastel.svg`, svg: pastel, correction: 'plate' },
    logoFondClair: { name: 'carre.svg', url: `${logoOrigin}/carre.svg`, svg: square },
  },
  {
    nom: 'Rouge', entreprise: 'Rouge Conseil', couleurPrimaire: '#D0453B',
    logo: { name: 'blanc-sur-transparent.svg', url: `${logoOrigin}/blanc-sur-transparent.svg`, svg: whiteOnTransparent, correction: 'primary' },
  },
  {
    nom: 'Gris', entreprise: 'Fiduciaire et Gérance du Léman SA', couleurPrimaire: '#8A8A8A',
    logo: { name: 'introuvable.png', url: `${logoOrigin}/introuvable.png`, svg: null, correction: 'none' },
  },
];

// Gaia's own apparence, the reference: the one under which nuit is expected.
export const [gaiaParDefaut] = apparences;

// The logo the screens show under an apparence: its logo for a light background when its logo is too clear
// (whatever Gaia does with it) and the entreprise gave one, its logo otherwise; null without a logo.
export const shownLogo = ({ logo, logoFondClair }) => (logo && logo.correction && logo.correction !== 'none' && logoFondClair ? logoFondClair : logo ?? null);

// What a logo address answers, for the browser's request to it, among the logos of `known`. A logo is served
// to any origin, so that the check can read its pixels to measure its contrast.
export function logoResponse(url, known = apparences) {
  const logo = known.flatMap((apparence) => [apparence.logo, apparence.logoFondClair]).find((file) => file?.url === url);
  const headers = { 'Access-Control-Allow-Origin': '*' };
  return logo?.svg
    ? { status: 200, contentType: 'image/svg+xml', headers, body: logo.svg }
    : { status: 404, contentType: 'text/plain; charset=utf-8', headers, body: 'Logo introuvable.' };
}

// The colour a screen paints for a couleur primaire: the couleur primaire corrigée, as the theme of the espace
// computes it (packages/ui/src/theme.ts), a pale or a grey one darkened. The others are painted as they are.
export const paintedPrimary = (couleurPrimaire) => rgbToHex(hexToRgb(correctedPrimary(couleurPrimaire)));

// What a screen shows of the apparence: the company name, whether it shows under the logo, the logo (its address,
// and whether it loaded, once every image has finished loading or failing) and the couleur primaire corrigée,
// which the theme of the espace passes to the page as the accent property (packages/ui/src/theme.ts).
export const shownApparence = (page) => page.evaluate(async () => {
  await document.fonts.ready;
  const brand = document.querySelector('.gaia-brand');
  const logo = brand?.querySelector('img');
  if (logo) await logo.decode().catch(() => {});
  return {
    name: brand?.querySelector('.gaia-brand-name')?.textContent.trim() ?? null,
    nameUnderLogo: Boolean(brand?.hasAttribute('data-with-name')),
    logo: logo ? { src: logo.src, loaded: logo.complete && logo.naturalWidth > 0 } : null,
    accent: getComputedStyle(document.querySelector('.gaia-screen') ?? document.body).getPropertyValue('--gaia-accent').trim(),
  };
});

// Why a screen of the application fails, as it does not show the apparence of its pass, or null when it
// shows it (`shown`, as shownApparence reads it): its name, its logo (one that loads, or one whose address
// fails, which the page may also have taken out; the logo for a light background in place of a logo too
// clear) and its couleur primaire, corrected.
export function apparenceFailure(shown, apparence) {
  const problems = [];
  if (shown.name !== apparence.entreprise) problems.push(`nom « ${shown.name ?? 'absent'} », attendu « ${apparence.entreprise} »`);
  const logo = shownLogo(apparence);
  if (!logo && shown.logo) problems.push(`logo « ${shown.logo.src} », attendu aucun`);
  // A logo that fails may be taken out of the page once it has failed, so that it leaves no room (#252).
  const expectedLogo = logo && (logo.svg || shown.logo) ? logo : null;
  if (expectedLogo && shown.logo?.src !== logo.url) problems.push(`logo « ${shown.logo?.src ?? 'absent'} », attendu « ${logo.url} »`);
  else if (expectedLogo && shown.logo.loaded !== Boolean(logo.svg)) problems.push(`logo ${shown.logo.loaded ? 'chargé' : 'non chargé'}, attendu ${logo.svg ? 'chargé' : 'en échec'}`);
  // The name under the logo shows only with a logo that loads (#235).
  const nameUnderLogo = Boolean(apparence.nomSousLogo && logo?.svg);
  if (shown.nameUnderLogo !== nameUnderLogo) problems.push(nameUnderLogo ? 'nom absent sous le logo' : 'nom sous le logo, attendu le logo seul');
  const painted = paintedPrimary(apparence.couleurPrimaire);
  if (shown.accent.toUpperCase() !== painted) {
    const corrected = painted === apparence.couleurPrimaire.toUpperCase() ? '' : `, la couleur corrigée de « ${apparence.couleurPrimaire} »`;
    problems.push(`couleur primaire « ${shown.accent || 'absente'} », attendu « ${painted} »${corrected}`);
  }
  return problems.length ? `l’écran n’affiche pas l’apparence « ${apparence.nom} » : ${problems.join(', ')}.` : null;
}

// Why a screen of the console fournisseur fails, as it does not show Gaia's theme, or null when it shows it:
// whatever the pass, its couleur primaire is nuit.
export function consoleFailure(shown) {
  const nuit = gaiaParDefaut.couleurPrimaire;
  return shown.accent.toLowerCase() === nuit.toLowerCase() ? null
    : `l’écran n’affiche pas le thème de Gaia : couleur primaire « ${shown.accent || 'absente'} », attendu « ${nuit} ».`;
}

// The colours of the displayed espace that stand for palette colours of DESIGN.md: its couleur primaire
// corrigée for nuit, and for each nuance de marque (`nuances`, the names of the palette colours that follow
// the hue of the couleur primaire) the shade the apparence module derives from its couleur primaire at the
// lightness of that colour, as the theme of the espace does (packages/ui/src/theme.ts). Under Gaia par défaut,
// they are the palette colours themselves. survol-principal, the hover of a primary button, is its couleur
// primaire corrigée mixed towards the colour of its text (or the other way), as its theme sets it, if DESIGN.md
// names it.
export function shadesOf(couleurPrimaire, colors, nuances) {
  const shades = { nuit: paintedPrimary(couleurPrimaire) };
  if (typeof colors['survol-principal'] === 'string') {
    shades['survol-principal'] = rgbToHex(hexToRgb(brandActionPalette(correctedPrimary(couleurPrimaire)).hover));
  }
  const shade = brandShades(couleurPrimaire);
  for (const token of nuances) {
    if (typeof colors[token] === 'string' && isHexColour(colors[token])) shades[token] = rgbToHex(hexToRgb(shade(colors[token])));
  }
  return shades;
}

// The colour of a text on the couleur primaire corrigée of the espace: the one its theme sets on its primary
// buttons, white or black, whichever reads better on it (packages/provisioning/src/appearance.js). Under Gaia
// par défaut, blanc.
export const textOnPrimary = (couleurPrimaire) => rgbToHex(hexToRgb(brandActionPalette(correctedPrimary(couleurPrimaire)).foreground));
