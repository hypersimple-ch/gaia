// The list of screens and states the rendered design check opens: what it covers, what it leaves out and why,
// and how it reaches loading and pending states. No browser, no backend.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { held } from '../../scripts/check-design/answers.mjs';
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
