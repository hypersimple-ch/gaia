// The planted drift of the rendered design check's test (design-drift.integration.mjs): how a finding is told
// from another, and which findings a planted copy adds to those of the unmodified copy, and the drift it plants.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { labelOf, screenEntry } from '../../scripts/check-design/ratchet.mjs';

// A finding as the test tells it, the way the design ratchet does (scripts/check-design/ratchet.mjs): by its
// rule, its screen, its component (or, without one, its element, without the ids React generates nor the
// numbers it shows) and its apparence, with forced colours or not; a finding on a line of DESIGN.md by its
// rule and its component, or the selector of its exception. Not by its state, its width, its message, its
// line or its place in the output.
export const keyOf = (finding) => labelOf(screenEntry(finding));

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
  // A text clipped by its box, which the check measures at 390 and 1366 px.
  { rule: 'texte-coupe', element: 'p#derive-texte « Texte planté trop long pour sa boîte »', under: notForced },
  // A selection indicator drawn in a couleur primaire of its own, paler than the theme of an espace lets one
  // be: #FFF3B0 on white is 1,12:1, below 1,3:1. Drawn in the couleur primaire of the pass, it would be silent
  // under every apparence: the palest, Jaune, is 1,58:1.
  { rule: 'contraste-selection', element: 'span#derive-selection', under: notForced },
  // The planted link shows the ring the browser draws (outline-style: auto), in place of the application's, and
  // the planted block, which clips what passes its edges, cuts that ring on its left. The focus is not measured
  // under forced colours.
  { rule: 'focus-coupe', element: 'a#derive-sans-fiche « Lien planté »', under: notForced },
  { rule: 'focus-navigateur', element: 'a#derive-sans-fiche « Lien planté »', under: notForced },
  // Under the pointer, the planted link turns #FFF3B0, 1,12:1 on white: an illegible hover. The pointer goes
  // over each control at 1366 px, but not under forced colours.
  { rule: 'contraste-texte', element: 'a#derive-sans-fiche « Lien planté »', under: notForced },
];

// The findings the planted copy must add, over the passes of one part of the check.
export const expectedDrift = (passes) => passes.flatMap((pass) => drifts.filter(({ under }) => under(pass))
  .map(({ rule, component = null, element = null }) => ({
    rule, ecran: 'connexion', component, element, apparence: pass.apparence.nom, couleursForcees: pass.forcedColours,
  })));

// The page the drift is planted in, from the root of a checkout: the connexion screen of the application.
export const plantedPage = 'apps/web/app/(tenant)/connexion/page.tsx';

// The drift as it is planted, at the end of the connexion panel: one element per drift (see `drifts`), a
// rule that rounds the large primary buttons of this panel only, one that passes a pale couleur primaire
// to the selection indicator alone, as the theme of an espace passes its own to a screen, two that give
// the planted link the ring of the browser and make the planted block cut it, and two that give the planted
// link the colour of the text around it and make it illegible under the pointer (in the stylesheet: a colour of
// its style attribute would win over its :hover rule). In a block of its own: under the panel, a link would take
// its links' look.
const plant = `      <div id="derive">
        <style>{\`.auth-panel:has(#derive) .gaia-action-button[data-variant="primary"][data-size="lg"] { border-radius: 4px; } #derive-selection { --gaia-accent: #FFF3B0; } #derive { overflow: hidden; } #derive-sans-fiche:focus-visible { outline-style: auto; } #derive-sans-fiche { color: inherit; } #derive-sans-fiche:hover { color: #FFF3B0; }\`}</style>
        <span id="derive-nuit" style={{ display: "block", height: 2, background: "#263E6C" }} />
        <a id="derive-sans-fiche" href="#derive">Lien planté</a>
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
