// The list of screens and states the rendered design check opens: what it covers, what it leaves out and why,
// and how it reaches loading and pending states. No browser, no backend.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { held, kept } from '../../scripts/check-design/answers.mjs';
import { gaiaParDefaut } from '../../scripts/check-design/apparences.mjs';
import * as administration from '../../scripts/check-design/administration.mjs';
import * as chat from '../../scripts/check-design/chat.mjs';
import * as fournisseur from '../../scripts/check-design/console.mjs';
import { consoleScreens, consoleSessions } from '../../scripts/check-design/console-screens.mjs';
import { brandingInput } from '../../packages/provisioning/src/index.js';
import { buildRunPlan, capturesConfig, concurrencyOf, coverageOf, defaultConcurrency, pagesLeftOut, planOf, prepareCapturesDir, RunnerOptionError, runPlan, runTasks, ScreenListError, selectScreens, shardOf, unopenedPages } from '../../scripts/check-design/plan.mjs';
import { captureName, grandEcran, passes, sessions, states, viewportsOf } from '../../scripts/check-design/screen-meta.mjs';
import { screens } from '../../scripts/check-design/screens.mjs';
import { withDisposableRun } from '../../scripts/disposable-console.mjs';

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

test('the check opens connexion, invitation, the three administration tabs, the private chat, réglages and an unknown address, each accounting for every state', () => {
  const plan = planOf(screens);
  assert.deepEqual([...new Set(plan.map(({ ecran }) => ecran))],
    ['connexion', 'invitation', 'administration utilisateurs', 'administration crédits', 'administration journal', 'chat privé', 'réglages',
      'page introuvable']);
  for (const { nom, etats, exclus } of screens) {
    const covered = new Set(etats.map(({ etat }) => etat));
    assert.deepEqual([...states].filter((etat) => !covered.has(etat)).sort(), Object.keys(exclus).sort(), nom);
    for (const [etat, raison] of Object.entries(exclus)) assert.ok(raison.trim(), `${nom}, ${etat}`);
  }
  const adminCredits = screens.find(({ nom }) => nom === 'administration crédits');
  assert.ok(adminCredits);
  assert.equal(adminCredits.etats.some(({ variante }) => variante?.includes('prochain')), false);
  for (const etat of ['attente', 'réussite']) {
    const entry = adminCredits.etats.find((candidate) => candidate.etat === etat);
    assert.ok(entry?.reponses?.['PUT /api/admin/credits/limits'], `administration crédits ${etat} should mock PUT /api/admin/credits/limits`);
  }
  assert.ok(administration.limitsSaved);
});

test('the console fournisseur opens connexion, its espaces, a new espace, the fiche of an espace, an unknown address and its error page, each accounting for every state', () => {
  const plan = planOf(consoleScreens, { sessions: consoleSessions });
  assert.deepEqual([...new Set(plan.map(({ ecran }) => ecran))],
    ['console connexion', 'console espaces', 'console nouvel espace', 'console apparence', 'console accès', 'console capacités',
      'console reprise', 'console catalogue', 'console crédits', 'console service ia', 'console avis', 'console page introuvable',
      'console indisponible']);
  for (const { nom, etats, exclus } of consoleScreens) {
    const covered = new Set(etats.map(({ etat }) => etat));
    assert.deepEqual([...states].filter((etat) => !covered.has(etat)).sort(), Object.keys(exclus).sort(), nom);
  }
  // Every state but the connexion is shown signed in as the fournisseur.
  for (const { ecran, etat, variante, session } of plan) {
    assert.equal(session, ecran === 'console connexion' ? undefined : 'fournisseur', `${ecran}, ${etat}, ${variante}`);
  }
});

test('the espaces of the console filter their list and open the invitation of a row; the fiche opens the other invitation dialogs and holds the recovery', () => {
  const plan = planOf(consoleScreens, { sessions: consoleSessions });
  const shown = (ecran) => plan.filter((render) => render.ecran === ecran).map(({ etat, variante }) => `${etat}, ${variante}`);
  for (const state of ['repos, à traiter', 'menu ouvert, filtre des états', 'vide, aucun résultat', 'dialogue ouvert, transmettre l’invitation', 'vide, undefined',
    'menu ouvert, actions d’une ligne', 'menu ouvert, tiroir Menu', 'menu ouvert, compte', 'repos, barre repliée', 'menu ouvert, compte depuis la bande',
    'menu ouvert, explication d’un état']) {
    assert.ok(shown('console espaces').includes(state), state);
  }
  for (const state of ['dialogue ouvert, transmettre l’invitation', 'dialogue ouvert, renouveler le lien', 'dialogue ouvert, corriger l’adresse e-mail',
    'dialogue ouvert, désactiver', 'attente, reprise de l’invitation', 'repos, invitation transmise', 'repos, renouvellement refusé']) {
    assert.ok(shown('console accès').includes(state), state);
  }
  for (const state of ['repos, undefined', 'erreur sous un champ, champs requis', 'erreur sous un champ, reprise refusée', 'attente, undefined']) {
    assert.ok(shown('console reprise').includes(state), state);
  }
  // The empty list is that of a console without espace; the others list the prepared inventory.
  assert.deepEqual(plan.filter(({ ecran, inventaire }) => ecran === 'console espaces' && inventaire === 'vide').map(({ etat }) => etat), ['vide']);
});

test('the connexion of the console is shown where a session that ended leads, at the step of the address and at that of the password; the other screens of the console say so (#366)', () => {
  const plan = planOf(consoleScreens, { sessions: consoleSessions });
  assert.deepEqual(plan.filter(({ ecran, etat }) => ecran === 'console connexion' && etat === 'accès retiré').map(({ variante, path, largeurs }) => [variante, path, largeurs]), [
    ['session expirée', '/connexion?session=expiree', [390, 1366]],
    ['session expirée, mot de passe', '/connexion?session=expiree', [390, 1366]],
  ]);
  // A screen that needs a session says where its end is shown.
  assert.match(consoleScreens.find(({ nom }) => nom === 'console crédits').exclus['accès retiré'], /« accès retiré, session expirée »/);
});

test('the fiche of an espace whose provisioning is not confirmed is shown in its five tabs, the explanation of its initial apparence open in « Apparence » (#365)', () => {
  const plan = planOf(consoleScreens, { sessions: consoleSessions });
  const shown = (ecran) => plan.filter((render) => render.ecran === ecran).map(({ etat, variante }) => `${etat}, ${variante}`);
  for (const ecran of ['console accès', 'console capacités', 'console catalogue', 'console crédits']) {
    assert.ok(shown(ecran).includes('repos, provisionnement non confirmé'), ecran);
  }
  // « Apparence » of such an espace is the fiche of the recovery.
  for (const state of ['repos, undefined', 'menu ouvert, informations']) assert.ok(shown('console reprise').includes(state), state);
});

test('the tabs Accès and Routes IA read their page again from one ⟳: no state of a second one, and « Réessayer » where a change was not confirmed', () => {
  const plan = planOf(consoleScreens, { sessions: consoleSessions });
  const shown = (ecran) => plan.filter((render) => render.ecran === ecran).map(({ etat, variante }) => `${etat}, ${variante}`);
  assert.deepEqual(shown('console accès').filter((state) => state.startsWith('chargement')), ['chargement, actualisation de l’invitation']);
  assert.ok(shown('console accès').includes('erreur sous un champ, modification non confirmée'));
  assert.deepEqual(shown('console catalogue').filter((state) => state.startsWith('chargement')), ['chargement, actualisation']);
  assert.ok(shown('console catalogue').includes('erreur sous un champ, réglages du chat, enregistrement non confirmé'));
});

test('the page Apparence of the console shows what Gaia does with each logo: readable, one colour too clear, white, several colours on the plate, a white part, a logo for a light background', () => {
  const plan = planOf(consoleScreens, { sessions: consoleSessions });
  const shown = plan.filter(({ ecran }) => ecran === 'console apparence').map(({ etat, variante }) => `${etat}, ${variante}`);
  for (const state of ['repos, logo lisible', 'repos, logo trop clair d’une seule couleur', 'repos, logo blanc', 'repos, logo trop clair de plusieurs couleurs',
    'repos, logo en partie blanc', 'repos, logo pour fond clair ajouté']) {
    assert.ok(shown.includes(state), state);
  }
});

test('every state is shown at 390 and 1366 px, but for the drawer of the bar (« Navigation » in the application, « Menu » in the console) and the row of tabs of a fiche at its start and at its end, which exist on a phone only, and the sidebar folded into its rail, which exists on a laptop only', () => {
  const plan = [...planOf(screens), ...planOf(consoleScreens, { sessions: consoleSessions })];
  assert.deepEqual(plan.filter(({ largeurs }) => largeurs.join() !== '390,1366').map(({ ecran, etat, variante, largeurs }) => [ecran, etat, variante, largeurs]), [
    ['administration utilisateurs', 'repos', 'barre repliée', [1366]],
    ['chat privé', 'menu ouvert', 'tiroir ouvert', [390]],
    ['chat privé', 'attente', 'déconnexion', [1366]],
    ['chat privé', 'erreur sous un champ', 'déconnexion non confirmée', [1366]],
    ['chat privé', 'repos', 'barre repliée', [1366]],
    ['chat privé', 'repos', 'recherche depuis la bande', [1366]],
    ['chat privé', 'repos', 'infobulle de la bande', [1366]],
    ['chat privé', 'menu ouvert', 'compte depuis la bande', [1366]],
    ['réglages', 'repos', 'barre repliée', [1366]],
    ['console espaces', 'menu ouvert', 'tiroir Menu', [390]],
    ['console espaces', 'attente', 'déconnexion', [1366]],
    ['console espaces', 'repos', 'barre repliée', [1366]],
    ['console espaces', 'menu ouvert', 'compte depuis la bande', [1366]],
    ['console accès', 'repos', 'onglets au début', [390]],
    ['console crédits', 'repos', 'onglets au bout', [390]],
  ]);
  assert.match(coverageOf(screens).join('\n'), /repos, barre repliée \(1366 px seulement\)/);
  assert.match(coverageOf(consoleScreens).join('\n'), /menu ouvert, tiroir Menu \(390 px seulement\)/);
  assert.match(coverageOf(screens).join('\n'), /menu ouvert, tiroir ouvert \(390 px seulement\)/);
  // The menu of the account opens on every screen that shows the bar (#347), the réglages included.
  for (const ecran of ['administration utilisateurs', 'administration crédits', 'administration journal', 'chat privé', 'réglages']) {
    assert.ok(plan.some((render) => render.ecran === ecran && render.etat === 'menu ouvert' && render.largeurs.join() === '390,1366'), ecran);
  }
  assert.deepEqual(planOf([screen('premier', ['repos'], { etats: [{ etat: 'repos', largeurs: [1366], reached: reach }] })])[0].largeurs, [1366]);
  for (const largeurs of [[], [1024], [390, 1280], '390']) {
    assert.throws(() => planOf([screen('premier', ['repos'], { etats: [{ etat: 'repos', largeurs, reached: reach }] })]), ScreenListError, String(largeurs));
  }
});

test('the screens of the console and of the administration are also shown at 1920 px, under Gaia par défaut only, in each state shown on a laptop', () => {
  assert.deepEqual(grandEcran, { width: 1920, height: 1080 });
  const plan = [...planOf(screens), ...planOf(consoleScreens, { sessions: consoleSessions })];
  const large = new Set(plan.filter(({ grandEcran: shown }) => shown).map(({ ecran }) => ecran));
  assert.deepEqual([...large], ['administration utilisateurs', 'administration crédits', 'administration journal',
    ...consoleScreens.map(({ nom }) => nom)]);
  const [gaia, couleursForcees, autre] = [passes[0], passes[1], passes.find(({ apparence }) => apparence !== gaiaParDefaut)];
  assert.equal(gaia.apparence, gaiaParDefaut);
  assert.equal(couleursForcees.forcedColours, true);
  const widths = (render, pass) => viewportsOf(render, pass).map(({ width }) => width);
  const credits = plan.find(({ ecran, etat }) => ecran === 'administration crédits' && etat === 'repos');
  assert.deepEqual(widths(credits, gaia), [390, 1366, 1920]);
  assert.deepEqual(widths(credits, couleursForcees), [390, 1366]);
  assert.deepEqual(widths(credits, autre), [390, 1366]);
  // A state shown on a phone only is not shown on a large screen; one shown on a laptop only is.
  assert.deepEqual(widths(plan.find(({ variante }) => variante === 'tiroir Menu'), gaia), [390]);
  assert.deepEqual(widths(plan.find(({ ecran, variante }) => ecran === 'console espaces' && variante === 'barre repliée'), gaia), [1366, 1920]);
  assert.deepEqual(widths(plan.find(({ ecran, etat }) => ecran === 'chat privé' && etat === 'repos'), gaia), [390, 1366]);
  assert.match(coverageOf(consoleScreens).join('\n'), /^console service ia \(aussi à 1920 px, sous Gaia par défaut\) : /m);
  assert.doesNotMatch(coverageOf(screens).join('\n'), /^chat privé \(aussi/m);
  for (const bad of ['oui', 1]) {
    assert.throws(() => planOf([screen('premier', ['repos'], { grandEcran: bad })]), ScreenListError, String(bad));
  }
});

test('« console service ia » shows a connection disabled in an emergency, with its encadré, at every width of the screen', () => {
  const plan = planOf(consoleScreens, { sessions: consoleSessions });
  const disabled = plan.find(({ ecran, variante }) => ecran === 'console service ia' && variante === 'connexion désactivée en urgence');
  assert.equal(disabled?.etat, 'repos');
  assert.deepEqual(disabled.largeurs, [390, 1366]);
  assert.equal(disabled.grandEcran, true);
  const [answer] = Object.entries(disabled.reponses);
  assert.equal(answer[0], 'POST /api/ai-services/connections/disable');
});

test('a console screen is shown signed in as the fournisseur or to nobody, an espace screen never as the fournisseur', () => {
  assert.deepEqual(consoleSessions, ['fournisseur']);
  assert.throws(() => planOf([screen('premier', ['repos'], { session: 'administrateur' })], { sessions: consoleSessions }), ScreenListError);
  assert.throws(() => planOf([screen('premier', ['repos'], { session: 'fournisseur' })]), ScreenListError);
});

test('every loading and pending state holds a server response in the browser, keeps a native form on its page, or keeps its stream open', () => {
  const frozen = [...planOf(screens), ...planOf(consoleScreens, { sessions: consoleSessions })]
    .filter(({ etat }) => etat === 'chargement' || etat === 'attente');
  assert.ok(frozen.length > 0);
  for (const { ecran, etat, variante, reponses } of frozen) {
    assert.ok(Object.values(reponses ?? {}).some((answer) => answer === held || answer === kept || answer.events), `${ecran}, ${etat}, ${variante}`);
  }
});

test('a state is inspected with the pointer away from its controls, but for the two tooltips and « Revenir en bas » of the chat, the zone of the logo and the success toasts of the console, which the pointer keeps', () => {
  const plan = [...planOf(screens), ...planOf(consoleScreens, { sessions: consoleSessions })];
  assert.deepEqual(plan.filter(({ survol }) => survol).map(({ ecran, etat }) => `${ecran}, ${etat}`),
    ['chat privé, repos', 'chat privé, repos', 'chat privé, repos', 'console apparence, repos', 'console apparence, réussite', 'console catalogue, réussite', 'console catalogue, réussite', 'console crédits, réussite',
      'console service ia, réussite', 'console service ia, réussite', 'console service ia, réussite']);
  assert.equal(planOf([screen('premier', ['repos'])])[0].survol, false);
  assert.throws(() => planOf([screen('premier', ['repos'], { etats: [{ etat: 'repos', survol: 'oui', reached: reach }] })]), ScreenListError);
});

test('a screen answers 200 unless it says the status it is shown with: the pages « introuvable » answer 404', () => {
  const plan = [...planOf(screens), ...planOf(consoleScreens, { sessions: consoleSessions })];
  assert.deepEqual(plan.filter(({ statut }) => statut !== undefined).map(({ ecran, variante, statut }) => [ecran, variante, statut]), [
    ['page introuvable', undefined, 404],
    ['console page introuvable', undefined, 404],
    ['console page introuvable', 'espace inexistant', 404],
  ]);
  assert.equal(planOf([screen('premier', ['repos'], { statut: 404, etats: [{ etat: 'repos', statut: 410, reached: reach }] })])[0].statut, 410);
  for (const bad of ['404', 99, 600, 4.5, null]) {
    assert.throws(() => planOf([screen('premier', ['repos'], { statut: bad })]), ScreenListError, String(bad));
  }
});

test('planOf defaults serie to false, inherits screen-level serie, allows state-level override, and rejects non-boolean serie', () => {
  assert.equal(planOf([screen('premier', ['repos'])])[0].serie, false);
  const inherited = planOf([
    screen('premier', ['repos', 'vide'], {
      serie: true,
      etats: [
        { etat: 'repos', reached: reach },
        { etat: 'vide', serie: false, reached: reach },
      ],
    }),
  ]);
  assert.deepEqual(inherited.map(({ etat, serie }) => [etat, serie]), [
    ['repos', true],
    ['vide', false],
  ]);
  const stateOptIn = planOf([
    screen('second', ['repos', 'vide'], {
      etats: [
        { etat: 'repos', reached: reach },
        { etat: 'vide', serie: true, reached: reach },
      ],
    }),
  ]);
  assert.deepEqual(stateOptIn.map(({ etat, serie }) => [etat, serie]), [
    ['repos', false],
    ['vide', true],
  ]);
  for (const bad of ['oui', 1, null]) {
    assert.throws(() => planOf([screen('premier', ['repos'], { serie: bad })]), ScreenListError);
    assert.throws(
      () => planOf([screen('premier', ['repos'], { etats: [{ etat: 'repos', serie: bad, reached: reach }] })]),
      ScreenListError,
    );
  }
});

test('every console apparence render in consoleScreens is marked serie: true', () => {
  const plan = planOf(consoleScreens, { sessions: consoleSessions });
  const apparenceRenders = plan.filter(({ ecran }) => ecran === 'console apparence');
  assert.ok(apparenceRenders.length > 0);
  for (const render of apparenceRenders) {
    assert.equal(render.serie, true, `${render.ecran}, ${render.etat}, ${render.variante}`);
  }
});

test('the private chat shows each state the ticket lists, signed in as a member, and its credit notice as the administrateur', () => {
  const chat = planOf(screens).filter(({ ecran }) => ecran === 'chat privé');
  const shown = chat.map(({ etat, variante }) => `${etat}, ${variante}`);
  for (const state of ['vide, historique', 'repos, conversation', 'repos, recherche', 'repos, renommage', 'menu ouvert, choix du modèle',
    'vide, aucun modèle', 'erreur sous un champ, catalogue indisponible', 'repos, nouvelle conversation', 'attente, envoi',
    'attente, réponse en cours', 'erreur sous un champ, envoi refusé', 'repos, avis de crédits']) {
    assert.ok(shown.includes(state), state);
  }
  for (const { etat, variante, session } of chat) {
    assert.equal(session, variante?.includes('avis de crédits') ? 'administrateur' : 'membre', `${etat}, ${variante}`);
  }
});

// The menu of the account of the application (#345): « Se déconnecter » waits in the menu left open, then says
// that the espace did not confirm. The request is held or answered in the browser: the session of the robot stays.
test('the private chat shows signing out from the menu of the account, waiting then refused, on a laptop, without ever asking the espace', () => {
  const chat = planOf(screens).filter(({ ecran }) => ecran === 'chat privé');
  const state = (label) => chat.find(({ etat, variante }) => `${etat}, ${variante}` === label);
  for (const label of ['menu ouvert, compte', 'menu ouvert, compte depuis la bande']) assert.ok(state(label), label);
  const waiting = state('attente, déconnexion');
  assert.deepEqual(waiting?.largeurs, [1366]);
  assert.equal(waiting.reponses['POST /api/auth/sign-out'], held);
  const refused = state('erreur sous un champ, déconnexion non confirmée');
  assert.deepEqual(refused?.largeurs, [1366]);
  assert.equal(refused.reponses['POST /api/auth/sign-out'].status, 503);
});

// The menu of the account of the console (#346): « Se déconnecter » waits in the menu left open until the page
// leaves. Its form is native: its request is kept in the browser, and the session of the robot stays.
test('the console shows signing out waiting in the menu of the account, on a laptop, without ever ending the session', () => {
  const waiting = planOf(consoleScreens, { sessions: consoleSessions })
    .find(({ ecran, etat, variante }) => ecran === 'console espaces' && `${etat}, ${variante}` === 'attente, déconnexion');
  assert.deepEqual(waiting?.largeurs, [1366]);
  assert.equal(waiting.reponses['POST /api/logout'], kept);
});

test('the nine states that escaped the check (#245) are shown: tooltip, sign-in refusals, lapsed session, server error, pending Google button, and the edit, stop and copy of the chat', () => {
  const shown = planOf(screens).map(({ ecran, etat, variante }) => `${ecran} : ${etat}, ${variante}`);
  for (const state of [
    'chat privé : repos, infobulle',
    'connexion : erreur sous un champ, connexion Google refusée',
    'connexion : erreur sous un champ, mot de passe incorrect',
    // Since #249, a lapsed session leaves the administration for the connexion screen, which says why.
    'connexion : accès retiré, session expirée',
    'administration utilisateurs : erreur sous un champ, erreur serveur',
    'connexion : attente, connexion Google',
    'chat privé : repos, modification d’un message',
    'chat privé : repos, réponse arrêtée',
    'chat privé : réussite, copié',
  ]) {
    assert.ok(shown.includes(state), state);
  }
});

// Scrolled up in a conversation longer than its screen (#368): « Revenir en bas » stands above the message.
// The pointer holds it in a state of its own: hovering each control in turn brings those of the last answer
// into view, which takes the conversation to its end, where the button is no longer shown.
test('the private chat shows « Revenir en bas », at rest, with the focus of the keyboard and under the pointer, at both widths', () => {
  const chat = planOf(screens).filter(({ ecran }) => ecran === 'chat privé');
  for (const [label, survol] of [['repos, remonté dans la conversation', false], ['repos, remonté dans la conversation, focus', false], ['repos, remonté dans la conversation, survol', true]]) {
    const state = chat.find(({ etat, variante }) => `${etat}, ${variante}` === label);
    assert.deepEqual(state?.largeurs, [390, 1366], label);
    assert.equal(state.survol, survol, label);
  }
});

// « Arrêter » pressed while Gaia writes, and the espace does not confirm (#351): the answer goes on, and the
// refusal shows under the field. The request is answered in the browser: nothing is stopped in the espace.
test('the private chat shows a stop the espace did not confirm, the answer still being written, at both widths', () => {
  const refused = planOf(screens).find(({ ecran, etat, variante }) => ecran === 'chat privé' && `${etat}, ${variante}` === 'erreur sous un champ, arrêt non confirmé');
  assert.deepEqual(refused?.largeurs, [390, 1366]);
  assert.equal(refused.session, 'membre');
  assert.equal(refused.reponses[`POST /api/agent-controller/gaia-chat/sessions/${chat.conversationId}/abort`].status, 503);
  assert.deepEqual(refused.reponses[`GET /api/chat/threads/${chat.conversationId}/events`].events, [['snapshot', chat.runningConversation]]);
});

test('a lapsed session leads to the connexion screen, shown saying why: no other screen of the espace shows one (#249)', () => {
  const plan = planOf(screens);
  assert.ok(!plan.some(({ ecran, etat }) => ecran === 'chat privé' && etat === 'accès retiré'));
  // Elsewhere than on connexion (where a 401 is a wrong password), a screen answered 401 would show an error the
  // page no longer shows: the page has left for the connexion screen.
  assert.deepEqual(plan.filter(({ ecran, reponses }) => ecran !== 'connexion' && Object.values(reponses ?? {}).some((answer) => answer?.status === 401))
    .map(({ ecran, etat, variante }) => [ecran, etat, variante]), []);
  assert.match(screens.find(({ nom }) => nom === 'chat privé').exclus['accès retiré'], /écran de connexion/);
  assert.deepEqual(plan.filter(({ ecran, etat }) => ecran === 'connexion' && etat === 'accès retiré').map(({ variante, path }) => [variante, path]),
    [['session expirée', '/connexion?session=expiree']]);
});

test('the private chat shows the fenêtre « Votre avis sur Gaia » open, sending, in its two errors and sent, as a member (#239)', () => {
  const chat = planOf(screens).filter(({ ecran }) => ecran === 'chat privé');
  const shown = chat.map(({ etat, variante }) => `${etat}, ${variante}`);
  for (const state of ['dialogue ouvert, avis', 'attente, avis', 'erreur sous un champ, avis vide', 'erreur sous un champ, avis non parti',
    'réussite, avis envoyé']) {
    assert.ok(shown.includes(state), state);
  }
  // The espace of the robot is never changed: a sending is held or answered by the browser, never let through.
  for (const { etat, variante, reponses } of chat) {
    if (!['attente, avis', 'erreur sous un champ, avis non parti', 'réussite, avis envoyé'].includes(`${etat}, ${variante}`)) continue;
    assert.ok(Object.hasOwn(reponses, 'POST /api/feedback'), `${etat}, ${variante}`);
  }
});

test('the capacités of the console show « Recueillir les avis » on, off, pending and in error (#238)', () => {
  const shown = planOf(consoleScreens, { sessions: consoleSessions }).filter(({ ecran }) => ecran === 'console capacités')
    .map(({ etat, variante }) => (variante ? `${etat}, ${variante}` : etat));
  for (const state of ['repos', 'repos, recueil des avis éteint', 'repos, provisionnement non confirmé', 'attente, recueil des avis',
    'erreur sous un champ, état indisponible', 'erreur sous un champ, modification non confirmée', 'réussite, recueil des avis éteint']) {
    assert.ok(shown.includes(state), state);
  }
});

test('the page « Avis » of the console shows its list, no avis, and an espace that did not answer (#240)', () => {
  const shown = planOf(consoleScreens, { sessions: consoleSessions }).filter(({ ecran }) => ecran === 'console avis');
  const names = shown.map(({ etat, variante }) => (variante ? `${etat}, ${variante}` : etat));
  for (const state of ['repos', 'vide', 'erreur sous un champ, espace sans réponse', 'chargement, actualisation']) assert.ok(names.includes(state), state);
  // Only one espace is silent in that state: the avis of the others stay.
  const silent = shown.find(({ variante }) => variante === 'espace sans réponse');
  assert.deepEqual(Object.keys(silent.espaceFictif), ['GET /api/feedback/provider @carbone-architectes']);
});

test('the avis d’utilisateur the fictitious espaces answer are fictitious, in the shape an espace returns, newest first', () => {
  const source = readFileSync(new URL('../../apps/backend/src/feedback.ts', import.meta.url), 'utf8');
  const columns = /\.select\(\[([^\]]+)\]\)/.exec(source.slice(source.indexOf('list() {')))[1];
  const keys = [...columns.matchAll(/'(?:\w+ as )?(\w+)'/g)].map(([, key]) => key);
  assert.deepEqual(keys, ['id', 'createdAt', 'email', 'page', 'message']);
  const pages = /export const feedbackPages = \[([^\]]+)\]/.exec(source)[1].split(',').map((page) => page.trim().slice(1, -1));
  const confirmed = ['cabinet-alpes', 'carbone-architectes', 'rouge-conseil'];
  let total = 0;
  for (const { slug } of fournisseur.inventaire) {
    const { feedback } = fournisseur.avisDe(slug);
    if (!confirmed.includes(slug)) assert.deepEqual(feedback, [], slug);
    total += feedback.length;
    for (const entry of feedback) {
      assert.deepEqual(Object.keys(entry), keys, slug);
      assert.ok(pages.includes(entry.page), entry.page);
      assert.match(entry.email, /\.example$/, 'une adresse fictive');
      assert.ok(!Number.isNaN(Date.parse(entry.createdAt)));
    }
    assert.deepEqual(feedback.map(({ createdAt }) => createdAt), feedback.map(({ createdAt }) => createdAt).sort().reverse(), slug);
  }
  assert.ok(total >= 4);
  // Each page of the closed list, a message of several lines, and an espace that answers without feedback.
  const all = fournisseur.inventaire.flatMap(({ slug }) => fournisseur.avisDe(slug).feedback);
  assert.deepEqual([...new Set(all.map(({ page }) => page))].sort(), [...pages].sort());
  assert.ok(all.some(({ message }) => message.includes('\n')));
  assert.deepEqual(fournisseur.avisDe('rouge-conseil'), fournisseur.aucunAvis);
  assert.deepEqual(fournisseur.aucunAvis, { feedback: [] });
});

test('the Service IA of the console shows each state of its tables (#231), its disappeared model at rest', () => {
  const shown = planOf(consoleScreens, { sessions: consoleSessions }).filter(({ ecran }) => ecran === 'console service ia')
    .map(({ etat, variante }) => (variante ? `${etat}, ${variante}` : etat));
  for (const state of ['repos', 'attente, découverte', 'erreur sous un champ, découverte en panne', 'repos, connexion sans modèle',
    'repos, modèles découverts', 'repos, filtre des modèles découverts', 'vide, filtre sans résultat']) {
    assert.ok(shown.includes(state), state);
  }
});

test('a screen or a state signed in as someone the espace does not prepare is refused', () => {
  assert.deepEqual(sessions, ['administrateur', 'membre']);
  assert.throws(() => planOf([screen('premier', ['repos'], { session: 'invité' })]), ScreenListError);
  assert.throws(() => planOf([screen('premier', ['repos'], { session: true })]), ScreenListError);
  assert.throws(() => planOf([screen('premier', ['repos'], { etats: [{ etat: 'repos', session: 'invité', reached: reach }] })]), ScreenListError);
  assert.deepEqual(planOf([screen('premier', ['repos', 'vide'], {
    session: 'membre', etats: [{ etat: 'repos', reached: reach }, { etat: 'vide', session: 'administrateur', reached: reach }],
  })]).map(({ session }) => session), ['membre', 'administrateur']);
  assert.equal(planOf([screen('premier', ['repos'])])[0].session, undefined);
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

// The keys of the first object type or object literal after `anchor` in a source file (from the root of the
// repository), each with whether it is required: what a server returns, read where it is declared.
function declaredKeys(file, anchor) {
  const source = readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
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
  const thread = declaredKeys('apps/backend/src/chat.ts', 'const result: {');
  const snapshot = declaredKeys('apps/backend/src/chat.ts', 'read(userId: string, id: string, options?: { includeDiscarded?: boolean }): Promise<{');
  const message = declaredKeys('apps/backend/src/chat.ts', 'type ChatMessage = {');
  const variant = declaredKeys('apps/backend/src/chat.ts', 'type Variant = {');
  const answerModel = declaredKeys('apps/backend/src/inference.ts', 'export type ModelTrace = {');
  answerModel.delete('maxPrice');
  const model = declaredKeys('apps/backend/src/inference.ts', 'return { models: stored.map(assignment => ({');

  const now = Date.parse('2026-12-07T10:00:00Z');
  for (const item of [...chat.threads(now), ...chat.searchResults(now)]) hasShape(item, thread, 'conversation de l’historique');
  assert.ok(chat.searchResults(now).every((item) => `${item.title} ${item.snippet}`.includes(chat.searchQuery)));
  for (const [name, view] of Object.entries({ terminée: chat.conversation, 'en cours': chat.runningConversation, arrêtée: chat.stoppedConversation })) {
    hasShape(view, snapshot, `conversation ${name}`);
    for (const item of view.messages) {
      hasShape(item, message, `message de la conversation ${name}`);
      if (item.model) hasShape(item.model, answerModel, `modèle d’une réponse de la conversation ${name}`);
    }
    for (const item of view.variants) hasShape(item, variant, `variante de la conversation ${name}`);
  }
  assert.equal(chat.runningConversation.status, 'running');
  assert.equal(chat.stoppedConversation.status, 'stopped');
  assert.ok(chat.conversation.variants.length > 1);
  assert.deepEqual(Object.keys(chat.catalogue), ['models']);
  assert.ok(chat.catalogue.models.length > 1);
  for (const item of chat.catalogue.models) hasShape(item, model, 'modèle du catalogue');
  assert.equal(chat.catalogue.models.filter((item) => item.default).length, 1);
  // GET /api/credits/me (credits.ts, ownView).
  assert.deepEqual(Object.keys(chat.exhaustedCredits).sort(), ['alerts', 'exhausted', 'percentUsed']);
  assert.equal(chat.exhaustedCredits.exhausted, true);
});

test('the private chat fixture answer exercises representative GFM Markdown for the rendered design check (#296)', () => {
  const answer = chat.conversation.messages.find((item) => item.role === 'assistant')?.text ?? '';
  assert.match(answer, /^Voici les cinq points essentiels/);
  assert.match(answer, /^##\s+/m);
  assert.match(answer, /\*\*[^*]+\*\*/);
  assert.match(answer, /(^|[^*])\*[^*\n]+\*([^*]|$)/);
  assert.match(answer, /^- /m);
  assert.match(answer, /^\|.+\|\n\|[\s:-]+\|/m);
  assert.match(answer, /\[[^\]]+\]\(https:\/\/[^)]+\)/);
  assert.match(answer, /`[^`\n]+`/);
  assert.match(answer, /```text\n[\s\S]+?\n```/);
});

// What the console fournisseur reads from an espace d'entreprise, as it declares it.
const provider = (file) => `apps/provider/src/${file}`;

test('the fictitious espaces behind the console fournisseur answer in the shapes the console reads', () => {
  const credits = declaredKeys(provider('tenant-client.ts'), 'export type ProviderCredits = {');
  const cycle = declaredKeys(provider('tenant-client.ts'), 'cycle: {');
  const next = declaredKeys(provider('tenant-client.ts'), 'next?: {');
  hasShape(fournisseur.credits, credits, 'crédits');
  hasShape(fournisseur.credits.cycle, cycle, 'cycle de crédits');
  hasShape(fournisseur.credits.next, next, 'prochain cycle');
  hasShape(fournisseur.sansCycle, credits, 'crédits sans cycle');
  assert.deepEqual([fournisseur.sansCycle.cycle], [null]);

  for (const espace of fournisseur.inventaire) assert.deepEqual(brandingInput.parse(fournisseur.branding(espace)), fournisseur.branding(espace));
  const google = declaredKeys(provider('google-login-setting.ts'), 'export type GoogleLoginSetting = {');
  hasShape(fournisseur.connexionGoogle, google, 'connexion Google');
  hasShape(fournisseur.connexionGoogleDesactivee, google, 'connexion Google désactivée');
  assert.deepEqual([fournisseur.connexionGoogle.google, fournisseur.connexionGoogleDesactivee.google], [true, false]);
  const feedback = declaredKeys(provider('tenant-client.ts'), 'export type FeedbackSetting = {');
  hasShape(fournisseur.recueilAvis, feedback, 'recueil des avis');
  hasShape(fournisseur.recueilAvisEteint, feedback, 'recueil des avis éteint');
  assert.deepEqual([fournisseur.recueilAvis.enabled, fournisseur.recueilAvisEteint.enabled], [true, false]);
});

test('the common registry of AI services the console shows answers in the shapes the registry declares, and holds no key', () => {
  const service = declaredKeys(provider('inference-control-plane.ts'), 'export type AiService = {');
  const connection = declaredKeys(provider('inference-control-plane.ts'), 'export type AiConnection = {');
  assert.ok(fournisseur.registreServices.length > 1);
  for (const item of fournisseur.registreServices) {
    const { connections, ...declared } = item;
    hasShape(declared, service, 'service IA du registre');
    for (const own of connections) {
      hasShape(own, connection, 'connexion d’inférence du registre');
      assert.equal(own.serviceId, item.id, own.label);
    }
    // A service holds several named connections, each with a key of its own; no key is ever read back.
    assert.equal(new Set(connections.map(({ label }) => label)).size, connections.length, item.label);
    assert.match(item.endpoint, /^https:\/\/[^/]+\/v1$/);
  }
  assert.ok(fournisseur.registreServices.some(({ connections }) => connections.length > 1), 'un service accepte plusieurs connexions');
  assert.ok(!/key|secret|cle-/i.test(JSON.stringify(fournisseur.registreServices).replace(/clé/g, '')), 'aucune clé dans ce que la console lit');
});

test('the models of the common registry answer in the shapes the registry declares, with published prices only', () => {
  const discovery = declaredKeys(provider('inference-control-plane.ts'), 'export type AiModelDiscovery = {');
  const discovered = declaredKeys(provider('inference-control-plane.ts'), 'export type DiscoveredModel = {');
  const registered = declaredKeys(provider('inference-control-plane.ts'), 'export type AiRegisteredModel = {');
  const price = declaredKeys(provider('inference-control-plane.ts'), 'export type PublishedPrice = {');
  const connections = fournisseur.registre.flatMap(({ connections: own }) => own);
  assert.ok(connections.length > 1);
  for (const connection of connections) {
    hasShape(connection.discovery, discovery, 'découverte d’une connexion');
    assert.equal(connection.discovery.connectionId, connection.id, connection.label);
    for (const model of connection.discovery.models) {
      hasShape(model, discovered, 'modèle découvert');
      for (const own of model.prices) hasShape(own, price, 'prix publié');
    }
    for (const model of connection.models) {
      hasShape(model, registered, 'modèle préenregistré');
      assert.equal(model.connectionId, connection.id, model.modelId);
      for (const own of model.prices) hasShape(own, price, 'prix publié');
      // The common registry carries what a service published, and no Gaia credit scale.
      assert.ok(!/credit|crédit|tarif|gaia/i.test(JSON.stringify(model)), `aucun barème en crédits Gaia pour ${model.modelId}`);
      // A model whose price is missing says so; a published price is told with its currency and its unit.
      if (!model.prices.length) assert.equal(model.priceLabel, 'non communiqué', model.modelId);
      for (const { amount, currency, unit } of model.prices) assert.ok(model.priceLabel.includes(`${amount} ${currency}`) && model.priceLabel.includes(unit === 'per_million_tokens' ? 'million de tokens' : unit), model.modelId);
    }
    // A model is pre-registered only among those its connection discovered.
    const found = new Set(connection.discovery.models.map(({ id }) => id));
    for (const model of connection.models) assert.ok(found.has(model.modelId) || !model.available, model.modelId);
  }
  // The same model id through two connections would be two models; two models through one connection stay distinct.
  const alpha = connections.flatMap(({ models }) => models).filter(({ modelId }) => modelId === 'alpha-v2');
  assert.equal(alpha.length, 1);
  assert.ok(connections.some(({ models }) => models.length > 1), 'deux modèles via la même connexion');
  // A discovery in outage keeps what was discovered, and a disappeared model is flagged, never deleted.
  const outage = connections.find(({ discovery: own }) => own.failure);
  assert.ok(outage, 'une connexion dont la découverte est en panne');
  assert.ok(outage.discovery.models.length > 0, 'ce qui était découvert reste affiché');
  const missing = outage.models.find(({ available }) => !available);
  assert.ok(missing, 'un modèle disparu est signalé');
  assert.ok(Date.parse(missing.missingSince) > 0);
  assert.ok(!/key|secret|cle-/i.test(JSON.stringify(fournisseur.registre).replace(/clé/g, '')), 'aucune clé dans ce que la console lit');
});


test('the espaces concerned by each connection and each pre-registered model answer in the shape the console reads, derived from the assignments', () => {
  const space = declaredKeys(provider('inference-control-plane.ts'), 'export type RegistrySpace = {');
  const slugs = new Set(fournisseur.inventaire.map(({ slug }) => slug));
  const names = new Map(fournisseur.inventaire.map(({ slug, nom }) => [slug, nom]));
  // Each fictitious espace answers its own assignments; a connection and a model can concern several
  // espaces, and a model no assignment uses concerns none.
  const every = fournisseur.inventaire.flatMap(({ slug }) => fournisseur.affectationsDe(slug));
  assert.ok(every.length > 1);
  for (const connection of fournisseur.registre.flatMap(({ connections: own }) => own)) {
    const concerned = fournisseur.espacesConnexion(connection.id);
    for (const item of concerned) {
      hasShape(item, space, 'espace concerné par une connexion');
      assert.ok(slugs.has(item.slug) && names.get(item.slug) === item.name, item.slug);
    }
    assert.deepEqual(concerned.map(({ slug }) => slug),
      fournisseur.inventaire.filter(({ slug }) => fournisseur.affectationsDe(slug).some((route) => route.connectionId === connection.id)).map(({ slug }) => slug));
    for (const model of connection.models) {
      const own = fournisseur.espacesModele(connection.id, model.modelId);
      for (const item of own) hasShape(item, space, 'espace concerné par un modèle');
      assert.deepEqual(own.map(({ slug }) => slug),
        fournisseur.inventaire.filter(({ slug }) => fournisseur.affectationsDe(slug).some((route) => route.connectionId === connection.id && route.model === model.modelId)).map(({ slug }) => slug));
    }
  }
  // A connection concerns several espaces; a model can concern none.
  const connections = fournisseur.registre.flatMap(({ connections: own }) => own);
  assert.ok(connections.some(({ id }) => fournisseur.espacesConnexion(id).length > 1), 'une connexion concerne plusieurs espaces');
  assert.ok(connections.some(({ models }) => models.some(({ connectionId, modelId }) => fournisseur.espacesModele(connectionId, modelId).length === 0)), 'un modèle peut ne concerner aucun espace');
  // The disappeared model is still assigned: its espaces are shown, and its deletion would be refused.
  const missing = connections.flatMap(({ models }) => models).find(({ available }) => !available);
  assert.ok(fournisseur.espacesModele(missing.connectionId, missing.modelId).length > 0, 'le modèle disparu reste affecté');
});

test('the console fournisseur lists one espace for each kind of follow-up: to do, problem, in progress, done and information', () => {
  // The follow-up the console shows for each status, with its tone (src/inventory.ts).
  const source = readFileSync(new URL(`../../${provider('inventory.ts')}`, import.meta.url), 'utf8');
  const tones = new Map([...source.matchAll(/label: '([^']+)', detail: '[^']*', tone: '(\w+)'/g)].map(([, label, tone]) => [label, tone]));
  const { inventaire } = fournisseur;
  for (const { suivi } of inventaire) assert.ok(tones.has(suivi), suivi);
  assert.deepEqual(new Set(inventaire.map(({ suivi }) => tones.get(suivi))), new Set(['todo', 'problem', 'progress', 'done', 'info']));
  assert.equal(new Set(inventaire.map(({ slug }) => slug)).size, inventaire.length);
  // Identifiers the console accepts (src/workspaces.ts, slugPattern).
  for (const { slug } of inventaire) assert.match(slug, /^[a-z][a-z0-9]{0,29}(-[a-z0-9]+)*$/);
  assert.equal(fournisseur.espaceOuvert.suivi, 'Invitation prête');
});

test('the passes are each apparence once, and Gaia par défaut a second time with forced colours', () => {
  assert.deepEqual(passes.map(({ apparence, forcedColours }) => `${apparence.nom}${forcedColours ? ', couleurs forcées' : ''}`),
    ['Gaia par défaut', 'Gaia par défaut, couleurs forcées', 'Jaune', 'Presque noir', 'Rouge', 'Gris']);
});

test('shards share the passes out, each pass to one shard, and the first holds Gaia par défaut', () => {
  for (const count of [1, 2, 3, 6]) {
    const shared = Array.from({ length: count }, (_, index) => shardOf(`${index + 1}/${count}`));
    assert.deepEqual(shared.flatMap(({ passes: own }) => own).sort((a, b) => passes.indexOf(a) - passes.indexOf(b)), passes, `${count}`);
    assert.ok(shared.every(({ passes: own }) => own.length > 0), `${count}`);
    assert.deepEqual(shared.map(({ first }) => first), shared.map((_, index) => index === 0));
    assert.ok(shared[0].passes.some(({ apparence, forcedColours }) => apparence === gaiaParDefaut && !forcedColours));
  }
  assert.deepEqual(shardOf(undefined), { passes, first: true, label: '' });
  assert.equal(shardOf('2/3').label, ' (partie 2/3)');
});

test('a shard that is not a part of the passes is refused', () => {
  for (const text of ['0/3', '4/3', '1/0', '1/7', 'deux', '1/', '/3', '1.5/3']) assert.throws(() => shardOf(text), ScreenListError, text);
});

// An application folder holding the pages given, as Next.js reads them, removed once the test ends.
function appWith(t, pages) {
  const root = mkdtempSync(join(tmpdir(), 'gaia-pages-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const page of pages) {
    mkdirSync(dirname(join(root, page)), { recursive: true });
    writeFileSync(join(root, page), 'export default function Page() { return null; }\n');
  }
  return root;
}

test('a page no screen opens is reported by its address; a page opened by a screen or one of its states, or left out with a reason, is not', (t) => {
  const app = appWith(t, ['(tenant)/page.tsx', '(tenant)/administration/page.tsx', 'workspaces/[slug]/branding/page.tsx',
    'invitation/page.tsx', 'aide/page.tsx', 'factures/page.tsx', 'workspaces/[slug]/factures/page.tsx', 'layout.tsx', 'é/page.tsx']);
  const list = [
    screen('chat', ['repos'], { path: '/?new=1' }),
    screen('administration', ['repos'], { path: '/administration?onglet=credits' }),
    screen('apparence', ['repos'], { path: '/workspaces/acme/branding#apercu' }),
    screen('invitation', ['repos'], { path: () => '/invitation', etats: [{ etat: 'repos', path: '/invitation#token=annulee', reached: reach }] }),
    screen('accent', ['repos'], { path: '/é' }),
  ];
  assert.deepEqual(unopenedPages(app, list, { '/aide': 'Redirige vers la connexion.' }), ['/factures', '/workspaces/[slug]/factures']);
});

test('a page is told by the address Next.js serves it at: slots, private folders and interceptions are read as Next.js reads them', (t) => {
  const app = appWith(t, ['page.tsx', '@modal/page.tsx', '_composants/page.tsx', 'photos/page.tsx', '@modal/(.)photos/page.tsx',
    '[slug]/page.tsx', 'docs/[...chemin]/page.tsx', 'guide/[[...chemin]]/page.tsx']);
  const list = [screen('accueil', ['repos'], { path: '/' }), screen('photos', ['repos'], { path: '/photos' }),
    screen('guide', ['repos'], { path: '/guide' })];
  // /photos opens the page of photos, not the page of any [slug]; /docs alone is not a page of docs/[...chemin].
  assert.deepEqual(unopenedPages(app, list), ['/[slug]', '/docs/[...chemin]']);
});

test('a page left out without a reason, or one that no longer exists, stops the check', (t) => {
  const app = appWith(t, ['aide/page.tsx']);
  assert.throws(() => unopenedPages(app, [], { '/aide': ' ' }), ScreenListError);
  assert.throws(() => unopenedPages(app, [], { '/aide': 'Redirige.', '/ancienne': 'Retirée.' }), /ancienne/);
});

test('every page of the application and of the console fournisseur is opened by the check, or left out with a reason', () => {
  const apps = [
    { app: 'apps/web/app', list: screens, leftOut: 'web', of: 'l’application', file: 'scripts/check-design/screens.mjs' },
    { app: 'apps/provider/app', list: consoleScreens, leftOut: 'console', of: 'la console fournisseur', file: 'scripts/check-design/console-screens.mjs' },
  ];
  const help = apps.flatMap(({ app, list, leftOut, of, file }) => unopenedPages(fileURLToPath(new URL(`../../${app}`, import.meta.url)), list, pagesLeftOut[leftOut])
    .map((route) => [
      `La page « ${route} » de ${of} n’est ouverte par aucun écran de la vérification du design à l’écran (pnpm check:design:screen) :`,
      `elle ne serait jamais comparée à DESIGN.md. Deux façons de régler cela :`,
      `  1. Ajouter un écran pour elle dans ${file} : copier une entrée de la liste et changer « nom », « path » (son adresse),`,
      `     « etats » (comment l’amener dans chaque état) et « exclus » (les états qu’elle ne prend pas, chacun avec une raison).`,
      `  2. Si elle ne montre rien à vérifier (une simple redirection, par exemple) : l’ajouter à pagesLeftOut.${leftOut},`,
      `     dans scripts/check-design/screens.mjs, avec la raison : { '${route}': 'Redirige vers …' }.`,
      `Voir le README, « Vérification du design à l’écran ». Pour vérifier : node --test infra/test/check-design-screens.test.mjs`,
    ].join('\n')));
  assert.deepEqual(help, [], `\n${help.join('\n\n')}\n`);
});

// The README names the screenshots so; the page of verification of DESIGN.md finds them by these names.
test('a screenshot is named screen, state and variant, apparence, forced colours and width, without accents', () => {
  assert.equal(captureName({ ecran: 'connexion', etat: 'repos' }, { apparence: 'Gaia par défaut', couleursForcees: false }, 390),
    'connexion_repos_gaia-par-defaut_390px.png');
  assert.equal(captureName({ ecran: 'administration crédits', etat: 'attente', variante: 'cycle courant' }, { apparence: 'Jaune', couleursForcees: false }, 1366),
    'administration-credits_attente-cycle-courant_jaune_1366px.png');
  assert.equal(captureName({ ecran: 'invitation', etat: 'repos' }, { apparence: 'Gaia par défaut', couleursForcees: true }, 1366),
    'invitation_repos_gaia-par-defaut_couleurs-forcees_1366px.png');
});

test('concurrency defaults to a bounded parallelism and accepts positive integers while rejecting invalid values', async () => {
  assert.equal(defaultConcurrency(), Math.min(4, Math.max(1, availableParallelism())));
  assert.equal(concurrencyOf(undefined), defaultConcurrency());
  for (const [text, expected] of [['1', 1], ['2', 2], ['4', 4]]) {
    assert.equal(concurrencyOf(text), expected);
  }
  for (const bad of ['', '0', '-1', '1.5', 'abc', ' 2', '2px']) {
    assert.throws(() => concurrencyOf(bad), RunnerOptionError, String(bad));
  }
  await assert.rejects(() => runTasks([], async () => [], { concurrency: 0 }), RunnerOptionError);
});

test('the CLI of check-design-screen rejects invalid --concurrency with exit code 2 before starting Docker or Chromium, and accepts valid values', () => {
  const command = fileURLToPath(new URL('../../scripts/check-design-screen.mjs', import.meta.url));
  const runCli = (...args) => spawnSync(process.execPath, [command, ...args], { encoding: 'utf8' });

  for (const bad of ['--concurrency=', '--concurrency=0', '--concurrency=-1', '--concurrency=1.5', '--concurrency=abc']) {
    const result = runCli(bad);
    assert.equal(result.status, 2, `${bad} (stderr: ${result.stderr})`);
    assert.match(result.stderr, /concurrence/i, bad);
  }
  const bare = runCli('--concurrency');
  assert.equal(bare.status, 2, bare.stderr);
  assert.match(bare.stderr, /option inconnue/);

  for (const good of ['--concurrency=1', '--concurrency=2', '--concurrency=4']) {
    // Pass an out-of-range shard so preflight stops cleanly at shardOf after accepting --concurrency,
    // without touching captures or starting Docker/Chromium.
    const result = runCli(good, '--shard=99/99');
    assert.equal(result.status, 2, `${good} (stderr: ${result.stderr})`);
    assert.match(result.stderr, /partie « 99\/99 »/, good);
  }
});

test('selectScreens without filters returns all screens, passes, and needsTenant/needsConsole true', () => {
  const selection = selectScreens({ screens, consoleScreens, shard: shardOf(undefined) });
  assert.deepEqual(selection.appScreens, screens);
  assert.deepEqual(selection.consoleScreens, consoleScreens);
  assert.deepEqual(selection.appPasses, passes);
  assert.deepEqual(selection.consolePasses, passes.filter((pass) => pass.apparence === gaiaParDefaut));
  assert.equal(selection.needsTenant, true);
  assert.equal(selection.needsConsole, true);
  assert.equal(selection.filtered, false);
  assert.equal(selection.filterSummary, '');
});

test('selectScreens with consoleOnly selects only console screens and fails on shards without Gaia par défaut', () => {
  const full = selectScreens({ screens, consoleScreens, consoleOnly: true, shard: shardOf(undefined) });
  assert.deepEqual(full.appScreens, []);
  assert.deepEqual(full.consoleScreens, consoleScreens);
  assert.deepEqual(full.appPasses, []);
  assert.deepEqual(full.consolePasses, passes.filter((pass) => pass.apparence === gaiaParDefaut));
  assert.equal(full.needsTenant, false);
  assert.equal(full.needsConsole, true);
  assert.equal(full.filtered, true);
  assert.equal(full.filterSummary, '--console');

  const part1 = selectScreens({ screens, consoleScreens, consoleOnly: true, shard: shardOf('1/3') });
  assert.equal(part1.needsTenant, false);
  assert.equal(part1.needsConsole, true);
  assert.equal(part1.consolePasses.length, 1);
  assert.equal(part1.consolePasses[0].apparence, gaiaParDefaut);

  assert.throws(() => selectScreens({ screens, consoleScreens, consoleOnly: true, shard: shardOf('3/3') }), ScreenListError);
  assert.throws(() => selectScreens({ screens, consoleScreens, consoleOnly: true, shard: shardOf('3/6') }), ScreenListError);
});

test('selectScreens with ecran filters app and console screens in canonical order, deduplicates, and derives startup flags', () => {
  const appOnly = selectScreens({ screens, consoleScreens, ecran: ['connexion'], shard: shardOf(undefined) });
  assert.deepEqual(appOnly.appScreens.map(({ nom }) => nom), ['connexion']);
  assert.deepEqual(appOnly.consoleScreens, []);
  assert.deepEqual(appOnly.appPasses, passes);
  assert.deepEqual(appOnly.consolePasses, []);
  assert.equal(appOnly.needsTenant, true);
  assert.equal(appOnly.needsConsole, false);
  assert.equal(appOnly.filtered, true);
  assert.equal(appOnly.filterSummary, '--ecran=connexion');

  const consoleOnlyScreen = selectScreens({ screens, consoleScreens, ecran: ['console connexion'], shard: shardOf('1/6') });
  assert.deepEqual(consoleOnlyScreen.appScreens, []);
  assert.deepEqual(consoleOnlyScreen.consoleScreens.map(({ nom }) => nom), ['console connexion']);
  assert.deepEqual(consoleOnlyScreen.appPasses, []);
  assert.equal(consoleOnlyScreen.consolePasses.length, 1);
  assert.equal(consoleOnlyScreen.needsTenant, false);
  assert.equal(consoleOnlyScreen.needsConsole, true);
  assert.equal(consoleOnlyScreen.filtered, true);
  assert.equal(consoleOnlyScreen.filterSummary, '--ecran=console connexion');

  const mixed = selectScreens({
    screens,
    consoleScreens,
    ecran: ['console espaces', 'chat privé', 'console connexion', 'chat privé', 'connexion'],
    shard: shardOf('1/3'),
  });
  assert.deepEqual(mixed.appScreens.map(({ nom }) => nom), ['connexion', 'chat privé']);
  assert.deepEqual(mixed.consoleScreens.map(({ nom }) => nom), ['console connexion', 'console espaces']);
  assert.equal(mixed.needsTenant, true);
  assert.equal(mixed.needsConsole, true);
  assert.equal(mixed.filtered, true);
  assert.equal(mixed.filterSummary, '--ecran=console espaces --ecran=chat privé --ecran=console connexion --ecran=connexion');

  const consoleCombined = selectScreens({
    screens,
    consoleScreens,
    ecran: ['console espaces'],
    consoleOnly: true,
    shard: shardOf(undefined),
  });
  assert.deepEqual(consoleCombined.appScreens, []);
  assert.deepEqual(consoleCombined.consoleScreens.map(({ nom }) => nom), ['console espaces']);
  assert.equal(consoleCombined.needsTenant, false);
  assert.equal(consoleCombined.needsConsole, true);
  assert.equal(consoleCombined.filtered, true);
  assert.equal(consoleCombined.filterSummary, '--console --ecran=console espaces');
});

test('selectScreens rejects empty, unknown, incompatible (--console + app screen), and zero-render combinations', () => {
  for (const ecran of [[''], ['   '], ['écran inconnu'], ['connexion', 'inconnu']]) {
    assert.throws(() => selectScreens({ screens, consoleScreens, ecran, shard: shardOf(undefined) }), ScreenListError, String(ecran));
  }
  assert.throws(
    () => selectScreens({ screens, consoleScreens, ecran: ['connexion'], consoleOnly: true, shard: shardOf(undefined) }),
    ScreenListError,
  );
  assert.throws(
    () => selectScreens({ screens, consoleScreens, ecran: ['console connexion'], shard: shardOf('3/6') }),
    ScreenListError,
  );
});

test('withDisposableRun cleans up in LIFO order, removes temp dir, and sets exit codes on error and signals', async (t) => {
  const originalExitCode = process.exitCode;
  t.after(() => { process.exitCode = originalExitCode; });

  // Normal completion: LIFO cleanup and temp dir removal.
  const order = [];
  let workDir;
  const result = await withDisposableRun(async (run) => {
    workDir = run.work;
    assert.ok(existsSync(workDir));
    run.stage('étape 1');
    run.onCleanup('premier', () => order.push('premier'));
    run.onCleanup('deuxième', () => order.push('deuxième'));
    return 'ok';
  });
  assert.equal(result, 'ok');
  assert.deepEqual(order, ['deuxième', 'premier']);
  assert.equal(existsSync(workDir), false);

  // Error inside use: sets exitCode 1, runs LIFO cleanup, removes temp dir.
  const errorOrder = [];
  let errorWorkDir;
  process.exitCode = undefined;
  const failed = await withDisposableRun(async (run) => {
    errorWorkDir = run.work;
    run.stage('navigation');
    run.onCleanup('navigateur', () => errorOrder.push('navigateur'));
    run.onCleanup('console', () => errorOrder.push('console'));
    throw Error('boom');
  });
  assert.equal(failed, undefined);
  assert.equal(process.exitCode, 1);
  assert.deepEqual(errorOrder, ['console', 'navigateur']);
  assert.equal(existsSync(errorWorkDir), false);

  // Signals: SIGINT -> 130, SIGTERM -> 143, aborts signal and cleans up.
  for (const [sig, expectedCode] of [['SIGINT', 130], ['SIGTERM', 143]]) {
    const emitter = new EventEmitter();
    const sigOrder = [];
    let sigWorkDir;
    process.exitCode = undefined;
    const aborted = await withDisposableRun(async (run) => {
      sigWorkDir = run.work;
      run.onCleanup('navigateur', () => sigOrder.push('navigateur'));
      run.onCleanup('console', () => sigOrder.push('console'));
      emitter.emit(sig, sig);
      assert.equal(run.signal.aborted, true);
      run.signal.throwIfAborted();
    }, { signals: emitter });
    assert.equal(aborted, undefined);
    assert.equal(process.exitCode, expectedCode, sig);
    assert.deepEqual(sigOrder, ['console', 'navigateur']);
    assert.equal(existsSync(sigWorkDir), false);
    assert.equal(emitter.listenerCount(sig), 0);
  }

  // Cleanup failure preserves temp dir for diagnostics and sets exitCode 1.
  let keptDir;
  process.exitCode = undefined;
  await withDisposableRun(async (run) => {
    keptDir = run.work;
    t.after(() => rmSync(keptDir, { recursive: true, force: true }));
    run.onCleanup('fautif', () => { throw Error('cleanup boom'); });
  });
  assert.equal(process.exitCode, 1);
  assert.equal(existsSync(keptDir), true);

  // Custom prefix and initialStage are respected when provided.
  let customWorkDir;
  process.exitCode = undefined;
  await withDisposableRun(async (run) => {
    customWorkDir = run.work;
    assert.match(customWorkDir, /gaia-preview-/);
    throw Error('early');
  }, { prefix: 'gaia-preview-', initialStage: 'construction' });
  assert.equal(process.exitCode, 1);
  assert.equal(existsSync(customWorkDir), false);
});

test('check-design-screen CLI rejects invalid --ecran, --console, and zero-render shard options before Docker or Chromium', () => {
  const command = fileURLToPath(new URL('../../scripts/check-design-screen.mjs', import.meta.url));
  const cases = [
    [['--ecran'], /option inconnue --ecran/],
    [['--ecran='], /--ecran/],
    [['--ecran=inconnu'], /inconnu/],
    [['--console', '--ecran=connexion'], /--console/],
    [['--console', '--shard=3/3'], /aucun rendu/],
    [['--ecran=console connexion', '--shard=3/6'], /aucun rendu/],
  ];
  for (const [args, pattern] of cases) {
    const result = spawnSync(process.execPath, [command, ...args], {
      encoding: 'utf8',
      env: { ...process.env, PATH: '' },
    });
    assert.equal(result.status, 2, `${args.join(' ')}\nstderr: ${result.stderr}`);
    assert.match(result.stderr, pattern, args.join(' '));
  }
});

test('capturesConfig resolves default or custom captures directory, supports --no-captures, and rejects empty or contradictory options', () => {
  const defaultDir = join(tmpdir(), 'gaia-default-captures');
  assert.deepEqual(capturesConfig({ defaultDir }), { enabled: true, dir: resolve(defaultDir) });
  assert.deepEqual(capturesConfig({ captures: './custom-captures/shard-1', defaultDir }), {
    enabled: true,
    dir: resolve('./custom-captures/shard-1'),
  });
  assert.deepEqual(capturesConfig({ noCaptures: true, defaultDir }), { enabled: false, dir: null });

  assert.throws(() => capturesConfig({ captures: '', defaultDir }), RunnerOptionError);
  assert.throws(() => capturesConfig({ captures: '   ', defaultDir }), RunnerOptionError);
  assert.throws(() => capturesConfig({ captures: './custom', noCaptures: true, defaultDir }), RunnerOptionError);
  assert.throws(() => capturesConfig({ captures: '', noCaptures: true, defaultDir }), RunnerOptionError);
});

test('prepareCapturesDir cleans only the active directory when enabled and preserves existing files when disabled', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'gaia-captures-prep-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const defaultDir = join(root, 'default');
  const customDir = join(root, 'custom');
  mkdirSync(defaultDir, { recursive: true });
  mkdirSync(customDir, { recursive: true });
  writeFileSync(join(defaultDir, 'old-default.png'), 'keep-default');
  writeFileSync(join(customDir, 'old-custom.png'), 'stale-custom');

  prepareCapturesDir(capturesConfig({ captures: customDir, defaultDir }));
  assert.equal(existsSync(join(defaultDir, 'old-default.png')), true);
  assert.equal(existsSync(join(customDir, 'old-custom.png')), false);
  assert.equal(existsSync(customDir), true);

  prepareCapturesDir(capturesConfig({ noCaptures: true, defaultDir }));
  assert.equal(existsSync(join(defaultDir, 'old-default.png')), true);
});

test('buildRunPlan validates options and screens and runPlan orchestrates adapters in-process', async () => {
  const appScreen = screen('accueil', ['repos']);
  const consoleScreen = screen('console-accueil', ['repos'], { session: 'fournisseur' });
  const plan = buildRunPlan({
    screens: [appScreen],
    consoleScreens: [consoleScreen],
    consoleSessions: ['fournisseur'],
    ecran: ['console-accueil'],
    consoleOnly: true,
    shard: '1/1',
    concurrency: '2',
    noCaptures: true,
    defaultCapturesDir: '/tmp/ignored',
  });
  assert.equal(plan.selection.needsTenant, false);
  assert.equal(plan.selection.needsConsole, true);
  assert.equal(plan.appPlan.length, 0);
  assert.equal(plan.consolePlan.length, 1);

  const calls = [];
  const fakeRun = {
    signal: new AbortController().signal,
    stage: (stage) => calls.push(`stage:${stage}`),
    onCleanup: () => {},
  };
  const result = await runPlan(plan, {
    withTenant: async () => { throw new Error('tenant must not start'); },
    withRun: async (fn) => { calls.push('withRun'); return fn(fakeRun); },
    launchBrowser: async () => ({ close: async () => {} }),
    prepareEspace: async () => { throw new Error('espace must not prepare'); },
    startConsoles: async () => ({ remplie: { origin: 'https://console.invalid' }, vide: { origin: 'https://vide.invalid' } }),
    setApparence: async () => {},
    inspectScreen: async (_browser, _site, _check, render, pass, viewport) => {
      calls.push(`inspect:${render.ecran}:${pass.forcedColours}:${viewport.width}`);
      return [{ rule: 'test', ecran: render.ecran }];
    },
    check: { finish: () => ({ findings: [{ rule: 'coverage' }], planned: ['x'] }) },
    prepareDir: () => calls.push('prepareDir'),
  });
  assert.equal(result.findings.length, 4); // 2 passes (normal + forced colours) × 2 viewports (390, 1366)
  assert.deepEqual(result.coverage, []); // filtered run skips global DESIGN.md coverage
  assert.ok(calls.includes('withRun'));
  assert.ok(calls.includes('prepareDir'));
});

test('check-design-screen CLI validates --captures and --no-captures before Docker, Chromium, or touching directories', (t) => {
  const command = fileURLToPath(new URL('../../scripts/check-design-screen.mjs', import.meta.url));
  const root = mkdtempSync(join(tmpdir(), 'gaia-cli-captures-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const customDir = join(root, 'custom');

  const cases = [
    [['--captures'], /option inconnue --captures/],
    [['--captures='], /--captures sans dossier/],
    [['--captures=   '], /--captures sans dossier/],
    [[`--captures=${customDir}`, '--no-captures'], /--no-captures ne peut pas être combiné avec --captures/],
    [['--captures=', '--no-captures'], /--no-captures ne peut pas être combiné avec --captures/],
    [[`--captures=${customDir}`, '--shard=99/99'], /partie « 99\/99 »/],
    [['--no-captures', '--shard=99/99'], /partie « 99\/99 »/],
  ];
  for (const [args, pattern] of cases) {
    const result = spawnSync(process.execPath, [command, ...args], {
      encoding: 'utf8',
      env: { ...process.env, PATH: '' },
    });
    assert.equal(result.status, 2, `${args.join(' ')}\nstderr: ${result.stderr}`);
    assert.match(result.stderr, pattern, args.join(' '));
  }
  assert.equal(existsSync(customDir), false);
});
