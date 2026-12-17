// Page of verification of DESIGN.md (#247): produces, in a folder of its own that Git ignores, the page on
// which the design owner decides each disagreement between DESIGN.md and the screen, from one run of
// `pnpm check:design:screen` (its --json findings and its screenshots), from `pnpm check:design --json`, run
// here on this checkout, from the delivered mockups, measured in Chromium, and from the Git history. The page
// opens from the disk, in Safari too: it reads nothing outside its folder, images included.
// A run is a folder: every .json file in it or below is findings the rendered check wrote with --json, every
// .png a screenshot. So a local run (`pnpm check:design:screen --json=captures/design-ecran/ecarts-design-ecran.json`)
// is read where it is, and so are the three parts of a CI run, downloaded side by side.
// Usage: pnpm design:verification [--passage=<dossier>] [--sortie=<dossier>]
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gaiaParDefaut } from './check-design/apparences.mjs';
import { readComponents } from './check-design/components.mjs';
import { consoleScreens } from './check-design/console-screens.mjs';
import { DesignError, readHeader } from './check-design/design.mjs';
import { measureMockups } from './check-design/mockups.mjs';
import { readOptions, stop } from './check-design/report.mjs';
import { planOf, screens } from './check-design/screens.mjs';
import { imagesOf, verificationOf } from './check-design/verification.mjs';
import { imagesFolder, verificationPage } from './check-design/verification-page.mjs';
import { compactPage, recommendationsFile } from './check-design/verification-compact.mjs';
import { launchPreviewBrowser } from './preview-browser.mjs';

const name = 'Page de vérification de DESIGN.md';
const usage = 'pnpm design:verification [--passage=<dossier>] [--sortie=<dossier>]';
const root = fileURLToPath(new URL('../', import.meta.url));
const { values, operands } = readOptions(name, usage, process.argv.slice(2), ['passage', 'sortie'], []);
if (operands.length) stop(name, `argument inattendu ${operands.join(', ')}. Usage : ${usage}`);
for (const option of ['passage', 'sortie']) if (values[option] === '') stop(name, `--${option} sans dossier. Usage : ${usage}`);
const run = resolve(values.passage ?? join(root, 'captures/design-ecran'));
const output = resolve(values.sortie ?? join(root, 'captures/verification-design'));
// A folder as a line names it: from the root of the checkout when it is inside.
const shown = (folder) => (relative(root, folder).startsWith('..') ? folder : relative(root, folder) || '.');

// Every file of a folder and its subfolders, by path.
function* filesIn(folder) {
  let entries;
  try { entries = readdirSync(folder, { withFileTypes: true }); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) yield* filesIn(path);
    else if (entry.isFile()) yield path;
  }
}

// The run: its findings, all parts together, and its screenshots, by name.
const files = [...filesIn(run)];
const findingFiles = files.filter((path) => path.endsWith('.json'));
if (!findingFiles.length) {
  stop(name, `aucun écart du robot (fichier .json) dans ${run}. Lancer d’abord pnpm check:design:screen --json=captures/design-ecran/ecarts-design-ecran.json, ou donner --passage=<dossier>.`);
}
const screen = findingFiles.flatMap((path) => {
  let findings;
  try { findings = JSON.parse(readFileSync(path, 'utf8')); }
  catch (error) { stop(name, `écarts du robot illisibles (${path} : ${error.message}).`); }
  if (!Array.isArray(findings)) stop(name, `écarts du robot illisibles (${path} : une liste est attendue).`);
  return findings;
});
const captures = new Map(files.filter((path) => path.endsWith('.png')).map((path) => [path.split(/[\\/]/).at(-1), path]));
// The width of a screenshot in pixels of the page, from its PNG header: the robot captures at a density of 2.
const density = 2;
const widthOf = (path) => readFileSync(path).readUInt32BE(16) / density;

// The findings of pnpm check:design on this checkout.
function codeFindings() {
  const folder = mkdtempSync(join(tmpdir(), 'gaia-verification-design-'));
  try {
    const file = join(folder, 'ecarts-design.json');
    const result = spawnSync(process.execPath, [join(root, 'scripts/check-design.mjs'), `--json=${file}`], { cwd: root, encoding: 'utf8' });
    if (result.status !== 0) stop(name, `pnpm check:design a échoué : ${(result.stderr || result.stdout).trim()}`);
    return JSON.parse(readFileSync(file, 'utf8'));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

// Git, in this checkout: its output, or a stop.
function git(...args) {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0) stop(name, `git ${args[0]} a échoué : ${result.stderr.trim()}`);
  return result.stdout;
}
const format = '--format=%h%x09%ad%x09%an%x09%s';
const commitsOf = (text) => text.split('\n').filter((line) => /^[0-9a-f]{7,}\t/.test(line))
  .map((line) => { const [hash, date, author, ...subject] = line.split('\t'); return { hash, date, author, subject: subject.join('\t') }; });
const cached = (compute) => { const known = new Map(); return (...args) => { const key = JSON.stringify(args); if (!known.has(key)) known.set(key, compute(...args)); return known.get(key); }; };

let header;
try { header = readHeader(root); }
catch (error) { if (error instanceof DesignError) stop(name, error.message); throw error; }
const designLines = readFileSync(join(root, 'DESIGN.md'), 'utf8').split('\n');

// The commits that changed a component entry of DESIGN.md (its lines in the header), that changed the code
// carrying given classes of the interface, or that added or removed a value in given files; newest first.
const history = {
  fiche: cached((entry) => {
    const start = header.lineOf(['components', entry]);
    let end = start;
    while (end < designLines.length && /^ {3,}\S/.test(designLines[end] ?? '')) end += 1;
    return commitsOf(git('log', '-n', '5', format, '--date=short', '-s', `-L${start},${end}:DESIGN.md`));
  }),
  code: cached((classes) => {
    if (!classes.length) return [];
    const pattern = `(^|[^a-zA-Z0-9_-])(${classes.join('|')})([^a-zA-Z0-9_-]|$)`;
    return commitsOf(git('log', '-n', '5', format, '--date=short', '-G', pattern, '--', 'packages/ui', 'apps/web'));
  }),
  value: cached((value, paths) => commitsOf(git('log', format, '--date=short', '-S', value, '--', ...paths))),
};

// The measures Mateo removed from DESIGN.md or from the design guide, each with the commit that removed it
// (found in their history), how to find what it removed, and the element drawn with the measure and as the
// code drew it on 14.12.2026 (packages/ui/src/styles.css), for the compact page.
const removedMeasures = [
  { id: 'soulignement', title: 'Lien souligné, trait décalé de 3 px', commit: 'ad1e2e9', file: 'DESIGN.md', pattern: /décalé de 3 px/,
    specimens: { text: 'Retour à la connexion', avec: { 'text-decoration': 'underline', 'text-underline-offset': '3px', 'font-family': 'Geist', 'font-size': '15px' },
      sans: { 'text-decoration': 'underline', 'text-underline-offset': '0.15em', 'font-family': 'Geist', 'font-size': '15px' } } },
  { id: 'geist-500', title: 'Boutons en Geist 500', commit: '15a26f0', file: '.impeccable/design-full.md', pattern: /Geist 500/,
    specimens: { text: 'Continuer', avec: { 'font-family': 'Geist', 'font-weight': '500', 'font-size': '14px', padding: '0 16px', height: '36px' },
      sans: { 'font-family': 'Geist', 'font-weight': '500', 'font-size': '14px', padding: '0 16px', height: '36px' } } },
  { id: 'pictogramme-32', title: 'Bouton à pictogramme seul de 32 px, gris texte', commit: '4026750', file: '.impeccable/design-full.md', pattern: /pictogramme seul/,
    specimens: { text: '⋯', avec: { width: '32px', height: '32px', color: '#5B6270', 'border-radius': '10px', 'font-size': '18px' },
      sans: { width: '36px', height: '36px', color: '#0F1115', 'border-radius': '999px', 'font-size': '18px' } } },
];
// The item of a list a commit removed from a file that holds `pattern`: its first line and those that
// continue it.
function removedItem(commit, file, pattern) {
  const removed = git('show', '--format=', commit, '--', file).split('\n');
  const at = removed.findIndex((line) => line.startsWith('-') && !line.startsWith('---') && pattern.test(line));
  if (at < 0) stop(name, `le commit ${commit} ne retire pas « ${pattern.source} » de ${file}.`);
  const isRemoved = (line) => line?.startsWith('-') && !line.startsWith('---');
  const continues = (line) => /^-\s{2,}\S/.test(line);
  let first = at;
  while (continues(removed[first]) && isRemoved(removed[first - 1])) first -= 1;
  let last = at;
  while (isRemoved(removed[last + 1]) && continues(removed[last + 1])) last += 1;
  return removed.slice(first, last + 1).map((line) => line.slice(1));
}
const measures = removedMeasures.map(({ id, title, commit, file, pattern, specimens }) => ({
  id, title, file, specimens, removed: removedItem(commit, file, pattern), commit: commitsOf(git('show', '-s', format, '--date=short', commit))[0],
}));

// The border of the fields: each value written for --field-border in the style sheet of @gaia/ui (or for
// --gris-champ, which it reads since #250), with the rule that sets it, and gris-champ in DESIGN.md; with a screenshot of the connexion and of a field of the application.
const sheet = 'packages/ui/src/styles.css';
const sheetLines = readFileSync(join(root, sheet), 'utf8').split('\n');
const borders = new Map();
const add = (value, where) => borders.set(value.toUpperCase(), [...(borders.get(value.toUpperCase()) ?? []), where]);
sheetLines.forEach((line, index) => {
  const value = /--(?:field-border|gris-champ):\s*(#[0-9a-f]{3,8})/i.exec(line)?.[1];
  if (!value) return;
  let rule = index;
  while (rule > 0 && !sheetLines[rule].includes('{')) rule -= 1;
  add(value, `${sheet}:${index + 1} (${sheetLines[rule].replace('{', '').trim()})`);
});
const fieldColour = header.tokens.colors?.['gris-champ'];
if (fieldColour) add(String(fieldColour), `DESIGN.md:${header.lineOf(['colors', 'gris-champ'])} (gris-champ)`);
const shot = (ecran, etat, variante = null) => ({ ecran, etat, variante, apparence: gaiaParDefaut.nom, couleursForcees: false, largeur: 1366, box: null });
const fieldBorders = {
  values: [...borders].map(([value, where]) => ({ value, where })),
  images: [shot('connexion', 'repos'), shot('administration utilisateurs', 'dialogue ouvert', 'inviter une personne')],
};

console.log(`${name} : ${screen.length} écarts à l’écran lus dans ${shown(run)}, ${captures.size} captures.`);
const code = codeFindings();
const browser = await launchPreviewBrowser();
let mockups;
try { mockups = await measureMockups(browser, root); }
finally { await browser.close(); }
console.log(`Maquettes : ${mockups.length} éléments mesurés dans ${new Set(mockups.map(({ file }) => file)).size} maquettes.`);

const components = readComponents(header);
const model = verificationOf({
  screen, code, components, history, measures, fieldBorders, mockups,
  consoleScreens: new Set(consoleScreens.map(({ nom }) => nom)),
  phone: planOf(screens).filter(({ largeurs }) => largeurs.includes(390)).map(({ ecran, etat, variante }) => ({ ecran, etat, variante })),
  captures: new Map([...captures].map(([capture, path]) => [capture, widthOf(path)])),
  generated: { date: new Date().toISOString().slice(0, 10), commit: git('rev-parse', '--short', 'HEAD').trim(), run: shown(run) },
});

// The faces the specimens are drawn in, from the delivered fonts, inside the page.
const fonts = [['Geist', 'geist-variable.woff2'], ['Outfit', 'outfit-variable.woff2']].map(([family, file]) => ({
  family, weight: '100 900', data: readFileSync(join(root, 'docs/design/gaia-2026-11-24/brand/polices', file)).toString('base64'),
}));

// Only what this command writes is replaced: the two pages and their images.
mkdirSync(output, { recursive: true });
rmSync(join(output, imagesFolder), { recursive: true, force: true });
mkdirSync(join(output, imagesFolder));
const images = imagesOf(model);
for (const image of images) copyFileSync(captures.get(image), join(output, imagesFolder, image));
const page = join(output, 'index.html');
const fiches = components.map(({ name: entry }) => entry);
writeFileSync(page, verificationPage(model, { fonts, fiches }));
// The compact page, next to it; its recommendations, written after it, are kept.
const compact = join(output, 'compact.html');
writeFileSync(compact, compactPage(model, { fonts, fiches }));

const lines = model.parts.map(({ title, lines: own }) => `  ${title} : ${own.length}`).join('\n');
console.log(`Lignes à trancher :\n${lines}\nHors de la page (console fournisseur) : ${model.leftOut.screen} écarts à l’écran, ${model.leftOut.code} dans son code.`);
console.log(`Page : ${page} (${images.length} images). Pour l’ouvrir dans Safari : open -a Safari "${page}"`);
console.log(`Version compacte : ${compact} ; ses recommandations se lisent dans ${recommendationsFile}, à côté. Pour l’ouvrir : open -a Safari "${compact}"`);
