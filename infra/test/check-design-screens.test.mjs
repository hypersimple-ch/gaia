// The list of screens and states the rendered design check opens: what it covers, what it leaves out and why,
// and how it reaches loading and pending states. No browser, no backend.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { held } from '../../scripts/check-design/answers.mjs';
import * as chat from '../../scripts/check-design/chat.mjs';
import { planOf, ScreenListError, screens, states } from '../../scripts/check-design/screens.mjs';

const reach = async () => {};

// A screen that takes the states given, and leaves out every other state with a reason.
const screen = (nom, covered, extra = {}) => ({
  nom, path: `/${nom}`,
  etats: covered.map((etat) => ({ etat, reached: reach })),
  exclus: Object.fromEntries(states.filter((etat) => !covered.includes(etat)).map((etat) => [etat, 'Sans objet.'])),
  ...extra,
});

test('the nine states are rest, loading, pending, error under a field, empty, success, access removed, open dialog and open menu', () => {
  assert.deepEqual(states, ['repos', 'chargement', 'attente', 'erreur sous un champ', 'vide', 'réussite', 'accès retiré',
    'dialogue ouvert', 'menu ouvert']);
});

test('the check opens connexion, invitation and the three administration tabs, each accounting for every state', () => {
  const plan = planOf(screens);
  assert.deepEqual([...new Set(plan.map(({ ecran }) => ecran))],
    ['connexion', 'invitation', 'administration utilisateurs', 'administration crédits', 'administration journal']);
  for (const { nom, etats, exclus } of screens) {
    const covered = new Set(etats.map(({ etat }) => etat));
    assert.deepEqual([...states].filter((etat) => !covered.has(etat)).sort(), Object.keys(exclus).sort(), nom);
    for (const [etat, raison] of Object.entries(exclus)) assert.ok(raison.trim(), `${nom}, ${etat}`);
  }
});

test('every loading and pending state holds a server response in the browser', () => {
  const frozen = planOf(screens).filter(({ etat }) => etat === 'chargement' || etat === 'attente');
  assert.ok(frozen.length > 0);
  for (const { ecran, etat, reponses } of frozen) {
    assert.ok(Object.values(reponses ?? {}).includes(held), `${ecran}, ${etat}`);
  }
});

test('a plan lists each state of each screen once, with its variant', () => {
  const plan = planOf([
    screen('premier', ['repos', 'erreur sous un champ'], {
      etats: [
        { etat: 'repos', reached: reach },
        { etat: 'erreur sous un champ', variante: 'adresse', reached: reach },
        { etat: 'erreur sous un champ', variante: 'mot de passe', reached: reach },
      ],
    }),
    screen('second', ['vide']),
  ]);
  assert.deepEqual(plan.map(({ ecran, etat, variante }) => [ecran, etat, variante]), [
    ['premier', 'repos', undefined],
    ['premier', 'erreur sous un champ', 'adresse'],
    ['premier', 'erreur sous un champ', 'mot de passe'],
    ['second', 'vide', undefined],
  ]);
});

test('a list that leaves a state unaccounted, covers and leaves out the same state, or names an unknown state is refused', () => {
  const unaccounted = screen('premier', ['repos']);
  delete unaccounted.exclus.vide;
  const both = screen('premier', ['repos']);
  both.exclus.repos = 'Sans objet.';
  for (const list of [
    [unaccounted],
    [both],
    [screen('premier', ['repos'], { etats: [{ etat: 'ouvert', reached: reach }, { etat: 'repos', reached: reach }] })],
    [{ ...screen('premier', ['repos']), exclus: { ...screen('premier', ['repos']).exclus, ferme: 'Sans objet.' } }],
  ]) {
    assert.throws(() => planOf(list), ScreenListError);
  }
});

test('a left-out state without a reason, a repeated state or screen, and a state that cannot be reached are refused', () => {
  const noReason = screen('premier', ['repos']);
  noReason.exclus.vide = ' ';
  for (const list of [
    [noReason],
    [screen('premier', ['repos'], { etats: [{ etat: 'repos', reached: reach }, { etat: 'repos', reached: reach }] })],
    [screen('premier', ['repos']), screen('premier', ['vide'])],
    [screen('premier', ['repos'], { etats: [{ etat: 'repos' }] })],
    [screen('premier', ['repos'], { path: undefined })],
  ]) {
    assert.throws(() => planOf(list), ScreenListError);
  }
});

// The keys of the first object type or object literal after `anchor` in a source file of the backend, each
// with whether it is required: what the backend returns, read where it is declared.
function declaredKeys(file, anchor) {
  const source = readFileSync(new URL(`../../apps/backend/src/${file}`, import.meta.url), 'utf8');
  const at = source.indexOf(anchor);
  assert.ok(at >= 0, `${file} : « ${anchor} » introuvable`);
  const start = source.indexOf('{', at + anchor.length - 1);
  const entries = [];
  let depth = 0, entry = '';
  for (const character of source.slice(start + 1)) {
    if ('{([<'.includes(character)) depth += 1;
    if ('})]>'.includes(character)) depth -= 1;
    if (depth < 0) break;
    if (depth === 0 && (character === ';' || character === ',')) { entries.push(entry); entry = ''; } else entry += character;
  }
  entries.push(entry);
  return new Map(entries.map((text) => /^\s*(\w+)(\??):/.exec(text)).filter(Boolean).map(([, key, optional]) => [key, !optional]));
}

// Asserts that `value` has every required key the backend declares, and no other key.
function hasShape(value, keys, what) {
  for (const key of Object.keys(value)) assert.ok(keys.has(key), `${what} : clé « ${key} » que le serveur ne renvoie pas`);
  for (const [key, required] of keys) if (required) assert.ok(key in value, `${what} : clé « ${key} » manquante`);
}

test('the chat responses the browser gives have the shapes the backend returns', () => {
  const thread = declaredKeys('chat.ts', 'const result: {');
  const snapshot = declaredKeys('chat.ts', 'read(userId: string, id: string): Promise<{');
  const message = declaredKeys('chat.ts', 'type ChatMessage = {');
  const variant = declaredKeys('chat.ts', 'type Variant = {');
  const answerModel = declaredKeys('model-catalogue.ts', 'export type ModelTrace = {');
  answerModel.delete('maxPrice');
  const model = declaredKeys('model-catalogue.ts', 'return route ? [{');

  const now = Date.parse('2026-12-07T10:00:00Z');
  for (const item of [...chat.threads(now), ...chat.searchResults(now)]) hasShape(item, thread, 'conversation de l’historique');
  assert.ok(chat.searchResults(now).every((item) => `${item.title} ${item.snippet}`.includes(chat.searchQuery)));
  for (const [name, view] of Object.entries({ terminée: chat.conversation, 'en cours': chat.runningConversation })) {
    hasShape(view, snapshot, `conversation ${name}`);
    for (const item of view.messages) {
      hasShape(item, message, `message de la conversation ${name}`);
      if (item.model) hasShape(item.model, answerModel, `modèle d’une réponse de la conversation ${name}`);
    }
    for (const item of view.variants) hasShape(item, variant, `variante de la conversation ${name}`);
  }
  assert.equal(chat.runningConversation.status, 'running');
  assert.ok(chat.conversation.variants.length > 1);
  assert.deepEqual(Object.keys(chat.catalogue), ['models']);
  assert.ok(chat.catalogue.models.length > 1);
  for (const item of chat.catalogue.models) hasShape(item, model, 'modèle du catalogue');
  assert.equal(chat.catalogue.models.filter((item) => item.default).length, 1);
  // GET /api/credits/me (credits.ts, ownView).
  assert.deepEqual(Object.keys(chat.exhaustedBudget).sort(), ['alerts', 'percentUsed']);
});
