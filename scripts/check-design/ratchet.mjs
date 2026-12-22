// The design ratchet: how a finding of the design checks is told from another, the list of known findings
// the repository keeps, and what a run of a check changes to it. A finding the list does not hold is new; an
// entry of the list no longer found is to be removed. The list only ever gets shorter, but for the inherited
// findings of the rendered check: those it already holds on another screen.

// The list of known findings, at the root of a checkout: one list per check that still has known findings,
// by the name of its command. A check whose list is gone has none left on main: it runs with --strict, which
// fails on any finding, and the ratchet no longer judges it (#257).
export const listName = 'design-ecarts-connus.json';
export const checks = { code: 'check:design', screen: 'check:design:screen' };

// A list that cannot be read: the ratchet stops rather than pass as « nothing known ».
export class ListError extends Error {}

// A finding of `pnpm check:design` as the list knows it: by its rule, its file and the value found. Not by
// its line, which moves with the code around it, nor by its message.
export const codeEntry = ({ rule, file, value }) => ({ rule, file, value });

// A finding of `pnpm check:design:screen` as the list knows it. On a screen: by its rule, its screen, its
// component entry (or, without one, its element) and its pass, the apparence with forced colours or not. Not
// by its state, its width or its message. The ids React and React Aria generate change from one render to the
// next, and with the elements around them; the numbers an element shows (a time, a date) change between two
// runs: neither tells an element apart. Nor does the space of its text, non-breaking before « ? » or « : »
// (DESIGN.md, « Dates, heures et nombres ») or ordinary: an entry reads with ordinary ones. On a line of
// DESIGN.md: by its rule and its component entry, or the selector of its exception; not by its line, which
// moves with the lines above it.
export const anonymous = (element) => element?.replace(/#[^\s.«]*(?:react-aria|_[rR]_)[^\s.«]*/g, '#(généré)').replace(/\d+/g, '0').replace(/\u00a0/g, ' ');
export function screenEntry({ rule, ecran, component, element, selector, apparence, couleursForcees }) {
  if (!ecran) return component ? { rule, component } : { rule, selector };
  return { rule, ecran, ...(component ? { component } : { element: anonymous(element) }), apparence, couleursForcees: Boolean(couleursForcees) };
}

// How the pass of a finding on a screen reads: its apparence, with forced colours or not.
export const passLabel = ({ apparence, couleursForcees }) => (couleursForcees ? `${apparence}, couleurs forcées` : apparence);

// How an entry reads, in a summary: « rule · file · value », « rule · screen · component or element · pass »,
// or « rule · DESIGN.md · component or selector ».
export function labelOf({ rule, file, value, ecran, component, element, selector, apparence, couleursForcees }) {
  if (file !== undefined) return [rule, file, value].join(' · ');
  if (ecran === undefined) return [rule, 'DESIGN.md', component ?? selector].join(' · ');
  return [rule, ecran, component ?? element, passLabel({ apparence, couleursForcees })].join(' · ');
}

// What tells an entry from another: its fields, in the order its check gives them.
const keyOf = (entry) => JSON.stringify(entry);

const sameFields = (a, b) => keyOf(Object.entries(a).sort()) === keyOf(Object.entries(b).sort());

// The entries of each check that has a list, read from the text of the list; a check without one is left
// out. An entry must read exactly as its check would write it: anything else would never be found, and would
// stay in the list for ever. A list of no check would never be read.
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

// What a run of a check changes to the list: the findings the list does not hold (`added`, each with the
// findings that share its entry) and the entries no longer found (`stale`).
export function compare(findings, known, entryOf) {
  const found = Map.groupBy(findings, (finding) => keyOf(entryOf(finding)));
  const held = new Set(known.map(keyOf));
  return {
    added: [...found].filter(([key]) => !held.has(key)).map(([, same]) => ({ entry: entryOf(same[0]), findings: same })),
    stale: known.filter((entry) => !found.has(keyOf(entry))),
  };
}

// An element without a component entry, as inheritance tells it from another. One that carries a class of
// the interface is the same whatever its label: the link of a table row, under each name it shows. Any other
// is the same with the same label only: nothing else tells a bare button from another, and the classes React
// Aria gives every control (`react-aria-Button`) say nothing of the interface.
export function elementKind(element) {
  const [name] = element.split(' « ');
  const [, ...classes] = name.split(' ')[0].split('.');
  return classes.some((className) => !className.startsWith('react-aria-')) ? name : element;
}

// The rules of a component's shape: its corners, its type, its size and its padding. The apparence de
// l'espace changes colours only: a shape known under one apparence is the same under the others.
const shapeRules = new Set(['rayon', 'angle-continu', 'typographie', 'hauteur', 'hauteur-min', 'dimensions', 'largeur', 'marge-interne']);

// What an inherited finding shares with the entries it comes from: its rule, its component entry or its
// element, and its pass; for a rule of shape, forced colours or not only. Null for a finding that has
// neither a component entry nor an element.
const inheritanceKey = ({ rule, component, element, apparence, couleursForcees }) => (component ?? element) == null
  ? null : keyOf([rule, component ?? elementKind(element), shapeRules.has(rule) ? null : apparence, couleursForcees]);

// The entries of a list a finding on a screen is inherited from: those that hold the same finding on another
// screen. A new screen, or a new state of a screen, shows the components of @gaia/ui with the findings they
// already have elsewhere. None when the finding is of a new kind, when the list already holds it, and for a
// finding without a screen: one on a line of DESIGN.md, or one of `pnpm check:design`.
export function inheritedFrom(entry, known) {
  const [own, shared] = [keyOf(entry), inheritanceKey(entry)];
  if (entry.ecran === undefined || shared === null || known.some((other) => keyOf(other) === own)) return [];
  return known.filter((other) => other.ecran !== undefined && other.ecran !== entry.ecran && inheritanceKey(other) === shared);
}

// The screens that hold the entries a finding is inherited from, as a summary names them.
export const screensOf = (entries) => [...new Set(entries.map(({ ecran }) => ecran))].sort().map((ecran) => `« ${ecran} »`).join(', ');

// Sorts findings that a list does not hold, each with the entries it is inherited `from`, into those of a new
// kind and those inherited.
export const byInheritance = (missing) => ({ unknown: missing.filter(({ from }) => !from.length), inherited: missing.filter(({ from }) => from.length) });

// The entries of a list the list of the base branch does not hold, over every check. Those the base branch
// already holds on another screen are `inherited`, each with the entries it comes `from`; the list never gets
// longer otherwise, so the others are `refused`. A list the base branch no longer has holds nothing: one that
// comes back is refused, entry by entry.
export function addedEntries(lists, base) {
  const added = Object.keys(lists).flatMap((name) => {
    const baseEntries = base[name] ?? [];
    const held = new Set(baseEntries.map(keyOf));
    return lists[name].filter((entry) => !held.has(keyOf(entry))).map((entry) => ({ entry, from: inheritedFrom(entry, baseEntries) }));
  });
  const { unknown, inherited } = byInheritance(added);
  return { inherited, refused: unknown.map(({ entry }) => entry) };
}

// The exceptions of a DESIGN.md header, one per exempted value of a file or per selector, each with its
// reason: what a pull request adds to them or removes from them is shown first to whoever merges it. Read as
// they are written, without judging them: the checks stop on a malformed one.
function exceptionsOf(tokens) {
  const list = Array.isArray(tokens.exceptions) ? tokens.exceptions : [];
  return list.flatMap((entry) => {
    if (entry === null || typeof entry !== 'object') return [{ what: JSON.stringify(entry), reason: '' }];
    const reason = String(entry.raison ?? '').trim();
    if (entry.selecteur !== undefined) return [{ selector: true, what: String(entry.selecteur).trim(), reason }];
    return [entry.valeurs].flat().map((value) => ({ what: `${entry.fichier} · ${value}`, reason }));
  });
}

// The exceptions a DESIGN.md header adds to those of another, and those it removes.
export function exceptionChanges(before, after) {
  const missingFrom = (others) => { const held = new Set(others.map(keyOf)); return (exception) => !held.has(keyOf(exception)); };
  const [old, current] = [exceptionsOf(before), exceptionsOf(after)];
  return { added: current.filter(missingFrom(old)), removed: old.filter(missingFrom(current)) };
}

// The text of the list: one entry per line, in the order of what they read as, so that a pull request shows
// the entries it removes, and nothing else. Only the checks that have a list are written.
export function formatList(lists) {
  const ordered = (entries) => entries.map((entry) => [labelOf(entry), keyOf(entry)])
    .sort(([a, x], [b, y]) => (a < b ? -1 : a > b ? 1 : x < y ? -1 : x > y ? 1 : 0)).map(([, key]) => `    ${key}`);
  const written = Object.entries(checks).filter(([name]) => lists[name] !== undefined).map(([name, check]) => {
    const lines = ordered(lists[name]);
    return `  ${JSON.stringify(check)}: [${lines.length ? `\n${lines.join(',\n')}\n  ` : ''}]`;
  });
  return written.length ? `{\n${written.join(',\n')}\n}\n` : '{}\n';
}
