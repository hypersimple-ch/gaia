// The design ratchet as a command: given the findings of the design checks (their --json), the list of known
// findings of the branch and that of the base branch, in disposable folders, it fails on any finding the list
// does not hold, on any entry the base branch does not hold, and on any entry no longer found. A finding of
// the rendered check that the list already holds on another screen is inherited: --inherit adds it to the
// list, and the base branch lets it in. No browser, no Docker.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { consoleScreens } from '../../scripts/check-design/console-screens.mjs';
import { formatList, readList, runRatchet } from '../../scripts/check-design/ratchet.mjs';
import { screens } from '../../scripts/check-design/screens.mjs';

const command = fileURLToPath(new URL('../../scripts/check-design-ratchet.mjs', import.meta.url));
const listFile = 'design-ecarts-connus.json';

const folder = (t) => {
  const path = mkdtempSync(join(tmpdir(), 'gaia check-design-ratchet-'));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
};

// A finding as `pnpm check:design --json` writes it.
const inCode = (fields) => ({ rule: 'couleur', file: 'apps/web/app/page.tsx', line: 12, value: '#123456', message: 'couleur « #123456 » hors palette.', ...fields });

// A finding as `pnpm check:design:screen --json` writes it.
const onScreen = (fields) => ({
  rule: 'rayon', ecran: 'connexion', etat: 'repos', variante: null, apparence: 'Jaune', couleursForcees: false, largeur: 390,
  component: 'button-primary-large', element: null, selector: null, file: null, line: null, message: 'rayon : trouvé « 4px », attendu « 999px ».', ...fields,
});

// A list of known findings, as the repository keeps it.
const listOf = ({ code = [], screen = [] } = {}) => JSON.stringify({ 'check:design': code, 'check:design:screen': screen });

// Runs the ratchet in-process via runRatchet() on a disposable checkout that holds the list of the branch
// (`list`) and its DESIGN.md (`design`), with the findings of each check it is given (`code`, `screen`), the
// part of the rendered check they come from (`shard`) and the folder of the base branch (`base`). Returns
// the exit status, Markdown summary, stderr-equivalent error, and the list as it left it.
function ratchet(t, { list, design, code, screen, shard, base, prune = false, options: more = [], env = {} }) {
  const root = folder(t);
  if (list !== undefined) writeFileSync(join(root, listFile), list);
  if (design !== undefined) writeFileSync(join(root, 'DESIGN.md'), design);
  let codeFile, screenFile, baseFolder, inherit = false;
  const ecran = [];
  for (const [name, findings] of Object.entries({ code, screen })) {
    if (findings === undefined) continue;
    const file = join(root, `${name}.json`);
    writeFileSync(file, JSON.stringify(findings));
    if (name === 'code') codeFile = file;
    else screenFile = file;
  }
  if (base) {
    baseFolder = folder(t);
    if (base.list !== undefined) writeFileSync(join(baseFolder, listFile), base.list);
    if (base.design !== undefined) writeFileSync(join(baseFolder, 'DESIGN.md'), base.design);
  }
  for (const flag of more) {
    if (flag === '--inherit') inherit = true;
    else if (flag === '--code=') codeFile = '';
    else if (flag === '--screen=') screenFile = '';
    else if (flag === '--base=') baseFolder = '';
    else if (flag.startsWith('--ecran=')) ecran.push(flag.slice('--ecran='.length));
    else {
      // Unknown or malformed CLI flags (like bare --ecran) run through the CLI adapter.
      const args = [
        ...(codeFile !== undefined ? [`--code=${codeFile}`] : []),
        ...(screenFile !== undefined ? [`--screen=${screenFile}`] : []),
        ...(shard ? [`--shard=${shard}`] : []),
        ...(baseFolder !== undefined ? [`--base=${baseFolder}`] : []),
        ...(prune ? ['--prune'] : []),
        ...more,
        root,
      ];
      const result = spawnSync(process.execPath, [command, ...args], { encoding: 'utf8', env: { ...process.env, ...env } });
      let left;
      try { left = readFileSync(join(root, listFile), 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      return { status: result.status, summary: result.stdout, stdout: result.stdout, stderr: result.stderr, left };
    }
  }
  const result = runRatchet({
    root, codeFile, screenFile, shard, ecran, base: baseFolder, prune, inherit, screens, consoleScreens,
  });
  let left;
  try { left = readFileSync(join(root, listFile), 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const stdout = env.GITHUB_ACTIONS === 'true' && result.annotation
    ? `${result.summary}\n${result.annotation}\n`
    : result.summary;
  const stderr = result.error ? `Cliquet du design impossible : ${result.error}\n` : '';
  return { status: result.exitCode, summary: result.summary, stdout, stderr, left };
}

const known = { rule: 'couleur', file: 'apps/web/app/page.tsx', value: '#123456' };

test('a finding the list holds passes; a finding it does not hold fails, and the summary names it', (t) => {
  const list = listOf({ code: [known] });

  const same = ratchet(t, { list, code: [inCode()] });
  assert.equal(same.status, 0, same.stderr);
  assert.match(same.summary, /aucun nouvel écart/);

  const added = ratchet(t, { list, code: [inCode(), inCode({ rule: 'rayon', file: 'apps/provider/app/table.tsx', line: 3, value: '13px', message: 'rayon « 13px » hors de DESIGN.md.' })] });
  assert.equal(added.status, 1);
  assert.match(added.summary, /1 nouvel écart/);
  // The whole finding: what tells it apart, where it is, and what the check says of it.
  assert.match(added.summary, /rayon · apps\/provider\/app\/table\.tsx · 13px/);
  assert.match(added.summary, /apps\/provider\/app\/table\.tsx:3/);
  assert.match(added.summary, /rayon « 13px » hors de DESIGN\.md\./);
  assert.doesNotMatch(added.summary, /#123456/);
});

test('a finding that moved to another line, or found on several, is the one the list holds: silent', (t) => {
  const result = ratchet(t, { list: listOf({ code: [known] }), code: [inCode({ line: 40 }), inCode({ line: 97, message: 'autre formulation' })] });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.summary, /aucun nouvel écart/);
});

test('an entry no longer found fails, and the summary names it as one to remove', (t) => {
  const fixed = { rule: 'ombre', file: 'apps/web/app/card.css', value: '0 1px 2px #000' };
  const result = ratchet(t, { list: listOf({ code: [known, fixed] }), code: [inCode()] });
  assert.equal(result.status, 1);
  assert.match(result.summary, /1 entrée à retirer/);
  assert.match(result.summary, /ombre · apps\/web\/app\/card\.css · 0 1px 2px #000/);
  assert.match(result.summary, /--prune/);
  assert.doesNotMatch(result.summary, /#123456/);
  // Nothing rewrites the list unless asked.
  assert.equal(result.left, listOf({ code: [known, fixed] }));
});

test('--prune rewrites the list without the entries no longer found, and never adds a finding to it', (t) => {
  const fixed = { rule: 'ombre', file: 'apps/web/app/card.css', value: '0 1px 2px #000' };
  const added = inCode({ rule: 'rayon', file: 'apps/provider/app/table.tsx', line: 3, value: '13px' });
  const screen = [{ rule: 'rayon', ecran: 'connexion', component: 'button-primary-large', apparence: 'Jaune', couleursForcees: false }];
  const list = listOf({ code: [fixed, known], screen });

  const pruned = ratchet(t, { list, code: [inCode()], prune: true });
  assert.equal(pruned.status, 0, pruned.stderr);
  assert.match(pruned.summary, /1 entrée retirée/);
  assert.match(pruned.summary, /ombre · apps\/web\/app\/card\.css · 0 1px 2px #000/);
  // The list of the other check is left as it was.
  assert.deepEqual(JSON.parse(pruned.left), { 'check:design': [known], 'check:design:screen': screen });
  // One entry per line, so that a pull request shows which entries it removes.
  assert.equal(pruned.left, [
    '{',
    '  "check:design": [',
    `    ${JSON.stringify(known)}`,
    '  ],',
    '  "check:design:screen": [',
    `    ${JSON.stringify(screen[0])}`,
    '  ]',
    '}',
    '',
  ].join('\n'));

  const stillNew = ratchet(t, { list, code: [inCode(), added], prune: true });
  assert.equal(stillNew.status, 1);
  assert.match(stillNew.summary, /1 nouvel écart/);
  assert.deepEqual(JSON.parse(stillNew.left), { 'check:design': [known], 'check:design:screen': screen });

  // Nothing to remove: the list is not rewritten, even written another way.
  const untouched = ratchet(t, { list: listOf({ code: [known] }), code: [inCode()], prune: true });
  assert.equal(untouched.status, 0, untouched.stderr);
  assert.equal(untouched.left, listOf({ code: [known] }));
});

const radius = { rule: 'rayon', ecran: 'connexion', component: 'button-primary-large', apparence: 'Jaune', couleursForcees: false };

test('a finding on a screen is told by its rule, screen, component entry and pass, whatever its state, width and message', (t) => {
  const list = listOf({ screen: [radius] });

  const same = ratchet(t, { list, screen: [onScreen(), onScreen({ etat: 'attente', variante: 'envoi', largeur: 1366, message: 'autre formulation' })] });
  assert.equal(same.status, 0, same.stderr);
  assert.match(same.summary, /aucun nouvel écart/);

  const others = ratchet(t, { list, screen: [onScreen(),
    onScreen({ apparence: 'Rouge', etat: 'attente', largeur: 1366 }), onScreen({ apparence: 'Rouge' }),
    onScreen({ ecran: 'invitation' }),
    onScreen({ apparence: 'Gaia par défaut', couleursForcees: true, rule: 'couleurs-forcees' })] });
  assert.equal(others.status, 1);
  // Another pass or another rule is a new finding; another screen alone is not in the list either, but
  // inherited from the screen the list holds it on.
  assert.match(others.summary, /2 nouveaux écarts/);
  // Where it shows first, what the check says of it, and how many more times it shows.
  assert.match(others.summary, /`rayon · connexion · button-primary-large · Rouge` — connexion \(attente, Rouge, 1366 px\) : rayon : trouvé « 4px », attendu « 999px »\. \(et 1 autre état ou largeur\)/);
  assert.match(others.summary, /`couleurs-forcees · connexion · button-primary-large · Gaia par défaut, couleurs forcées`/);
  assert.match(others.summary, /1 écart hérité/);
  assert.match(others.summary, /`rayon · invitation · button-primary-large · Jaune`.* Déjà connu sur « connexion »\./);
});

test('an element without a component entry is the same whatever the ids React gives it and the numbers it shows', (t) => {
  const list = listOf({ screen: [
    { rule: 'couleurs-forcees', ecran: 'connexion', element: 'button#(généré).gaia-button « Afficher : mot de passe »', apparence: 'Gaia par défaut', couleursForcees: true },
    { rule: 'contraste-texte', ecran: 'administration journal', element: 'td « 0.0.0 0:0 »', apparence: 'Jaune', couleursForcees: false },
  ] });
  const field = (id) => onScreen({ rule: 'couleurs-forcees', apparence: 'Gaia par défaut', couleursForcees: true, component: null,
    element: `button#${id}.gaia-button « Afficher : mot de passe »` });
  const at = (time) => onScreen({ rule: 'contraste-texte', ecran: 'administration journal', component: null, element: `td « 08.12.2026 ${time} »` });

  const result = ratchet(t, { list, screen: [field('react-aria6616837711-_r_c_'), field('_R_4uav5uivb_'), at('10:02'), at('10:31')] });
  assert.equal(result.status, 0, result.summary);
});

test('an element without a component entry is the same whether its text holds a non-breaking space or an ordinary one', (t) => {
  const list = listOf({ screen: [
    { rule: 'couleurs-forcees', ecran: 'connexion', element: 'button#(généré).gaia-button « Afficher : mot de passe »', apparence: 'Gaia par défaut', couleursForcees: true },
  ] });
  const field = onScreen({ rule: 'couleurs-forcees', apparence: 'Gaia par défaut', couleursForcees: true, component: null,
    element: 'button#react-aria6616837711-_r_c_.gaia-button « Afficher\u00a0: mot de passe »' });

  const result = ratchet(t, { list, screen: [field] });
  assert.equal(result.status, 0, result.summary);
});

test('a finding on a line of DESIGN.md is told by its component entry or the selector of its exception, whatever its line', (t) => {
  const list = listOf({ screen: [{ rule: 'non-affichee', component: 'tooltip' }, { rule: 'exception', selector: '.google' }] });
  const onDesign = (fields) => onScreen({ ecran: null, etat: null, apparence: null, couleursForcees: null, largeur: null, component: null, file: 'DESIGN.md', ...fields });

  const moved = ratchet(t, { list, screen: [onDesign({ rule: 'non-affichee', component: 'tooltip', line: 301 }), onDesign({ rule: 'exception', selector: '.google', line: 12 })] });
  assert.equal(moved.status, 0, moved.summary);

  const other = ratchet(t, { list, screen: [onDesign({ rule: 'non-affichee', component: 'menu', line: 295, message: 'fiche « menu » : sur aucun écran.' }),
    onDesign({ rule: 'exception', selector: '.google', line: 12 })] });
  assert.equal(other.status, 1);
  assert.match(other.summary, /`non-affichee · DESIGN\.md · menu` — DESIGN\.md:295 : fiche « menu » : sur aucun écran\./);
  assert.match(other.summary, /1 entrée à retirer/);
  assert.match(other.summary, /`non-affichee · DESIGN\.md · tooltip`/);
});

test('a part of the rendered check compares only the entries of its own passes; the first alone judges those on DESIGN.md', (t) => {
  // Part 1 of 3 holds Gaia par défaut and Presque noir; part 2, Gaia par défaut with forced colours, and
  // Rouge; part 3, Jaune and Gris.
  const rouge = { ...radius, apparence: 'Rouge' };
  const forced = { rule: 'couleurs-forcees', ecran: 'connexion', component: 'button-primary-large', apparence: 'Gaia par défaut', couleursForcees: true };
  const gaia = { ...radius, apparence: 'Gaia par défaut' };
  const unseen = { rule: 'non-affichee', component: 'tooltip' };
  const gone = { ...radius, apparence: 'Apparence retirée' };
  const list = listOf({ screen: [radius, rouge, forced, gaia, unseen, gone] });
  const removed = (summary) => [...summary.matchAll(/^- `(.*)`$/gm)].map(([, label]) => label).sort();

  // Part 2 found what it knows: the entries of the other parts are not its own.
  const second = ratchet(t, { list, shard: '2/3', screen: [onScreen({ apparence: 'Rouge' }), onScreen({ rule: 'couleurs-forcees', apparence: 'Gaia par défaut', couleursForcees: true })] });
  assert.equal(second.status, 0, second.summary);
  assert.match(second.summary, /partie 2\/3/);

  // Each part names only its own entries to remove; the first, those of DESIGN.md and of a pass that no longer exists.
  const none = (shard) => ratchet(t, { list, shard, screen: [] });
  assert.deepEqual(removed(none('2/3').summary), ['couleurs-forcees · connexion · button-primary-large · Gaia par défaut, couleurs forcées', 'rayon · connexion · button-primary-large · Rouge']);
  assert.deepEqual(removed(none('3/3').summary), ['rayon · connexion · button-primary-large · Jaune']);
  assert.deepEqual(removed(none('1/3').summary), ['non-affichee · DESIGN.md · tooltip', 'rayon · connexion · button-primary-large · Apparence retirée', 'rayon · connexion · button-primary-large · Gaia par défaut']);
  assert.equal(removed(none(undefined).summary).length, 6);
  // The command the summary gives removes the entries of the part only: it names the part.
  assert.match(none('3/3').summary, /`pnpm check:design:ratchet --screen=<fichier> --shard=3\/3 --prune`/);
  assert.match(none(undefined).summary, /`pnpm check:design:ratchet --screen=<fichier> --prune`/);

  // A finding of a part is new even when another part knows the same under its own pass.
  const other = ratchet(t, { list: listOf({ screen: [radius] }), shard: '2/3', screen: [onScreen({ apparence: 'Rouge' })] });
  assert.equal(other.status, 1);
  assert.match(other.summary, /1 nouvel écart/);
  assert.doesNotMatch(other.summary, /à retirer/);

  // --prune removes only the entries of the part.
  const pruned = ratchet(t, { list, shard: '3/3', screen: [], prune: true });
  assert.equal(pruned.status, 0, pruned.summary);
  assert.deepEqual(JSON.parse(pruned.left)['check:design:screen'].length, 5);
  assert.ok(!pruned.left.includes('"Jaune"'));
});

test('the ratchet stops, in every mode, on what it cannot read: no findings, no list, an entry it would never find', (t) => {
  const cases = {
    'no findings given': { list: listOf() },
    'no list': { code: [] },
    'unreadable list': { list: '{', code: [] },
    'the findings of a check without a list': { list: JSON.stringify({ 'check:design:screen': [] }), code: [] },
    'a list of no check': { list: JSON.stringify({ 'check:design': [], 'check:design:ecran': [] }), code: [] },
    'an entry with a line': { list: listOf({ code: [{ ...known, line: 12 }] }), code: [] },
    'an entry without its value': { list: listOf({ code: [{ rule: 'couleur', file: 'apps/web/app/page.tsx' }] }), code: [] },
    'an entry twice': { list: listOf({ code: [known, known] }), code: [] },
    'an element with the id React gave it': { list: listOf({ screen: [{ rule: 'sans-fiche', ecran: 'connexion', element: 'a#react-aria123-_r_c_', apparence: 'Jaune', couleursForcees: false }] }), screen: [] },
    'a part without the rendered check': { list: listOf(), code: [], shard: '1/3' },
    'a part that does not exist': { list: listOf(), screen: [], shard: '4/3' },
    'findings without a file': { list: listOf(), options: ['--code='] },
    'findings of the rendered check without a file': { list: listOf(), options: ['--screen='] },
    'a base branch without a folder': { list: listOf(), design: designOf(), code: [], options: ['--base='] },
    'a base branch without DESIGN.md': { list: listOf(), design: designOf(), base: { list: listOf() }, code: [] },
    'a branch without DESIGN.md': { list: listOf(), base: { list: listOf(), design: designOf() }, code: [] },
  };
  for (const [name, options] of Object.entries(cases)) {
    for (const prune of [false, true]) {
      const result = ratchet(t, { ...options, prune });
      assert.equal(result.status, 2, `${name} : ${result.stdout}`);
      assert.match(result.stderr, /Cliquet du design impossible/, name);
      assert.equal(result.left, options.list, name);
    }
  }
});

test('an entry the list of the base branch does not hold fails, found or not: the list never gets longer', (t) => {
  const sneaked = { rule: 'rayon', file: 'apps/provider/app/table.tsx', value: '13px' };
  const base = { list: listOf({ code: [known], screen: [radius] }), design: '' };

  // The finding is in the list of the branch, so it is not new; but the list of the base branch does not hold it.
  const longer = ratchet(t, { list: listOf({ code: [known, sneaked], screen: [radius] }), design: '', base,
    code: [inCode(), inCode({ rule: 'rayon', file: 'apps/provider/app/table.tsx', line: 3, value: '13px' })] });
  assert.equal(longer.status, 1);
  assert.match(longer.summary, /1 entrée ajoutée/);
  assert.match(longer.summary, /`rayon · apps\/provider\/app\/table\.tsx · 13px`/);
  assert.match(longer.summary, /aucun nouvel écart/);

  // Both lists are compared, whatever the check whose findings are given.
  const other = ratchet(t, { list: listOf({ code: [known], screen: [radius, { ...radius, apparence: 'Rouge' }] }), design: '', base, code: [inCode()] });
  assert.equal(other.status, 1);
  assert.match(other.summary, /`rayon · connexion · button-primary-large · Rouge`/);

  // A shorter list, or the same written another way, passes.
  const shorter = ratchet(t, { list: listOf({ code: [known] }), design: '', base, code: [inCode()] });
  assert.equal(shorter.status, 0, shorter.summary);
  assert.match(shorter.summary, /Aucune entrée ajoutée/);
});

test('a check whose list is gone runs in --strict: the ratchet refuses its findings, judges the other, and the list never comes back', (t) => {
  const list = JSON.stringify({ 'check:design:screen': [radius] });

  const strict = ratchet(t, { list, code: [] });
  assert.equal(strict.status, 2);
  assert.match(strict.stderr, /pnpm check:design n’a plus de liste d’écarts connus dans design-ecarts-connus\.json : elle tourne en --strict, sans cliquet\./);

  const other = ratchet(t, { list, screen: [onScreen()] });
  assert.equal(other.status, 0, other.summary);
  assert.match(other.summary, /aucun nouvel écart/);

  // Against a base branch that still holds the list the branch removes: the list gets shorter.
  const removed = ratchet(t, { list, design: '', base: { list: listOf({ code: [known], screen: [radius] }), design: '' } });
  assert.equal(removed.status, 0, removed.summary);
  assert.match(removed.summary, /Aucune entrée ajoutée/);

  // A list the base branch no longer holds is a list that grows.
  const back = ratchet(t, { list: listOf({ code: [known], screen: [radius] }), design: '', base: { list, design: '' } });
  assert.equal(back.status, 1);
  assert.match(back.summary, /1 entrée ajoutée/);
  assert.match(back.summary, /`couleur · apps\/web\/app\/page\.tsx · #123456`/);

  // --prune leaves the file without the list it no longer has.
  const pruned = ratchet(t, { list: JSON.stringify({ 'check:design:screen': [radius, { ...radius, apparence: 'Rouge' }] }), screen: [onScreen()], prune: true });
  assert.equal(pruned.status, 0, pruned.summary);
  assert.equal(pruned.left, formatList({ screen: [radius] }));
  assert.equal(pruned.left, `{\n  "check:design:screen": [\n    ${JSON.stringify(radius)}\n  ]\n}\n`);
});

test('a base branch without a list yet has nothing to compare: the list is being created', (t) => {
  const result = ratchet(t, { list: listOf({ code: [known] }), design: '', base: { design: '' }, code: [inCode()] });
  assert.equal(result.status, 0, result.summary);
  assert.match(result.summary, /pas encore de liste/);

  // But a list the base branch holds and that cannot be read stops the ratchet.
  const unreadable = ratchet(t, { list: listOf({ code: [known] }), design: '', base: { list: '{', design: '' }, code: [inCode()] });
  assert.equal(unreadable.status, 2);
});

const designOf = ({ nuit = '#263E6C', exceptions = '', prose = 'Les boutons sont ronds.' } = {}) => `---
name: Gaia — essai
colors:
  blanc: "#FFFFFF"
  nuit: "${nuit}"
${exceptions ? `exceptions:\n${exceptions}\n` : ''}rounded:
  controle: "999px"
---

# Gaia — essai

${prose}
`;

test('with the base branch, the summary lists every change of DESIGN.md, the exceptions first; a change alone does not fail', (t) => {
  const google = '  - fichier: apps/web/app/logo.tsx\n    valeurs: ["#4285F4"]\n    raison: Couleurs de marque du logo Google.';
  const base = { list: listOf(), design: designOf({ exceptions: `${google}\n  - selecteur: .ancien\n    raison: Ancien bandeau.` }) };
  const design = designOf({
    nuit: '#000000', prose: 'Les boutons sont *carrés*.',
    exceptions: '  - fichier: apps/web/app/logo.tsx\n    valeurs: ["#4285F4", "#EA4335"]\n    raison: Couleurs de marque du logo Google.\n  - selecteur: .google\n    raison: Bouton de connexion Google.',
  });

  const result = ratchet(t, { list: listOf(), design, base, code: [] });

  assert.equal(result.status, 0, result.summary);
  const section = result.summary.slice(result.summary.indexOf('### Changements de `DESIGN.md`'));
  assert.match(section, /2 exceptions ajoutées/);
  assert.match(section, /- `apps\/web\/app\/logo\.tsx · #EA4335` — Couleurs de marque du logo Google\./);
  assert.match(section, /- sélecteur `\.google` — Bouton de connexion Google\./);
  assert.match(section, /1 exception retirée/);
  assert.match(section, /- sélecteur `\.ancien` — Ancien bandeau\./);
  // An exception left as it was is not a change.
  assert.doesNotMatch(section.slice(0, section.indexOf('```diff')), /#4285F4/);
  // Then every line changed, as a diff.
  assert.match(section, /^-  nuit: "#263E6C"$/m);
  assert.match(section, /^\+  nuit: "#000000"$/m);
  assert.match(section, /^-Les boutons sont ronds\.$/m);
  assert.match(section, /^\+Les boutons sont \*carrés\*\.$/m);
  // The exceptions come first.
  assert.ok(section.indexOf('exceptions ajoutées') < section.indexOf('```diff'));
  assert.ok(section.indexOf('exception retirée') < section.indexOf('```diff'));
});

test('a DESIGN.md left as the base branch has it is said unchanged; without the base branch, nothing is said of it', (t) => {
  const same = ratchet(t, { list: listOf(), design: designOf(), base: { list: listOf(), design: designOf() }, code: [] });
  assert.equal(same.status, 0, same.summary);
  assert.match(same.summary, /`DESIGN\.md` : aucun changement/);
  assert.doesNotMatch(same.summary, /```diff/);

  const alone = ratchet(t, { list: listOf(), design: designOf(), code: [] });
  assert.equal(alone.status, 0, alone.summary);
  assert.doesNotMatch(alone.summary, /DESIGN\.md/);
});

test('a value that holds a backtick still reads as it is in the summary', (t) => {
  const result = ratchet(t, { list: listOf(), code: [inCode({ value: 'a`' }), inCode({ value: '`b``c' })] });
  assert.equal(result.status, 1);
  assert.match(result.summary, /^- `` couleur · apps\/web\/app\/page\.tsx · a` `` — /m);
  assert.match(result.summary, /^- ``` couleur · apps\/web\/app\/page\.tsx · `b``c ``` — /m);
});

test('in GitHub Actions, a failure is also an error annotation that sends to the summary of the task', (t) => {
  const env = { GITHUB_ACTIONS: 'true' };
  const failed = ratchet(t, { list: listOf(), code: [inCode()], env });
  assert.equal(failed.status, 1);
  assert.match(failed.stdout, /^::error title=Cliquet du design::.*résumé/m);

  const passed = ratchet(t, { list: listOf({ code: [known] }), code: [inCode()], env });
  assert.equal(passed.status, 0, passed.stderr);
  assert.doesNotMatch(passed.stdout, /::error/);
});

test('CLI smoke: check-design-ratchet emits exit code 1, summary file, and GitHub Actions annotation', (t) => {
  const root = folder(t);
  writeFileSync(join(root, listFile), listOf());
  const codeFile = join(root, 'code.json');
  writeFileSync(codeFile, JSON.stringify([inCode()]));
  const summaryFile = join(root, 'resume.md');
  const result = spawnSync(process.execPath, [command, `--code=${codeFile}`, root], {
    encoding: 'utf8',
    env: { ...process.env, GITHUB_ACTIONS: 'true', GITHUB_STEP_SUMMARY: summaryFile },
  });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /^::error title=Cliquet du design::.*résumé/m);
  assert.match(readFileSync(summaryFile, 'utf8'), /1 nouvel écart/);
});

// A finding of a component entry the list already holds on another screen, and one of a kind it does not hold.
const row = { rule: 'hauteur', ecran: 'console espaces', component: 'table-row', apparence: 'Gaia par défaut', couleursForcees: false };
const onRow = (fields) => onScreen({ rule: 'hauteur', ecran: 'console espaces', component: 'table-row', apparence: 'Gaia par défaut',
  message: 'hauteur : trouvé « 200px », attendu « 52px ».', ...fields });
const unknownKind = onScreen({ ecran: 'console avis', component: 'button-primary', apparence: 'Gaia par défaut' });

test('a finding the list holds on another screen is inherited: it still fails, and the summary tells it from a new one', (t) => {
  const result = ratchet(t, { list: listOf({ screen: [row] }), screen: [onRow(), onRow({ ecran: 'console avis' }), onRow({ ecran: 'console avis', largeur: 1366 }), unknownKind] });
  assert.equal(result.status, 1);
  assert.match(result.summary, /\*\*1 nouvel écart\*\*, absent de `design-ecarts-connus\.json` : à corriger avant la fusion\./);
  assert.match(result.summary, /`rayon · console avis · button-primary · Gaia par défaut`/);
  // The inherited one: where the list already holds it, and the command that adds it.
  assert.match(result.summary, /\*\*1 écart hérité\*\*/);
  assert.match(result.summary, /`hauteur · console avis · table-row · Gaia par défaut` — console avis \(repos, Gaia par défaut, 390 px\) : hauteur : trouvé « 200px », attendu « 52px »\. \(et 1 autre état ou largeur\) Déjà connu sur « console espaces »\./);
  assert.match(result.summary, /`pnpm check:design:ratchet --screen=<fichier> --inherit`/);
  // Nothing is written without --inherit.
  assert.equal(result.left, listOf({ screen: [row] }));
});

test('--inherit adds the inherited findings to the list, and only them: a finding of a new kind still fails', (t) => {
  const list = listOf({ screen: [row] });
  const heir = { ...row, ecran: 'console avis' };

  const added = ratchet(t, { list, screen: [onRow(), onRow({ ecran: 'console avis' })], options: ['--inherit'] });
  assert.equal(added.status, 0, added.summary);
  assert.match(added.summary, /\*\*1 écart hérité ajouté\*\* à `design-ecarts-connus\.json`/);
  assert.match(added.summary, /`hauteur · console avis · table-row · Gaia par défaut`.* Déjà connu sur « console espaces »\./);
  // Written as the list is: one entry per line, in its order.
  assert.equal(added.left, formatList({ code: [], screen: [heir, row] }));

  const mixed = ratchet(t, { list, screen: [onRow(), onRow({ ecran: 'console avis' }), unknownKind], options: ['--inherit'] });
  assert.equal(mixed.status, 1);
  assert.match(mixed.summary, /1 nouvel écart/);
  assert.deepEqual(JSON.parse(mixed.left)['check:design:screen'], [heir, row]);

  // Nothing inherited: the list is not rewritten.
  const none = ratchet(t, { list, screen: [onRow()], options: ['--inherit'] });
  assert.equal(none.status, 0, none.summary);
  assert.equal(none.left, list);
});

test('a finding is inherited from the same rule and component entry only; without an entry, from the same element', (t) => {
  const link = { rule: 'sans-fiche', ecran: 'console espaces', element: 'a.gaia-table-action « Atelier Léman »', apparence: 'Gaia par défaut', couleursForcees: false };
  const bare = { rule: 'sans-fiche', ecran: 'console espaces', element: 'button#(généré) « Dismiss »', apparence: 'Gaia par défaut', couleursForcees: false };
  const plain = { rule: 'sans-fiche', ecran: 'console espaces', element: 'button#(généré).react-aria-Button « Fermer »', apparence: 'Gaia par défaut', couleursForcees: false };
  const onDesign = { rule: 'fiche-absente', component: 'tooltip' };
  const list = listOf({ screen: [row, link, bare, onDesign] });
  const stillHeld = [onRow(), onScreen({ ...link, component: null }), onScreen({ ...bare, component: null }),
    onScreen({ rule: 'fiche-absente', ecran: null, apparence: null, component: 'tooltip', file: 'DESIGN.md', line: 230 })];
  const elsewhere = (fields) => onScreen({ rule: 'sans-fiche', ecran: 'console avis', component: null, apparence: 'Gaia par défaut', ...fields });

  const inherited = ratchet(t, { list, options: ['--inherit'], screen: [...stillHeld,
    // An element that carries a class of the interface is the same whatever its label.
    elsewhere({ element: 'a.gaia-table-action « Cabinet des Alpes »' }), elsewhere({ element: 'a.gaia-table-action « Rouge Conseil »' }),
    // An element without one is the same with the same label only.
    elsewhere({ element: 'button#react-aria123-_r_5_ « Dismiss »' })] });
  assert.equal(inherited.status, 0, inherited.summary);
  assert.match(inherited.summary, /3 écarts hérités ajoutés/);

  const refused = ratchet(t, { list: listOf({ screen: [row, link, bare, plain, onDesign] }), options: ['--inherit'], screen: [...stillHeld, onScreen({ ...plain, component: null }),
    elsewhere({ element: 'button#react-aria123-_r_5_ « Fermer »' }),
    // The class React Aria gives every button tells nothing of the interface: the label must be the same.
    elsewhere({ element: 'button#react-aria123-_r_5_.react-aria-Button « Supprimer le compte »' }),
    // Another label on the same screen is not another screen.
    elsewhere({ ecran: 'console espaces', element: 'a.gaia-table-action « Rouge Conseil »' }),
    // A finding the check could not name is of no kind.
    elsewhere({ element: null }),
    elsewhere({ rule: 'contraste-controle', element: 'a.gaia-table-action « Cabinet des Alpes »' }),
    onRow({ ecran: 'console avis', rule: 'couleurs-forcees', couleursForcees: true }),
    // A finding on a line of DESIGN.md is never inherited.
    onScreen({ rule: 'fiche-absente', ecran: null, apparence: null, component: 'menu', file: 'DESIGN.md', line: 235 })] });
  assert.equal(refused.status, 1);
  assert.match(refused.summary, /7 nouveaux écarts/);
  assert.doesNotMatch(refused.summary, /hérité/);
  assert.equal(refused.left, listOf({ screen: [row, link, bare, plain, onDesign] }));
});

test('a finding of shape is inherited under any apparence; a finding of colour, under the same apparence only', (t) => {
  // The apparence de l’espace changes colours only: the corners, the type, the size and the padding of a
  // component are the same under each.
  const tint = { ...row, rule: 'fond' };
  const onTint = (fields) => onRow({ rule: 'fond', message: 'fond : trouvé « #FFFFFF », attendu « #F6F7F9 ».', ...fields });
  const list = listOf({ screen: [row, tint] });
  const stillHeld = [onRow(), onTint()];

  const shape = ratchet(t, { list, options: ['--inherit'], screen: [...stillHeld, onRow({ ecran: 'console avis', apparence: 'Jaune' })] });
  assert.equal(shape.status, 0, shape.summary);
  assert.match(shape.summary, /`hauteur · console avis · table-row · Jaune`.* Déjà connu sur « console espaces »\./);
  assert.equal(shape.left, formatList({ code: [], screen: [row, tint, { ...row, ecran: 'console avis', apparence: 'Jaune' }] }));

  const colour = ratchet(t, { list, options: ['--inherit'], screen: [...stillHeld, onTint({ ecran: 'console avis', apparence: 'Jaune' })] });
  assert.equal(colour.status, 1);
  assert.match(colour.summary, /1 nouvel écart/);
  assert.doesNotMatch(colour.summary, /hérité/);
  assert.equal(colour.left, list);
});

test('--inherit adds the findings of its own part only, never an entry the list already holds, and goes with --prune', (t) => {
  const heir = { ...row, ecran: 'console avis' };
  const yellow = { ...row, apparence: 'Jaune' };

  // Gaia par défaut belongs to the first part: its inherited finding enters the list, the other passes stay.
  const own = ratchet(t, { list: listOf({ screen: [row, yellow] }), shard: '1/6', options: ['--inherit'], screen: [onRow(), onRow({ ecran: 'console avis' })] });
  assert.equal(own.status, 0, own.summary);
  assert.deepEqual(JSON.parse(own.left)['check:design:screen'], [heir, row, yellow]);

  // Given to another part, the findings the list holds are not of its passes: they fail there, and none is written twice.
  const list = listOf({ screen: [row, heir] });
  const mismatched = ratchet(t, { list, shard: '2/6', options: ['--inherit'], screen: [onRow(), onRow({ ecran: 'console avis' })] });
  assert.equal(mismatched.status, 1);
  assert.doesNotMatch(mismatched.summary, /hérité/);
  assert.equal(mismatched.left, list);

  // A screen that changed name: its finding is inherited from the entry --prune removes in the same run.
  const renamed = ratchet(t, { list: listOf({ screen: [row] }), prune: true, options: ['--inherit'], screen: [onRow({ ecran: 'console clients' })] });
  assert.equal(renamed.status, 0, renamed.summary);
  assert.deepEqual(JSON.parse(renamed.left)['check:design:screen'], [{ ...row, ecran: 'console clients' }]);
});

test('the list of the code never inherits, and --inherit goes with --screen only', (t) => {
  const list = listOf({ code: [known], screen: [row] });
  // The same value in another file is a new finding of the code, whatever the rendered check inherits.
  const both = ratchet(t, { list, code: [inCode(), inCode({ file: 'apps/provider/app/page.tsx' })], screen: [onRow()], options: ['--inherit'] });
  assert.equal(both.status, 1);
  assert.match(both.summary, /1 nouvel écart/);
  assert.doesNotMatch(both.summary, /hérité/);
  assert.equal(both.left, list);

  const alone = ratchet(t, { list, code: [inCode()], options: ['--inherit'] });
  assert.equal(alone.status, 2);
  assert.match(alone.stderr, /--inherit ne va qu’avec --screen/);
  assert.equal(alone.left, list);
});

test('with the base branch, an inherited entry added to the list passes and is named to whoever merges; any other still fails', (t) => {
  const base = { list: listOf({ code: [known], screen: [row] }), design: '' };
  const heir = { ...row, ecran: 'console avis' };

  const inherited = ratchet(t, { list: listOf({ code: [known], screen: [row, heir] }), design: '', base, code: [inCode()] });
  assert.equal(inherited.status, 0, inherited.summary);
  assert.match(inherited.summary, /\*\*1 entrée héritée ajoutée\*\* à la liste/);
  assert.match(inherited.summary, /`hauteur · console avis · table-row · Gaia par défaut` — déjà connu sur « console espaces »/);

  const other = ratchet(t, { list: listOf({ code: [known], screen: [row, heir, { ...row, rule: 'fond', ecran: 'console avis' }] }), design: '', base, code: [inCode()] });
  assert.equal(other.status, 1);
  assert.match(other.summary, /\*\*1 entrée ajoutée\*\* à la liste, absente de celle de la branche de base/);
  assert.match(other.summary, /`fond · console avis · table-row · Gaia par défaut`/);
  assert.match(other.summary, /1 entrée héritée ajoutée/);
});

test('the list the repository keeps reads, and is written as --prune would write it', () => {
  const text = readFileSync(fileURLToPath(new URL(`../../${listFile}`, import.meta.url)), 'utf8');
  // Otherwise the first entry removed would rewrite lines no fix touched.
  assert.equal(formatList(readList(text)), text);
});

test('--ecran stops immediately (code 2) without --screen, with empty or unknown names, with --base or --prune, or on a shard with no render', (t) => {
  const list = listOf({ screen: [radius] });
  const cases = {
    'without --screen (code)': [{ list, design: '', code: [], options: ['--ecran=connexion'] }, /--ecran ne va qu’avec --screen/],
    'without --screen (alone)': [{ list, options: ['--ecran=connexion'] }, /rien à juger/],
    'empty screen name': [{ list, screen: [], options: ['--ecran='] }, /--ecran sans nom/],
    'blank screen name': [{ list, screen: [], options: ['--ecran=   '] }, /--ecran sans nom/],
    'second empty screen name': [{ list, screen: [], options: ['--ecran=connexion', '--ecran='] }, /--ecran sans nom/],
    'unknown screen name': [{ list, screen: [], options: ['--ecran=écran inconnu'] }, /écran « écran inconnu » inconnu/],
    'combined with --base': [{ list, design: '', base: { list, design: '' }, screen: [], options: ['--ecran=connexion'] }, /--ecran.*--base/],
    'combined with --prune': [{ list, screen: [], prune: true, options: ['--ecran=connexion'] }, /--ecran.*--prune/],
    'console screen on shard without Gaia par défaut': [{ list, screen: [], shard: '3/6', options: ['--ecran=console connexion'] }, /aucun rendu/],
    'missing =value': [{ list, screen: [], options: ['--ecran'] }, /option inconnue --ecran/],
  };
  for (const [label, [opts, pattern]] of Object.entries(cases)) {
    const result = ratchet(t, opts);
    assert.equal(result.status, 2, `${label} : ${result.stdout}\n${result.stderr}`);
    assert.match(result.stderr, /Cliquet du design impossible/, label);
    assert.match(result.stderr, pattern, label);
    assert.equal(result.left, list, label);
  }
});

test('--ecran restricts comparison to the selected screens and excludes DESIGN.md lines and obsolete entries outside them', (t) => {
  const other = { ...radius, ecran: 'invitation' };
  const consoleEntry = { ...row, ecran: 'console espaces' };
  const unseen = { rule: 'non-affichee', component: 'tooltip' };
  const obsoleteOther = { ...radius, ecran: 'invitation', apparence: 'Apparence retirée' };
  const list = listOf({ screen: [radius, other, consoleEntry, unseen, obsoleteOther] });

  // Single --ecran: only connexion is judged; invitation, console espaces, DESIGN.md, and obsolete invitation are ignored.
  const single = ratchet(t, { list, screen: [onScreen()], options: ['--ecran=connexion'] });
  assert.equal(single.status, 0, single.summary);
  assert.match(single.summary, /`pnpm check:design:screen` \(--ecran=connexion\)/);
  assert.match(single.summary, /1 écart connu/);

  // Multiple --ecran (app + console, with duplicate): both selected screens are judged, label deduplicates.
  const multi = ratchet(t, {
    list,
    screen: [onScreen(), onRow()],
    options: ['--ecran=connexion', '--ecran=console espaces', '--ecran=connexion'],
  });
  assert.equal(multi.status, 0, multi.summary);
  assert.match(multi.summary, /`pnpm check:design:screen` \(--ecran=connexion --ecran=console espaces\)/);
  assert.match(multi.summary, /2 écarts connus/);

  // Stale entry on selected screen fails without flagging other screens, and never suggests --ecran with --prune.
  const stale = ratchet(t, { list, screen: [], options: ['--ecran=connexion'] });
  assert.equal(stale.status, 1);
  assert.match(stale.summary, /1 entrée à retirer/);
  assert.match(stale.summary, /`rayon · connexion · button-primary-large · Jaune`/);
  assert.doesNotMatch(stale.summary, /invitation|console espaces|DESIGN\.md/);
  assert.doesNotMatch(stale.summary, /--ecran=connexion --prune/);

  // New finding on selected screen fails normally.
  const added = ratchet(t, { list, screen: [onScreen(), onScreen({ component: 'badge', apparence: 'Rouge' })], options: ['--ecran=connexion'] });
  assert.equal(added.status, 1);
  assert.match(added.summary, /1 nouvel écart/);
  assert.match(added.summary, /`rayon · connexion · badge · Rouge`/);
});

test('--ecran combines with --shard to scope by both selected screens and shard passes', (t) => {
  const rouge = { ...radius, apparence: 'Rouge' };
  const otherJaune = { ...radius, ecran: 'invitation' };
  const unseen = { rule: 'non-affichee', component: 'tooltip' };
  const obsoleteConnexion = { ...radius, apparence: 'Apparence retirée' };
  const obsoleteOther = { ...radius, ecran: 'invitation', apparence: 'Apparence retirée' };
  const list = listOf({ screen: [radius, rouge, otherJaune, unseen, obsoleteConnexion, obsoleteOther] });

  // Shard 3/3 holds Jaune; --ecran=connexion ignores invitation and DESIGN.md, and ignores connexion Rouge.
  const ok = ratchet(t, { list, shard: '3/3', screen: [onScreen()], options: ['--ecran=connexion'] });
  assert.equal(ok.status, 0, ok.summary);
  assert.match(ok.summary, /`pnpm check:design:screen` \(partie 3\/3\) \(--ecran=connexion\)/);
  assert.match(ok.summary, /1 écart connu/);

  // Stale on shard 3/3 + --ecran=connexion reports only connexion Jaune.
  const stale = ratchet(t, { list, shard: '3/3', screen: [], options: ['--ecran=connexion'] });
  assert.equal(stale.status, 1);
  assert.match(stale.summary, /1 entrée à retirer/);
  assert.match(stale.summary, /`rayon · connexion · button-primary-large · Jaune`/);
  assert.doesNotMatch(stale.summary, /Rouge|invitation|DESIGN\.md|Apparence retirée/);

  // Shard 1/3 catches obsolete passes on selected screen only, never on unselected screens or DESIGN.md.
  const firstShard = ratchet(t, { list, shard: '1/3', screen: [], options: ['--ecran=connexion'] });
  assert.equal(firstShard.status, 1);
  assert.match(firstShard.summary, /1 entrée à retirer/);
  assert.match(firstShard.summary, /`rayon · connexion · button-primary-large · Apparence retirée`/);
  assert.doesNotMatch(firstShard.summary, /invitation|DESIGN\.md/);
});

test('--ecran still uses the full list as inheritance source, carries --ecran in the suggested command, and works with --inherit', (t) => {
  const list = listOf({ screen: [radius, row] });
  const heir = { ...row, ecran: 'console avis' };

  // Without --inherit: detects inheritance from console espaces (outside --ecran=console avis) and suggests --ecran=console avis --inherit.
  const reported = ratchet(t, { list, shard: '1/6', screen: [onRow({ ecran: 'console avis' })], options: ['--ecran=console avis'] });
  assert.equal(reported.status, 1);
  assert.match(reported.summary, /1 écart hérité/);
  assert.match(reported.summary, /Déjà connu sur « console espaces »\./);
  assert.match(reported.summary, /`pnpm check:design:ratchet --screen=<fichier> --shard=1\/6 --ecran=console avis --inherit`/);
  assert.equal(reported.left, list);

  // With --inherit: adds the inherited entry and keeps all entries from other screens intact.
  const inherited = ratchet(t, { list, shard: '1/6', screen: [onRow({ ecran: 'console avis' })], options: ['--ecran=console avis', '--inherit'] });
  assert.equal(inherited.status, 0, inherited.summary);
  assert.match(inherited.summary, /1 écart hérité ajouté/);
  assert.equal(inherited.left, formatList({ code: [], screen: [heir, row, radius] }));
});
