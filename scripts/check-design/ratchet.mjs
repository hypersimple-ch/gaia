// The design ratchet: how a finding of the design checks is told from another, the list of known findings
// the repository keeps, and runRatchet(), which owns Cliquet judging, --shard/--ecran scoping, --base
// comparison, --prune/--inherit mutations, and Markdown summary generation.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DesignError, loadExceptionEntries, shapeRules } from './design.mjs';
import { ScreenListError, selectScreens, shardOf } from './plan.mjs';
import { passLabel, passes, stateLabel } from './screen-meta.mjs';

// The list of known findings, at the root of a checkout: one list per check that still has known findings,
// by the name of its command. A check whose list is gone has none left on main: it runs with --strict, which
// fails on any finding, and the ratchet no longer judges it (#257).
export const listName = 'design-ecarts-connus.json';
const checks = { code: 'check:design', screen: 'check:design:screen' };

// A list that cannot be read: the ratchet stops rather than pass as « nothing known ».
class ListError extends Error {}
class RatchetStop extends Error {
  constructor(message, exitCode = 2) {
    super(message);
    this.exitCode = exitCode;
  }
}

// A finding of `pnpm check:design` as the list knows it: by its rule, its file and the value found.
const codeEntry = ({ rule, file, value }) => ({ rule, file, value });

// A finding of `pnpm check:design:screen` as the list knows it. On a screen: by its rule, its screen, its
// component entry (or, without one, its element) and its pass, the apparence with forced colours or not.
// On a line of DESIGN.md: by its rule and its component entry, or the selector of its exception.
export const anonymous = (element) => element?.replace(/#[^\s.«]*(?:react-aria|_[rR]_)[^\s.«]*/g, '#(généré)').replace(/\d+/g, '0').replace(/\u00a0/g, ' ');
export function screenEntry({ rule, ecran, component, element, selector, apparence, couleursForcees }) {
  if (ecran === null || ecran === undefined) return { rule, ...(component ? { component } : { selector }) };
  return { rule, ecran, ...(component ? { component } : { element: anonymous(element) }), apparence, couleursForcees };
}

// An entry as a human reads it in the summary and as the list is sorted.
export function labelOf({ rule, file, value, ecran, component, element, selector, apparence, couleursForcees }) {
  if (file !== undefined) return `${rule} · ${file} · ${value}`;
  if (ecran === undefined) return `${rule} · DESIGN.md · ${component ?? selector}`;
  return `${rule} · ${ecran} · ${component ?? element} · ${passLabel({ apparence, couleursForcees })}`;
}

const keyOf = (entry) => JSON.stringify(entry);

const sameFields = (a, b) => {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
};

export function readList(text) {
  const fail = (message) => { throw new ListError(`${listName} : ${message}`); };
  let lists;
  try { lists = JSON.parse(text); } catch (error) { fail(`JSON illisible (${error.message}).`); }
  if (lists === null || typeof lists !== 'object' || Array.isArray(lists)) fail('une table de listes, une par vérification, est attendue.');
  const names = Object.values(checks);
  for (const key of Object.keys(lists)) {
    if (!names.includes(key)) fail(`la liste « ${key} » n’est celle d’aucune vérification (${names.map((check) => `« ${check} »`).join(', ')}).`);
  }
  const read = (check, entryOf) => {
    const entries = lists[check];
    if (!Array.isArray(entries)) fail(`la liste « ${check} » doit être une liste d’entrées.`);
    const seen = new Set();
    return entries.map((entry, index) => {
      const where = `entrée n° ${index + 1} de « ${check} »`;
      if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) fail(`${where} : une entrée est attendue.`);
      const canonical = entryOf(entry);
      if (!sameFields(canonical, entry) || Object.values(canonical).some((value) => !['string', 'boolean'].includes(typeof value))) {
        fail(`${where} : elle ne se lit pas comme un écart de cette vérification (${JSON.stringify(entry)}).`);
      }
      if (seen.has(keyOf(canonical))) fail(`${where} : elle y figure deux fois.`);
      seen.add(keyOf(canonical));
      return canonical;
    });
  };
  const entryOf = { code: codeEntry, screen: screenEntry };
  return Object.fromEntries(Object.entries(checks).filter(([, check]) => Object.hasOwn(lists, check))
    .map(([name, check]) => [name, read(check, entryOf[name])]));
}

// Compares the findings of one run against the list of known entries: `added` holds each distinct finding
// not in the list (with the findings that share its entry), `stale` each entry no finding matches.
function compare(findings, known, entryOf) {
  const held = new Set(known.map(keyOf));
  const seen = new Set();
  const added = new Map();
  for (const finding of findings) {
    const entry = entryOf(finding);
    const key = keyOf(entry);
    seen.add(key);
    if (held.has(key)) continue;
    if (!added.has(key)) added.set(key, { entry, findings: [] });
    added.get(key).findings.push(finding);
  }
  return { added: [...added.values()], stale: known.filter((entry) => !seen.has(keyOf(entry))) };
}

// An element without a component entry, as inheritance tells it from another.
export function elementKind(element) {
  const [name] = element.split(' « ');
  const [, ...classes] = name.split(' ')[0].split('.');
  return classes.some((className) => !className.startsWith('react-aria-')) ? name : element;
}

const inheritanceKey = ({ rule, component, element, apparence, couleursForcees }) => (component ?? element) == null
  ? null : keyOf([rule, component ?? elementKind(element), shapeRules.has(rule) ? null : apparence, couleursForcees]);

function inheritedFrom(entry, known) {
  const [own, shared] = [keyOf(entry), inheritanceKey(entry)];
  if (entry.ecran === undefined || shared === null || known.some((other) => keyOf(other) === own)) return [];
  return known.filter((other) => other.ecran !== undefined && other.ecran !== entry.ecran && inheritanceKey(other) === shared);
}

const screensOf = (entries) => [...new Set(entries.map(({ ecran }) => ecran))].sort().map((ecran) => `« ${ecran} »`).join(', ');
const byInheritance = (missing) => ({ unknown: missing.filter(({ from }) => !from.length), inherited: missing.filter(({ from }) => from.length) });

function addedEntries(lists, base) {
  const added = Object.keys(lists).flatMap((name) => {
    const baseEntries = base[name] ?? [];
    const held = new Set(baseEntries.map(keyOf));
    return lists[name].filter((entry) => !held.has(keyOf(entry))).map((entry) => ({ entry, from: inheritedFrom(entry, baseEntries) }));
  });
  const { unknown, inherited } = byInheritance(added);
  return { inherited, refused: unknown.map(({ entry }) => entry) };
}

function exceptionChanges(before, after) {
  const missingFrom = (others) => { const held = new Set(others.map(keyOf)); return (exception) => !held.has(keyOf(exception)); };
  return { added: after.filter(missingFrom(before)), removed: before.filter(missingFrom(after)) };
}

// The text of the list: one entry per line, sorted by label, only for checks that have a list.
export function formatList(lists) {
  const ordered = (entries) => entries.map((entry) => [labelOf(entry), keyOf(entry)])
    .sort(([a, x], [b, y]) => (a < b ? -1 : a > b ? 1 : x < y ? -1 : x > y ? 1 : 0)).map(([, key]) => `    ${key}`);
  const written = Object.entries(checks).filter(([name]) => lists[name] !== undefined).map(([name, check]) => {
    const lines = ordered(lists[name]);
    return `  ${JSON.stringify(check)}: [${lines.length ? `\n${lines.join(',\n')}\n  ` : ''}]`;
  });
  return written.length ? `{\n${written.join(',\n')}\n}\n` : '{}\n';
}

// Markdown formatting helpers.
const fenceOf = (text, shortest) => '`'.repeat(Math.max(shortest - 1, ...(text.match(/`+/g) ?? []).map((run) => run.length)) + 1);
const code = (text) => {
  const [fence, space] = [fenceOf(text, 1), text.includes('`') ? ' ' : ''];
  return `${fence}${space}${text}${space}${fence}`;
};
const plain = (text) => text.replace(/[\\`*_<>|[\]#~]/g, '\\$&');
const count = (number, one, many) => `${number} ${number > 1 ? many : one}`;

// Deep in-process entry point for the design ratchet. Returns `{ exitCode, failed, rewritten, summary, annotation }`
// without touching process.exitCode or printing directly, so both the CLI adapter and tests drive it directly.
export function runRatchet({
  root,
  codeFile,
  screenFile,
  shard: shardText,
  ecran = [],
  base,
  prune = false,
  inherit = false,
  screens = [],
  consoleScreens = [],
  title = 'Cliquet du design',
  usage = 'pnpm check:design:ratchet [--code=<fichier>] [--screen=<fichier>] [--shard=n/m] [--ecran=<nom>] [--base=<dossier>] [--prune] [--inherit] [racine]',
} = {}) {
  const stop = (message) => { throw new RatchetStop(message, 2); };

  try {
    if (codeFile === undefined && screenFile === undefined && base === undefined) stop(`rien à juger. Usage : ${usage}`);
    if (shardText !== undefined && screenFile === undefined) stop(`--shard ne va qu’avec --screen. Usage : ${usage}`);
    if (inherit && screenFile === undefined) stop(`--inherit ne va qu’avec --screen. Usage : ${usage}`);
    if (ecran.length && screenFile === undefined) stop(`--ecran ne va qu’avec --screen. Usage : ${usage}`);
    if (ecran.length && base !== undefined) stop(`--ecran ne peut pas être combiné avec --base. Usage : ${usage}`);
    if (ecran.length && prune) stop(`--ecran ne peut pas être combiné avec --prune. Usage : ${usage}`);
    if (codeFile === '') stop(`--code sans fichier. Usage : ${usage}`);
    if (screenFile === '') stop(`--screen sans fichier. Usage : ${usage}`);
    if (base === '') stop(`--base sans dossier. Usage : ${usage}`);

    const resolvedRoot = resolve(root);

    let shard, selection;
    if (screenFile !== undefined) {
      try {
        shard = shardOf(shardText);
        if (ecran.length) selection = selectScreens({ screens, consoleScreens, ecran, shard });
      } catch (error) {
        if (error instanceof ScreenListError) stop(error.message);
        throw error;
      }
    }

    const read = (path, what) => {
      try { return readFileSync(path, 'utf8'); }
      catch (error) {
        if (error.code === 'ENOENT') stop(`${what} introuvable (${path}).`);
        throw error;
      }
    };

    const readFindings = (path, check) => {
      let findings;
      try { findings = JSON.parse(read(path, `écarts de pnpm ${check}`)); }
      catch (error) {
        if (error instanceof RatchetStop) throw error;
        stop(`écarts de pnpm ${check} illisibles (${path} : ${error.message}).`);
      }
      if (!Array.isArray(findings)) stop(`écarts de pnpm ${check} illisibles (${path} : une liste est attendue).`);
      return findings;
    };

    const listOf = (folder) => {
      let text;
      try { text = readFileSync(join(folder, listName), 'utf8'); }
      catch (error) { if (error.code === 'ENOENT') return null; throw error; }
      try { return readList(text); }
      catch (error) { if (error instanceof ListError) stop(`${error.message} (${folder})`); throw error; }
    };

    const known = listOf(resolvedRoot) ?? stop(`liste des écarts connus introuvable (${join(resolvedRoot, listName)}).`);
    for (const [option, check] of [['code', checks.code], ['screen', checks.screen]]) {
      const value = option === 'code' ? codeFile : screenFile;
      if (value !== undefined && known[option] === undefined) {
        stop(`pnpm ${check} n’a plus de liste d’écarts connus dans ${listName} : elle tourne en --strict, sans cliquet.`);
      }
    }

    const summary = [`## ${title}`];
    let failed = false;
    let rewritten = false;

    const changedLines = (before, after) => {
      for (const [folder, whose] of [[before, ' de la branche de base'], [after, '']]) read(join(folder, 'DESIGN.md'), `DESIGN.md${whose}`);
      const { status, stdout, stderr, error } = spawnSync('git', ['diff', '--no-index', '--no-color', '--no-ext-diff', '--unified=3', '--',
        join(before, 'DESIGN.md'), join(after, 'DESIGN.md')], { encoding: 'utf8' });
      if (status !== 0 && status !== 1) stop(`DESIGN.md n’a pas pu être comparé à celui de la branche de base (git diff : ${(error?.message ?? stderr).trim()}).`);
      return stdout.slice(Math.max(0, stdout.search(/^@@/m))).trimEnd();
    };

    if (base !== undefined) {
      const baseFolder = resolve(base);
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

      const lines = changedLines(baseFolder, resolvedRoot);
      if (!lines) summary.push('', `${code('DESIGN.md')} : aucun changement par rapport à la branche de base.`);
      else {
        summary.push('', `### Changements de ${code('DESIGN.md')} par rapport à la branche de base`, '',
          'Pour la personne qui fusionne : chaque changement de `DESIGN.md` est approuvé par un humain, les exceptions d’abord.', '');
        try {
          const { added: more, removed } = exceptionChanges(loadExceptionEntries(baseFolder), loadExceptionEntries(resolvedRoot));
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

    const judge = ({ list, label = '', scope = '', pruneScope = scope, canPrune = true, findings, entryOf, inScope = () => true, whereOf, others }) => {
      const entries = known[list].filter(inScope);
      const { added: missing, stale } = compare(findings, entries, entryOf);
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
    };

    if (codeFile !== undefined) {
      judge({
        list: 'code', findings: readFindings(codeFile, checks.code), entryOf: codeEntry,
        whereOf: ({ file, line }) => `${file}:${line}`, others: ['autre ligne', 'autres lignes'],
      });
    }

    if (screenFile !== undefined) {
      const among = (list, { apparence, couleursForcees }) => list.some((pass) => pass.apparence.nom === apparence && pass.forcedColours === couleursForcees);
      const selectedScreens = selection ? new Set([...selection.appScreens, ...selection.consoleScreens].map(({ nom }) => nom)) : null;
      const inPass = (entry) => among(shard.passes, entry) || (shard.first && !among(passes, entry));
      const shardScope = shardText === undefined ? '' : ` --shard=${shardText}`;
      const scope = `${shardScope}${selection ? ` ${selection.filterSummary}` : ''}`;
      const label = selection ? `${shard.label} (${selection.filterSummary})` : shard.label;
      judge({
        list: 'screen', label, scope, pruneScope: shardScope, canPrune: !selectedScreens,
        findings: readFindings(screenFile, checks.screen), entryOf: screenEntry,
        inScope: (entry) => (entry.ecran === undefined
          ? shard.first && !selectedScreens
          : (!selectedScreens || selectedScreens.has(entry.ecran)) && inPass(entry)),
        whereOf: ({ ecran: screenName, etat, variante, apparence, couleursForcees, largeur, file, line }) => (screenName
          ? `${screenName} (${stateLabel({ etat, variante })}, ${passLabel({ apparence, couleursForcees })}, ${largeur} px)`
          : `${file}:${line}`),
        others: ['autre état ou largeur', 'autres états ou largeurs'],
      });
    }

    if (rewritten) writeFileSync(join(resolvedRoot, listName), formatList(known));

    return {
      exitCode: failed ? 1 : 0,
      failed,
      rewritten,
      summary: `${summary.join('\n')}\n`,
      annotation: failed ? `::error title=${title}::Le design s’écarte de ce que la branche de base connaît : voir le résumé de la tâche.` : null,
    };
  } catch (error) {
    if (error instanceof RatchetStop) {
      return {
        exitCode: error.exitCode,
        failed: true,
        rewritten: false,
        summary: '',
        error: error.message,
        annotation: null,
      };
    }
    throw error;
  }
}
