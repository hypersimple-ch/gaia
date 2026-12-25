// Design ratchet: fails when a design check finds something the list of known findings does not hold, so
// that no pull request adds drift from DESIGN.md, and when an entry of the list is no longer found, so that
// the list follows each fix. It reads the findings the checks wrote with --json (--code for pnpm check:design,
// --screen for pnpm check:design:screen), and the list the repository keeps (design-ecarts-connus.json, see
// check-design/ratchet.mjs). A check whose list is gone runs with --strict: the ratchet refuses its findings
// (#257), as pnpm check:design's since main no longer knows any.
// With --shard=n/m, the findings of the rendered check are those of part n of m: only the entries of its own
// passes are compared, and the first part alone judges the entries on lines of DESIGN.md.
// With --ecran=<name> (repeatable), the findings of the rendered check come from those screens only: only
// their entries are compared, DESIGN.md lines are excluded, inheritance still reads the whole list, and
// --base and --prune are refused.
// With --base=<folder>, a checkout of the base branch of a pull request, it also fails on any entry the list
// of the base branch does not hold, unless inherited: the list never gets longer otherwise. It then lists
// every change of DESIGN.md since the base branch, the exceptions first, for whoever merges the pull request:
// a change alone does not fail.
// With --prune, it rewrites the list without the entries the given findings no longer hold.
// With --inherit, it adds to the list the findings of the rendered check that are inherited: those the list
// already holds on another screen (see inheritedFrom in check-design/ratchet.mjs). It never adds a finding of
// a new kind, which still fails; nor does --base refuse an inherited entry, which it names to whoever merges.
// Both together move the entries of a screen that changed name.
// Usage: pnpm check:design:ratchet [--code=<file>] [--screen=<file>] [--shard=n/m] [--ecran=<name>] [--base=<folder>] [--prune] [--inherit] [root]
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { consoleScreens } from './check-design/console-screens.mjs';
import { DesignError, loadExceptionEntries } from './check-design/design.mjs';
import { addedEntries, byInheritance, checks, codeEntry, compare, exceptionChanges, formatList, inheritedFrom, labelOf, ListError, listName, passLabel, readList, screenEntry, screensOf } from './check-design/ratchet.mjs';
import { readOptions, stop } from './check-design/report.mjs';
import { passes, ScreenListError, screens, selectScreens, shardOf, stateLabel } from './check-design/screens.mjs';

const name = 'Cliquet du design';
const usage = 'pnpm check:design:ratchet [--code=<fichier>] [--screen=<fichier>] [--shard=n/m] [--ecran=<nom>] [--base=<dossier>] [--prune] [--inherit] [racine]';
const { values, given: { prune, inherit }, repeated, operands: roots } = readOptions(
  name,
  usage,
  process.argv.slice(2),
  ['code', 'screen', 'shard', 'base'],
  ['prune', 'inherit'],
  ['ecran'],
);
if (values.code === undefined && values.screen === undefined && values.base === undefined) stop(name, `rien à juger. Usage : ${usage}`);
if (values.shard !== undefined && values.screen === undefined) stop(name, `--shard ne va qu’avec --screen. Usage : ${usage}`);
if (inherit && values.screen === undefined) stop(name, `--inherit ne va qu’avec --screen. Usage : ${usage}`);
if (repeated.ecran.length && values.screen === undefined) stop(name, `--ecran ne va qu’avec --screen. Usage : ${usage}`);
if (repeated.ecran.length && values.base !== undefined) stop(name, `--ecran ne peut pas être combiné avec --base. Usage : ${usage}`);
if (repeated.ecran.length && prune) stop(name, `--ecran ne peut pas être combiné avec --prune. Usage : ${usage}`);
for (const option of ['code', 'screen']) if (values[option] === '') stop(name, `--${option} sans fichier. Usage : ${usage}`);
if (values.base === '') stop(name, `--base sans dossier. Usage : ${usage}`);
if (roots.length > 1) stop(name, `une seule racine, reçu ${roots.join(', ')}.`);
const root = resolve(roots[0] ?? fileURLToPath(new URL('../', import.meta.url)));

let shard, selection;
if (values.screen !== undefined) {
  try {
    shard = shardOf(values.shard);
    if (repeated.ecran.length) selection = selectScreens({ screens, consoleScreens, ecran: repeated.ecran, shard });
  } catch (error) {
    if (error instanceof ScreenListError) stop(name, error.message);
    throw error;
  }
}

// The text of a file the ratchet cannot do without.
function read(path, what) {
  try { return readFileSync(path, 'utf8'); }
  catch (error) {
    if (error.code === 'ENOENT') stop(name, `${what} introuvable (${path}).`);
    throw error;
  }
}

// The findings a check wrote with --json.
function readFindings(path, check) {
  let findings;
  try { findings = JSON.parse(read(path, `écarts de pnpm ${check}`)); }
  catch (error) { stop(name, `écarts de pnpm ${check} illisibles (${path} : ${error.message}).`); }
  if (!Array.isArray(findings)) stop(name, `écarts de pnpm ${check} illisibles (${path} : une liste est attendue).`);
  return findings;
}

// The list of a checkout, or null when it has none.
function listOf(folder) {
  let text;
  try { text = readFileSync(join(folder, listName), 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  try { return readList(text); }
  catch (error) { if (error instanceof ListError) stop(name, `${error.message} (${folder})`); throw error; }
}

const known = listOf(root) ?? stop(name, `liste des écarts connus introuvable (${join(root, listName)}).`);
// A check without a list runs with --strict: its findings are no longer the ratchet's to judge.
for (const [option, check] of Object.entries(checks)) {
  if (values[option] !== undefined && known[option] === undefined) {
    stop(name, `pnpm ${check} n’a plus de liste d’écarts connus dans ${listName} : elle tourne en --strict, sans cliquet.`);
  }
}

// Markdown takes a text as it is inside a fence longer than any run of backticks it holds; in a code span,
// with a space on each side when it holds one, so that a backtick at its edge is not read as the fence.
const fenceOf = (text, shortest) => '`'.repeat(Math.max(shortest - 1, ...(text.match(/`+/g) ?? []).map((run) => run.length)) + 1);
const code = (text) => {
  const [fence, space] = [fenceOf(text, 1), text.includes('`') ? ' ' : ''];
  return `${fence}${space}${text}${space}${fence}`;
};
// Outside one, what Markdown would read as markup is escaped.
const plain = (text) => text.replace(/[\\`*_<>|[\]#~]/g, '\\$&');
const count = (number, one, many) => `${number} ${number > 1 ? many : one}`;

// The summary, in Markdown: printed, and shown on the page of the CI task.
const summary = [`## ${name}`];
let failed = false;
let rewritten = false;

// The lines of DESIGN.md a checkout changes from another, as the hunks of a unified diff; none when it
// changes nothing.
function changedLines(before, after) {
  // A file that is missing would compare as one that changes nothing.
  for (const [folder, whose] of [[before, ' de la branche de base'], [after, '']]) read(join(folder, 'DESIGN.md'), `DESIGN.md${whose}`);
  const { status, stdout, stderr, error } = spawnSync('git', ['diff', '--no-index', '--no-color', '--no-ext-diff', '--unified=3', '--',
    join(before, 'DESIGN.md'), join(after, 'DESIGN.md')], { encoding: 'utf8' });
  if (status !== 0 && status !== 1) stop(name, `DESIGN.md n’a pas pu être comparé à celui de la branche de base (git diff : ${(error?.message ?? stderr).trim()}).`);
  // Without the header, which names the two folders.
  return stdout.slice(Math.max(0, stdout.search(/^@@/m))).trimEnd();
}

// Against the base branch, whatever the findings given.
if (values.base !== undefined) {
  const baseFolder = resolve(values.base);

  // The entries the branch adds to the list fail, but for those the base branch already holds on another
  // screen, which are named to whoever merges.
  const baseList = listOf(baseFolder);
  summary.push('', `### ${code(listName)} par rapport à la branche de base`, '');
  const { inherited, refused } = baseList ? addedEntries(known, baseList) : { inherited: [], refused: [] };
  if (!baseList) summary.push('La branche de base n’a pas encore de liste des écarts connus : c’est sa création, rien à comparer.');
  else if (!inherited.length && !refused.length) summary.push('Aucune entrée ajoutée à la liste.');
  if (refused.length) {
    failed = true;
    summary.push(`**${count(refused.length, 'entrée ajoutée', 'entrées ajoutées')}** à la liste, absente${refused.length > 1 ? 's' : ''} de celle de la branche de base. `
      + 'La liste ne s’allonge que d’écarts hérités : retirer ces entrées, et corriger les écarts.', '');
    for (const entry of refused) summary.push(`- ${code(labelOf(entry))}`);
  }
  if (inherited.length) {
    if (refused.length) summary.push('');
    summary.push(`**${count(inherited.length, 'entrée héritée ajoutée', 'entrées héritées ajoutées')}** à la liste, pour la personne qui fusionne : `
      + 'la branche de base connaît déjà chacun de ces écarts sur un autre écran.', '');
    for (const { entry, from } of inherited) summary.push(`- ${code(labelOf(entry))} — déjà connu sur ${plain(screensOf(from))}`);
  }

  // Every change of DESIGN.md, the exceptions first. None fails: each is for a human to approve.
  const lines = changedLines(baseFolder, root);
  if (!lines) summary.push('', `${code('DESIGN.md')} : aucun changement par rapport à la branche de base.`);
  else {
    summary.push('', `### Changements de ${code('DESIGN.md')} par rapport à la branche de base`, '',
      'Pour la personne qui fusionne : chaque changement de `DESIGN.md` est approuvé par un humain, les exceptions d’abord.', '');
    try {
      const { added: more, removed } = exceptionChanges(loadExceptionEntries(baseFolder), loadExceptionEntries(root));
      const listed = ({ selector, what, reason }) => `- ${selector ? 'sélecteur ' : ''}${code(what)} — ${plain(reason)}`;
      if (!more.length && !removed.length) summary.push('Exceptions : aucun changement.');
      if (more.length) summary.push(`**${count(more.length, 'exception ajoutée', 'exceptions ajoutées')}**`, '', ...more.map(listed));
      if (more.length && removed.length) summary.push('');
      if (removed.length) summary.push(`**${count(removed.length, 'exception retirée', 'exceptions retirées')}**`, '', ...removed.map(listed));
    } catch (error) {
      if (!(error instanceof DesignError)) throw error;
      summary.push(`Exceptions : elles n’ont pas pu être lues (${plain(error.message)}) ; les chercher dans les lignes changées.`);
    }
    const fence = fenceOf(lines, 3);
    summary.push('', 'Toutes les lignes changées :', '', `${fence}diff`, lines, fence);
  }
}

// Judges the findings of one check against its list: the new findings and the entries to remove both fail.
// With --prune, the entries to remove leave the list instead. A new finding that the list already holds on
// another screen is inherited: it fails like another, and with --inherit it enters the list instead. `list`
// names the check, as its option does. Only the entries `inScope` are compared: those the findings could
// hold, which `scope` names as an option of this command. `label` names what was run, `whereOf` says where a
// finding is, and `others` how the findings that share its entry are counted.
function judge({ list, label = '', scope = '', pruneScope = scope, canPrune = true, findings, entryOf, inScope = () => true, whereOf, others }) {
  const entries = known[list].filter(inScope);
  const { added: missing, stale } = compare(findings, entries, entryOf);
  // A finding is inherited from the whole list, whatever the part that found it.
  const { unknown: added, inherited } = byInheritance(missing.map((finding) => ({ ...finding, from: inheritedFrom(finding.entry, known[list]) })));
  summary.push('', `### ${code(`pnpm ${checks[list]}`)}${label}`, '');
  if (!missing.length && !stale.length) {
    summary.push(`Rien à signaler : aucun nouvel écart, aucune entrée à retirer (${count(entries.length, 'écart connu', 'écarts connus')}).`);
    return;
  }
  const shown = ({ entry, findings: [first, ...rest], from }) => {
    const more = rest.length ? ` (et ${count(rest.length, ...others)})` : '';
    const source = from.length ? ` Déjà connu sur ${plain(screensOf(from))}.` : '';
    return `- ${code(labelOf(entry))} — ${plain(whereOf(first))} : ${plain(first.message)}${more}${source}`;
  };
  if (added.length) {
    failed = true;
    summary.push(`**${count(added.length, 'nouvel écart', 'nouveaux écarts')}**, absent${added.length > 1 ? 's' : ''} de ${code(listName)} : à corriger avant la fusion.`, '', ...added.map(shown));
  } else summary.push('Aucun nouvel écart.');
  if (inherited.length && inherit) {
    known[list] = [...known[list], ...inherited.map(({ entry }) => entry)];
    rewritten = true;
    summary.push('', `**${count(inherited.length, 'écart hérité ajouté', 'écarts hérités ajoutés')}** à ${code(listName)} : la liste le${inherited.length > 1 ? 's' : ''} tient déjà sur un autre écran.`, '', ...inherited.map(shown));
  } else if (inherited.length) {
    failed = true;
    summary.push('', `**${count(inherited.length, 'écart hérité', 'écarts hérités')}**, que la liste tient déjà sur un autre écran : à corriger, ou à ajouter à la liste avec les mêmes écarts : `
      + `${code(`pnpm check:design:ratchet --${list}=<fichier>${scope} --inherit`)}.`, '', ...inherited.map(shown));
  }
  if (!stale.length) return;
  if (prune) {
    known[list] = known[list].filter((entry) => !stale.includes(entry));
    rewritten = true;
    summary.push('', `**${count(stale.length, 'entrée retirée', 'entrées retirées')}** de ${code(listName)} : l’écart n’est plus trouvé.`, '');
  } else {
    failed = true;
    const how = canPrune
      ? `avec les mêmes écarts : ${code(`pnpm check:design:ratchet --${list}=<fichier>${pruneScope} --prune`)}`
      : `après un passage complet sans ${code('--ecran')} : ${code(`pnpm check:design:ratchet --${list}=<fichier>${pruneScope} --prune`)}`;
    summary.push('', `**${count(stale.length, 'entrée à retirer', 'entrées à retirer')}** de ${code(listName)} : l’écart n’est plus trouvé. `
      + `Retirer ces lignes de la liste, ou, ${how}.`, '');
  }
  for (const entry of stale) summary.push(`- ${code(labelOf(entry))}`);
}

if (values.code !== undefined) {
  judge({
    list: 'code', findings: readFindings(values.code, checks.code), entryOf: codeEntry,
    whereOf: ({ file, line }) => `${file}:${line}`, others: ['autre ligne', 'autres lignes'],
  });
}

if (values.screen !== undefined) {
  const among = (list, { apparence, couleursForcees }) => list.some((pass) => pass.apparence.nom === apparence && pass.forcedColours === couleursForcees);
  const selectedScreens = selection ? new Set([...selection.appScreens, ...selection.consoleScreens].map(({ nom }) => nom)) : null;
  const inPass = (entry) => among(shard.passes, entry) || (shard.first && !among(passes, entry));
  const shardScope = values.shard === undefined ? '' : ` --shard=${values.shard}`;
  const scope = `${shardScope}${selection ? ` ${selection.filterSummary}` : ''}`;
  const label = selection ? `${shard.label} (${selection.filterSummary})` : shard.label;
  judge({
    list: 'screen', label, scope, pruneScope: shardScope, canPrune: !selectedScreens,
    findings: readFindings(values.screen, checks.screen), entryOf: screenEntry,
    // A part holds the entries of its own passes. When unfiltered, the first also holds those on lines of
    // DESIGN.md, which it alone reports, and those of a pass that no longer exists, which no part would ever find.
    inScope: (entry) => (entry.ecran === undefined
      ? shard.first && !selectedScreens
      : (!selectedScreens || selectedScreens.has(entry.ecran)) && inPass(entry)),
    whereOf: ({ ecran, etat, variante, apparence, couleursForcees, largeur, file, line }) => (ecran
      ? `${ecran} (${stateLabel({ etat, variante })}, ${passLabel({ apparence, couleursForcees })}, ${largeur} px)`
      : `${file}:${line}`),
    others: ['autre état ou largeur', 'autres états ou largeurs'],
  });
}

// Only the entries removed or inherited change the file: a list left as it was stays as it is written.
if (rewritten) writeFileSync(join(root, listName), formatList(known));

const text = `${summary.join('\n')}\n`;
console.log(text);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
if (failed) {
  // On the pull request, the failure sends to the summary, which holds the whole of it.
  if (process.env.GITHUB_ACTIONS === 'true') console.log(`::error title=${name}::Le design s’écarte de ce que la branche de base connaît : voir le résumé de la tâche.`);
  process.exitCode = 1;
}
