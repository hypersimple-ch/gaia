// The planted drift of the rendered design check's test (design-drift.integration.mjs): how a finding is told
// from another, and which findings a planted copy adds to those of the unmodified copy, and the drift it plants.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// A finding as the test tells it: by its rule, its screen, its component (or, without one, its element) and
// its apparence, with forced colours or not; a finding on a line of DESIGN.md by its rule, its line and its
// component. Not by its state, its width, its message or its place in the output. The ids React and React
// Aria generate change from one render to the next, and with the elements around them; the numbers an
// element shows (a time, a date) change between two runs: neither tells it apart.
export function keyOf({ rule, ecran, component, element, apparence, couleursForcees, file, line }) {
  if (!ecran) return [rule, `${file}:${line}`, ...(component ? [component] : [])].join(' · ');
  const what = component ?? element?.replace(/#[^\s.«]*(?:react-aria|_[rR]_)[^\s.«]*/g, '#(généré)').replace(/\d+/g, '0');
  return [rule, ecran, what, couleursForcees ? `${apparence}, couleurs forcées` : apparence].join(' · ');
}

// What the planted copy adds to the unmodified copy (`baseline`), against what was planted (`expected`): the
// planted findings it does not add (`missing`), the findings it adds that were not planted (`extra`), and the
// planted findings the unmodified copy already reports (`masked`), which the test cannot tell, and which are
// therefore missing too.
export function compareDrift({ baseline, planted, expected }) {
  const before = new Set(baseline.map(keyOf));
  const added = new Set(planted.map(keyOf).filter((key) => !before.has(key)));
  const wanted = new Set(expected.map(keyOf));
  return {
    missing: [...wanted].filter((key) => !added.has(key)),
    extra: [...added].filter((key) => !wanted.has(key)),
    masked: [...wanted].filter((key) => before.has(key)),
  };
}

// The drift planted on the connexion screen, and the findings each brings: its rule, its component or its
// element (as the check names it), and under which passes. Under forced colours, only the rule of forced
// colours applies; under Gaia par défaut, nuit is the couleur primaire itself.
const notForced = ({ forcedColours }) => !forcedColours;
export const drifts = [
  // The large primary buttons of the screen with a radius of 4px instead of rounded.controle.
  { rule: 'rayon', component: 'button-primary-large', under: notForced },
  // A literal nuit, which stays nuit whatever the couleur primaire of the espace.
  { rule: 'apparence', element: 'span#derive-nuit', under: (pass) => notForced(pass) && pass.apparence.nom !== 'Gaia par défaut' },
  // A link no component entry describes.
  { rule: 'sans-fiche', element: 'a#derive-sans-fiche « Lien planté »', under: notForced },
  // A text clipped by its box, which the check measures at 390 px.
  { rule: 'texte-coupe', element: 'p#derive-texte « Texte planté trop long pour sa boîte »', under: notForced },
  // A selection indicator drawn in the couleur primaire alone: #F2C94C on white is 1,6:1. Rouge (4,5:1) and
  // Gris (3,4:1) stay above 3:1.
  { rule: 'contraste-selection', element: 'span#derive-selection', under: (pass) => notForced(pass) && pass.apparence.nom === 'Jaune' },
];

// The findings the planted copy must add, over the passes of one part of the check.
export const expectedDrift = (passes) => passes.flatMap((pass) => drifts.filter(({ under }) => under(pass))
  .map(({ rule, component = null, element = null }) => ({
    rule, ecran: 'connexion', component, element, apparence: pass.apparence.nom, couleursForcees: pass.forcedColours,
  })));

// The page the drift is planted in, from the root of a checkout: the connexion screen of the application.
export const plantedPage = 'apps/web/app/(tenant)/connexion/page.tsx';

// The drift as it is planted, at the end of the connexion panel: one element per drift (see `drifts`), and
// a rule that rounds the large primary buttons of this panel only. In a block of its own: under the panel,
// a link would take its links' look.
const plant = `      <div id="derive">
        <style>{\`.auth-panel:has(#derive) .gaia-action-button[data-variant="primary"][data-size="lg"] { border-radius: 4px; }\`}</style>
        <span id="derive-nuit" style={{ display: "block", height: 2, background: "#263E6C" }} />
        <a id="derive-sans-fiche" href="#derive" style={{ color: "inherit" }}>Lien planté</a>
        <p id="derive-texte" style={{ maxWidth: "4rem", overflow: "hidden", whiteSpace: "nowrap" }}>Texte planté trop long pour sa boîte</p>
        <span id="derive-selection" aria-current="true" style={{ display: "block", width: 32, height: 4, background: "var(--gaia-accent)" }} />
      </div>
`;

// The end of the connexion panel, where the drift goes.
const panelEnd = '    </GaiaPanel>';

// Plants the drift in the connexion page of the checkout at `root`. A page whose panel cannot be found once
// stops the test: planting nothing would pass as a check that finds nothing.
export function plantDrift(root) {
  const file = join(root, plantedPage);
  const source = readFileSync(file, 'utf8');
  if (source.split(panelEnd).length !== 2) {
    throw Error(`${plantedPage} : la fin du panneau de connexion (« ${panelEnd.trim()} ») n’y figure pas une seule fois ; la dérive ne peut pas y être plantée.`);
  }
  writeFileSync(file, source.replace(panelEnd, `${plant}${panelEnd}`));
}
