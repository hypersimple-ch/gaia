// Lightweight metadata shared across the rendered design check, the ratchet, the verification page,
// and preview scripts. Contains no Playwright drivers or screen definitions.
import { apparences, gaiaParDefaut } from './apparences.mjs';

// A phone and a laptop: every state is shown at both widths, unless it exists at only one of them.
export const viewports = [{ width: 390, height: 844 }, { width: 1366, height: 768 }];

// A large screen, where the console and the administration must stretch nothing (DESIGN.md, #320): a screen
// that says so (`grandEcran`) is also shown at its width, in each state shown on a laptop, under Gaia par
// défaut without forced colours only.
export const grandEcran = { width: 1920, height: 1080 };

// The widths a state of the plan is shown at, in a pass.
export function viewportsOf({ largeurs, grandEcran: large }, { apparence, forcedColours }) {
  const shown = viewports.filter(({ width }) => largeurs.includes(width));
  const laptop = viewports.at(-1).width;
  return large && largeurs.includes(laptop) && apparence === gaiaParDefaut && !forcedColours ? [...shown, grandEcran] : shown;
}

// Every state a screen can take.
export const states = ['repos', 'chargement', 'attente', 'erreur sous un champ', 'vide', 'réussite', 'accès retiré',
  'dialogue ouvert', 'menu ouvert'];

// How a state is named, with its variant if it has one: « erreur sous un champ, adresse ».
export const stateLabel = ({ etat, variante }) => (variante ? `${etat}, ${variante}` : etat);

// A pass over the screens, as findings and screenshots name it: an apparence, with forced colours or not.
export const passLabel = ({ apparence, forcedColours, couleursForcees }) => {
  const name = typeof apparence === 'string' ? apparence : apparence.nom;
  const forced = forcedColours ?? couleursForcees ?? false;
  return forced ? `${name}, couleurs forcées` : name;
};

// The file name of the screenshot of a state of a screen, in a pass (the name of its apparence, with forced
// colours or not), at a width: it reads as screen, state (and its variant), apparence (and forced colours)
// and width, without accents, spaces or punctuation (`connexion_repos_gaia-par-defaut_390px.png`).
const slug = (text) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const captureName = ({ ecran, etat, variante }, { apparence, couleursForcees }, largeur) =>
  `${[ecran, stateLabel({ etat, variante }), apparence, ...(couleursForcees ? ['couleurs forcées'] : [])].map(slug).join('_')}_${largeur}px.png`;

// The passes over the screens: each apparence once, and Gaia par défaut a second time under forced-colours
// emulation, as Windows shows it to those who need it: backgrounds disappear, and only the rule of forced
// colours applies.
export const passes = apparences.flatMap((apparence) => [{ apparence, forcedColours: false },
  ...(apparence === gaiaParDefaut ? [{ apparence, forcedColours: true }] : [])]);

// Who a screen can be shown to, signed in: the people the espace is prepared with.
export const sessions = ['administrateur', 'membre'];
