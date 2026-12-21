// How the planted-drift test of the rendered design check (design-drift.integration.mjs) tells the findings
// the planted drift adds from the others, and plants it. No browser, no Docker.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { shardOf } from '../../scripts/check-design/screens.mjs';
import { compareDrift, expectedDrift, keyOf, plantDrift, plantedPage } from './design-drift.mjs';

const repository = fileURLToPath(new URL('../../', import.meta.url));

// A finding as `pnpm check:design:screen --json` writes it.
const finding = (fields) => ({
  rule: 'rayon', ecran: 'connexion', etat: 'repos', variante: null, apparence: 'Jaune', couleursForcees: false, largeur: 390,
  component: null, element: null, selector: null, file: null, line: null, ...fields,
});
const radius = { rule: 'rayon', ecran: 'connexion', component: 'button-primary-large', apparence: 'Jaune' };

test('a planted finding is found whatever the state, width and message, once or many times', () => {
  const baseline = [finding({ rule: 'texte-coupe', ecran: 'journal', element: 'td « Lundi »' })];
  const planted = [...baseline,
    finding({ ...radius, etat: 'repos', largeur: 390, message: 'rayon : trouvé « 4px »' }),
    finding({ ...radius, etat: 'attente', largeur: 1366, message: 'autre formulation' })];
  assert.deepEqual(compareDrift({ baseline, planted, expected: [radius] }), { missing: [], extra: [], masked: [] });
});

test('a planted finding the planted copy does not report is missing', () => {
  const result = compareDrift({ baseline: [], planted: [], expected: [radius] });
  assert.deepEqual(result.missing, ['rayon · connexion · button-primary-large · Jaune']);
});

test('a finding under another apparence, on another screen or with forced colours is not the planted one', () => {
  const planted = [
    finding({ ...radius, apparence: 'Rouge' }),
    finding({ ...radius, ecran: 'invitation' }),
    finding({ ...radius, couleursForcees: true }),
  ];
  const result = compareDrift({ baseline: [], planted, expected: [radius] });
  assert.deepEqual(result.missing, ['rayon · connexion · button-primary-large · Jaune']);
  assert.deepEqual(result.extra, [
    'rayon · connexion · button-primary-large · Rouge',
    'rayon · invitation · button-primary-large · Jaune',
    'rayon · connexion · button-primary-large · Jaune, couleurs forcées',
  ]);
});

test('a finding neither planted nor reported on the unmodified copy is extra; one reported there is not', () => {
  const known = finding({ rule: 'contraste-texte', ecran: 'chat privé', element: 'p.secondary « Aucune conversation »' });
  const planted = [known, finding(radius),
    finding({ rule: 'contraste-focus', ecran: 'connexion', element: 'a#derive-sans-fiche « Lien planté »' })];
  const result = compareDrift({ baseline: [known], planted, expected: [radius] });
  assert.deepEqual(result.extra, ['contraste-focus · connexion · a#derive-sans-fiche « Lien planté » · Jaune']);
});

test('an element is the same whatever the numbers it shows: a time or a date changes between the two runs', () => {
  const at = (time) => finding({ rule: 'contraste-texte', ecran: 'administration journal', element: `td « 08.12.2026 ${time} »` });
  const result = compareDrift({ baseline: [at('10:02')], planted: [at('10:31')], expected: [] });
  assert.deepEqual(result, { missing: [], extra: [], masked: [] });
});

test('an element is the same whatever id React gives it: planting changes the ids of the elements around it', () => {
  const field = (id) => finding({ rule: 'couleurs-forcees', ecran: 'connexion', apparence: 'Gaia par défaut', couleursForcees: true,
    element: `button#${id}.gaia-button.gaia-icon-button « Afficher : mot de passe »` });
  const result = compareDrift({ baseline: [field('react-aria6616837711-_r_c_')], planted: [field('react-aria5996891352-_r_d_'), field('_R_4uav5uivb_')], expected: [] });
  assert.deepEqual(result, { missing: [], extra: [], masked: [] });
});

test('a planted finding the unmodified copy already reports cannot be told: it is masked, and missing', () => {
  const result = compareDrift({ baseline: [finding(radius)], planted: [finding(radius)], expected: [radius] });
  assert.deepEqual(result.masked, ['rayon · connexion · button-primary-large · Jaune']);
  assert.deepEqual(result.missing, ['rayon · connexion · button-primary-large · Jaune']);
});

test('a finding on a line of DESIGN.md is told by its rule and its component or the selector of its exception, whatever its line', () => {
  const unseen = { rule: 'non-affichee', ecran: null, apparence: null, component: 'tooltip', file: 'DESIGN.md', line: 295 };
  const useless = { rule: 'exception', ecran: null, apparence: null, selector: '.google', file: 'DESIGN.md', line: 12 };
  const result = compareDrift({
    baseline: [finding(unseen), finding(useless)],
    planted: [finding({ ...unseen, line: 296 }), finding({ ...unseen, component: 'menu', line: 297 }), finding({ ...useless, line: 13 }), finding({ ...useless, selector: '.apple', line: 14 })],
    expected: [],
  });
  assert.deepEqual(result.extra, ['non-affichee · DESIGN.md · menu', 'exception · DESIGN.md · .apple']);
});

test('each part of the check expects the planted drift under its own apparences, and none under forced colours', () => {
  const keys = (shard) => expectedDrift(shardOf(shard).passes).map(keyOf).sort();
  const radius = (apparence) => `rayon · connexion · button-primary-large · ${apparence}`;
  const nuit = (apparence) => `apparence · connexion · span#derive-nuit · ${apparence}`;
  const link = (apparence) => `sans-fiche · connexion · a#derive-sans-fiche « Lien planté » · ${apparence}`;
  const clipped = (apparence) => `texte-coupe · connexion · p#derive-texte « Texte planté trop long pour sa boîte » · ${apparence}`;
  const selection = (apparence) => `contraste-selection · connexion · span#derive-selection · ${apparence}`;
  // The planted link also shows the ring of the browser, which the planted block cuts on its left,
  // and turns illegible under the pointer.
  const ring = (apparence) => [`focus-coupe · connexion · a#derive-sans-fiche « Lien planté » · ${apparence}`,
    `focus-navigateur · connexion · a#derive-sans-fiche « Lien planté » · ${apparence}`,
    `contraste-texte · connexion · a#derive-sans-fiche « Lien planté » · ${apparence}`];
  // Part 1: Gaia par défaut and Presque noir; part 2: Gaia par défaut with forced colours, and Rouge; part 3:
  // Jaune and Gris. Under Gaia par défaut, nuit is the couleur primaire. The selection indicator is planted
  // with a couleur primaire of its own, below 1.3:1 on white whatever the apparence. The focus is not measured
  // under forced colours.
  assert.deepEqual(keys('1/3'), [nuit('Presque noir'), radius('Gaia par défaut'), radius('Presque noir'),
    link('Gaia par défaut'), link('Presque noir'), clipped('Gaia par défaut'), clipped('Presque noir'),
    selection('Gaia par défaut'), selection('Presque noir'), ...ring('Gaia par défaut'), ...ring('Presque noir')].sort());
  assert.deepEqual(keys('2/3'), [nuit('Rouge'), radius('Rouge'), link('Rouge'), clipped('Rouge'), selection('Rouge'), ...ring('Rouge')].sort());
  assert.deepEqual(keys('3/3'), [nuit('Jaune'), nuit('Gris'), selection('Jaune'), selection('Gris'), radius('Jaune'), radius('Gris'),
    link('Jaune'), link('Gris'), clipped('Jaune'), clipped('Gris'), ...ring('Jaune'), ...ring('Gris')].sort());
  assert.equal(expectedDrift(shardOf().passes).length, 8 + 7 + 8 + 8 + 8);
});

test('the drift is planted in the connexion page of a copy, once, and only there', () => {
  const root = mkdtempSync(join(tmpdir(), 'gaia-design-drift-unit-'));
  try {
    const page = join(root, plantedPage);
    mkdirSync(dirname(page), { recursive: true });
    const source = readFileSync(join(repository, plantedPage), 'utf8');
    writeFileSync(page, source);
    plantDrift(root);
    const planted = readFileSync(page, 'utf8');
    assert.notEqual(planted, source);
    for (const id of ['derive-nuit', 'derive-sans-fiche', 'derive-texte', 'derive-selection']) {
      assert.equal(planted.split(`id="${id}"`).length, 2, id);
    }
    // The large primary buttons of this screen only: the rule names the planted block.
    assert.match(planted, /\.auth-panel:has\(#derive\) \.gaia-action-button\[data-variant="primary"\]\[data-size="lg"\] \{ border-radius: 4px; \}/);
    // The selection indicator is drawn in the couleur primaire in force on it, one of its own: #FFF3B0, which
    // is 1.12:1 on white, below the 1.3:1 the theme of an espace keeps.
    assert.match(planted, /#derive-selection \{ --gaia-accent: #FFF3B0; \}/);
    assert.match(planted, /id="derive-selection" aria-current="true" style=\{\{[^}]*background: "var\(--gaia-accent\)"/);
    // The planted link shows the ring of the browser, and the planted block, which clips what passes it, cuts it.
    assert.match(planted, /#derive \{ overflow: hidden; \} #derive-sans-fiche:focus-visible \{ outline-style: auto; \}/);
    // Under the pointer, it turns #FFF3B0, 1.12:1 on white. At rest it takes the colour of the text around it,
    // from the stylesheet: a colour of its own style attribute would win over its :hover rule.
    assert.match(planted, /#derive-sans-fiche \{ color: inherit; \} #derive-sans-fiche:hover \{ color: #FFF3B0; \}/);
    assert.match(planted, /<a id="derive-sans-fiche" href="#derive">/);
    assert.equal(readFileSync(join(repository, plantedPage), 'utf8'), source);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a connexion page the drift cannot be planted in stops the test, rather than plant nothing', () => {
  const root = mkdtempSync(join(tmpdir(), 'gaia-design-drift-unit-'));
  try {
    const page = join(root, plantedPage);
    mkdirSync(dirname(page), { recursive: true });
    writeFileSync(page, 'export default function SignInPage() { return null; }\n');
    assert.throws(() => plantDrift(root), /connexion/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
