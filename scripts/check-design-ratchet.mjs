// Design ratchet: fails when a design check finds something the list of known findings does not hold, so
// that no pull request adds drift from DESIGN.md, and when an entry of the list is no longer found, so that
// the list follows each fix. It reads the findings the checks wrote with --json (--code for pnpm check:design,
// --screen for pnpm check:design:screen), and the list the repository keeps (design-ecarts-connus.json, see
// check-design/ratchet.mjs).
// With --shard=n/m, the findings of the rendered check are those of part n of m: only the entries of its own
// passes are compared, and the first part alone judges the entries on lines of DESIGN.md.
// With --base=<folder>, a checkout of the base branch of a pull request, it also fails on any entry the list
// of the base branch does not hold: the list never gets longer. It then lists every change of DESIGN.md since
// the base branch, the exceptions first, for whoever merges the pull request: a change alone does not fail.
// With --prune, it rewrites the list without the entries the given findings no longer hold. It never adds one.
// Usage: pnpm check:design:ratchet [--code=<file>] [--screen=<file>] [--shard=n/m] [--base=<folder>] [--prune] [root]
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DesignError, readHeader } from './check-design/design.mjs';
import { addedEntries, checks, codeEntry, compare, exceptionChanges, formatList, labelOf, ListError, listName, passLabel, readList, screenEntry } from './check-design/ratchet.mjs';
import { readOptions, stop } from './check-design/report.mjs';
import { passes, ScreenListError, shardOf, stateLabel } from './check-design/screens.mjs';

const name = 'Cliquet du design';
const usage = 'pnpm check:design:ratchet [--code=<fichier>] [--screen=<fichier>] [--shard=n/m] [--base=<dossier>] [--prune] [racine]';
const { values, given: { prune }, operands: roots } = readOptions(name, usage, process.argv.slice(2), ['code', 'screen', 'shard', 'base'], ['prune']);
if (values.code === undefined && values.screen === undefined && values.base === undefined) stop(name, `rien à juger. Usage : ${usage}`);
if (values.shard !== undefined && values.screen === undefined) stop(name, `--shard ne va qu’avec --screen. Usage : ${usage}`);
for (const option of ['code', 'screen']) if (values[option] === '') stop(name, `--${option} sans fichier. Usage : ${usage}`);
if (values.base === '') stop(name, `--base sans dossier. Usage : ${usage}`);
if (roots.length > 1) stop(name, `une seule racine, reçu ${roots.join(', ')}.`);
const root = resolve(roots[0] ?? fileURLToPath(new URL('../', import.meta.url)));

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
let pruned = false;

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

  // The entries the branch adds to the list fail.
  const baseList = listOf(baseFolder);
  summary.push('', `### ${code(listName)} par rapport à la branche de base`, '');
  const added = baseList ? addedEntries(known, baseList) : [];
  if (!baseList) summary.push('La branche de base n’a pas encore de liste des écarts connus : c’est sa création, rien à comparer.');
  else if (!added.length) summary.push('Aucune entrée ajoutée à la liste.');
  else {
    failed = true;
    summary.push(`**${count(added.length, 'entrée ajoutée', 'entrées ajoutées')}** à la liste, absente${added.length > 1 ? 's' : ''} de celle de la branche de base. `
      + 'La liste ne s’allonge jamais : retirer ces entrées, et corriger les écarts.', '');
    for (const entry of added) summary.push(`- ${code(labelOf(entry))}`);
  }

  // Every change of DESIGN.md, the exceptions first. None fails: each is for a human to approve.
  const lines = changedLines(baseFolder, root);
  if (!lines) summary.push('', `${code('DESIGN.md')} : aucun changement par rapport à la branche de base.`);
  else {
    summary.push('', `### Changements de ${code('DESIGN.md')} par rapport à la branche de base`, '',
      'Pour la personne qui fusionne : chaque changement de `DESIGN.md` est approuvé par un humain, les exceptions d’abord.', '');
    try {
      const { added: more, removed } = exceptionChanges(readHeader(baseFolder).tokens, readHeader(root).tokens);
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
// With --prune, the entries to remove leave the list instead. `list` names the check, as its option does. Only
// the entries `inScope` are compared: those the findings could hold, which `scope` names as an option of this
// command. `label` names what was run, `whereOf` says where a finding is, and `others` how the findings that
// share its entry are counted.
function judge({ list, label = '', scope = '', findings, entryOf, inScope = () => true, whereOf, others }) {
  const entries = known[list].filter(inScope);
  const { added, stale } = compare(findings, entries, entryOf);
  summary.push('', `### ${code(`pnpm ${checks[list]}`)}${label}`, '');
  if (!added.length && !stale.length) {
    summary.push(`Rien à signaler : aucun nouvel écart, aucune entrée à retirer (${count(entries.length, 'écart connu', 'écarts connus')}).`);
    return;
  }
  if (added.length) {
    failed = true;
    summary.push(`**${count(added.length, 'nouvel écart', 'nouveaux écarts')}**, absent${added.length > 1 ? 's' : ''} de ${code(listName)} : à corriger avant la fusion.`, '');
    for (const { entry, findings: [first, ...rest] } of added) {
      const more = rest.length ? ` (et ${count(rest.length, ...others)})` : '';
      summary.push(`- ${code(labelOf(entry))} — ${plain(whereOf(first))} : ${plain(first.message)}${more}`);
    }
  } else summary.push('Aucun nouvel écart.');
  if (!stale.length) return;
  if (prune) {
    known[list] = known[list].filter((entry) => !stale.includes(entry));
    pruned = true;
    summary.push('', `**${count(stale.length, 'entrée retirée', 'entrées retirées')}** de ${code(listName)} : l’écart n’est plus trouvé.`, '');
  } else {
    failed = true;
    summary.push('', `**${count(stale.length, 'entrée à retirer', 'entrées à retirer')}** de ${code(listName)} : l’écart n’est plus trouvé. `
      + `Retirer ces lignes de la liste, ou, avec les mêmes écarts : ${code(`pnpm check:design:ratchet --${list}=<fichier>${scope} --prune`)}.`, '');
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
  let shard;
  try { shard = shardOf(values.shard); }
  catch (error) { if (error instanceof ScreenListError) stop(name, error.message); throw error; }
  const among = (list, { apparence, couleursForcees }) => list.some((pass) => pass.apparence.nom === apparence && pass.forcedColours === couleursForcees);
  judge({
    list: 'screen', label: shard.label, scope: values.shard === undefined ? '' : ` --shard=${values.shard}`, findings: readFindings(values.screen, checks.screen), entryOf: screenEntry,
    // A part holds the entries of its own passes. The first also holds those on lines of DESIGN.md, which it
    // alone reports, and those of a pass that no longer exists, which no part would ever find.
    inScope: (entry) => (entry.ecran === undefined ? shard.first : among(shard.passes, entry) || (shard.first && !among(passes, entry))),
    whereOf: ({ ecran, etat, variante, apparence, couleursForcees, largeur, file, line }) => (ecran
      ? `${ecran} (${stateLabel({ etat, variante })}, ${passLabel({ apparence, couleursForcees })}, ${largeur} px)`
      : `${file}:${line}`),
    others: ['autre état ou largeur', 'autres états ou largeurs'],
  });
}

// Only the entries removed change the file: a list nothing leaves stays as it is written.
if (pruned) writeFileSync(join(root, listName), formatList(known));

const text = `${summary.join('\n')}\n`;
console.log(text);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
if (failed) {
  // On the pull request, the failure sends to the summary, which holds the whole of it.
  if (process.env.GITHUB_ACTIONS === 'true') console.log(`::error title=${name}::Le design s’écarte de ce que la branche de base connaît : voir le résumé de la tâche.`);
  process.exitCode = 1;
}
