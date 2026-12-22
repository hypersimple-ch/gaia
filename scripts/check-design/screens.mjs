// The screens of the application the rendered design check opens, outside the private chat, each in every
// state it can take. Adding a screen or a state is adding an entry here.
//
// Each screen names its address, whose session it is shown in (`session`, if anyone's; a state may name its
// own), the states it is shown in and, for each of the nine states it does not take, why. Each state says
// how a user brings the screen there (`reached`, which also waits for what shows the state) and which
// requests the browser answers in place of the espace (`reponses`, see answers.mjs). A state is shown at each
// width of `viewports`, unless it names the only ones where it exists (`largeurs`), and also on a large screen
// when its screen says so (`grandEcran`: the administration, as the console). A state is inspected
// with the pointer away from what `reached` clicked, unless the pointer holds it (`survol: true`), as it
// keeps a toast open. A page answers 200, unless the screen or the state names the status it is shown with
// (`statut`: 404 for « Page introuvable »). A state never changes the espace d'entreprise: the command refuses
// any other request that would. So every state starts from the same espace, prepared once, and the order of
// this list does not matter.
//
// The prepared espace (`espace`): the administrateur d'entreprise admin@example.test and the member
// lea@example.test, each signed in (`espace.sessions`); Google sign-in enabled; a credit cycle in which both
// have a budget, and the two 80 % alerts the administrateur has not read (budget and envelope); a pending
// invitation for ada@example.test, the one the invitation screen opens (`espace.invitation`); and the
// answers of the administration interfaces for that espace (`espace.donnees`: users, credits, journal), from
// which administration.mjs makes the answers the espace does not give by itself; connexion.mjs makes the
// refusal of a wrong password. The private chat has no model and no conversation in it: what it shows comes
// from chat.mjs.
import { readdirSync } from 'node:fs';
import { sep } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import * as administration from './administration.mjs';
import { answered, held, streamed } from './answers.mjs';
import { apparences, gaiaParDefaut } from './apparences.mjs';
import * as chat from './chat.mjs';
import * as connexion from './connexion.mjs';

// A phone and a laptop: every state is shown at both widths, unless it exists at only one of them.
export const viewports = [{ width: 390, height: 844 }, { width: 1366, height: 768 }];

// A large screen, where the console and the administration must stretch nothing (DESIGN.md, #320): a screen
// that says so (`grandEcran`) is also shown at its width, in each state shown on a laptop, under Gaia par
// défaut without forced colours only.
export const grandEcran = { width: 1920, height: 1080 };

// The widths a state of the plan is shown at, in a pass.
export function viewportsOf({ largeurs, grandEcran: large }, { apparence, forcedColours }) {
  const shown = viewports.filter(({ width }) => largeurs.includes(width));
  const laptop = viewports.at(-1).width;
  return large && largeurs.includes(laptop) && apparence === gaiaParDefaut && !forcedColours ? [...shown, grandEcran] : shown;
}

// Every state a screen can take.
export const states = ['repos', 'chargement', 'attente', 'erreur sous un champ', 'vide', 'réussite', 'accès retiré',
  'dialogue ouvert', 'menu ouvert'];

// How a state is named, with its variant if it has one: « erreur sous un champ, adresse ».
export const stateLabel = ({ etat, variante }) => (variante ? `${etat}, ${variante}` : etat);

// The file name of the screenshot of a state of a screen, in a pass (the name of its apparence, with forced
// colours or not), at a width: it reads as screen, state (and its variant), apparence (and forced colours)
// and width, without accents, spaces or punctuation (`connexion_repos_gaia-par-defaut_390px.png`).
const slug = (text) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const captureName = ({ ecran, etat, variante }, { apparence, couleursForcees }, largeur) =>
  `${[ecran, stateLabel({ etat, variante }), apparence, ...(couleursForcees ? ['couleurs forcées'] : [])].map(slug).join('_')}_${largeur}px.png`;

// Why a state was not reached, on one line, from what its gestures threw: the first line of the error, the
// text a gesture looked for, as Playwright's call log names it (« waiting for getByText('…') »), and the list
// of screens to update, should the screen have changed (`screensFile`, from the root of the repository).
export function notReached(render, error, screensFile) {
  const [first, ...rest] = stripVTControlCharacters(String(error?.message ?? error)).split('\n');
  const sought = [...new Set(rest.map((line) => /^\s*- waiting for ((?:getBy|locator\(|frameLocator\(|internal:).+?)(?: to be (?:visible|hidden|attached|detached))?\s*$/.exec(line)?.[1])
    .filter(Boolean))];
  return Error([`l’état « ${stateLabel(render)} » n’a pas été atteint : ${first.trim().replace(/[.:]$/, '')}`,
    ...(sought.length ? [`texte cherché : ${sought.join(', ')}`] : []),
    `si l’écran a changé, mettre à jour cet état dans ${screensFile}.`].join(' ; '));
}

// The passes over the screens: each apparence once, and Gaia par défaut a second time under forced-colours
// emulation, as Windows shows it to those who need it: backgrounds disappear, and only the rule of forced
// colours applies.
export const passes = apparences.flatMap((apparence) => [{ apparence, forcedColours: false },
  ...(apparence === gaiaParDefaut ? [{ apparence, forcedColours: true }] : [])]);

// The passes of one part of the check (« 2/3 », as --shard gives it), so that CI runs the parts side by side
// within its time limit; without a part, every pass. Pass i goes to part i modulo the number of parts. The
// first part holds Gaia par défaut and sees every screen: it alone says what no screen showed.
export function shardOf(text) {
  if (text === undefined) return { passes, first: true, label: '' };
  const [, number, count] = /^(\d+)\/(\d+)$/.exec(text) ?? [];
  if (!(Number(number) >= 1 && Number(number) <= Number(count) && Number(count) <= passes.length)) {
    throw new ScreenListError(`partie « ${text} » : attendu n/m, de 1/1 à ${passes.length}/${passes.length}.`);
  }
  return {
    passes: passes.filter((_, index) => index % Number(count) === Number(number) - 1),
    first: Number(number) === 1,
    label: ` (partie ${number}/${count})`,
  };
}

// Who a screen can be shown to, signed in: the people the espace is prepared with.
export const sessions = ['administrateur', 'membre'];

// A list of screens that cannot be followed: the check stops in every mode rather than leave a gap.
export class ScreenListError extends Error {}

// Selects the application and console screens and passes matching --ecran, --console and --shard, deriving
// whether the disposable espace d'entreprise and console fournisseur need to start.
export function selectScreens({ screens: appList, consoleScreens: consoleList, ecran = [], consoleOnly = false, shard = shardOf(undefined) }) {
  const appNames = new Set(appList.map(({ nom }) => nom));
  const consoleNames = new Set(consoleList.map(({ nom }) => nom));
  const requested = [];
  const wanted = new Set();
  for (const name of ecran) {
    if (typeof name !== 'string' || !name.trim()) throw new ScreenListError('--ecran sans nom d’écran.');
    if (!appNames.has(name) && !consoleNames.has(name)) {
      const known = [...appList, ...consoleList].map(({ nom }) => nom).join(', ');
      throw new ScreenListError(`écran « ${name} » inconnu. Connus : ${known}.`);
    }
    if (consoleOnly && appNames.has(name)) {
      throw new ScreenListError(`--console ne peut pas être combiné avec un écran de l’espace d’entreprise (« ${name} »).`);
    }
    if (!wanted.has(name)) {
      wanted.add(name);
      requested.push(name);
    }
  }
  const appScreens = consoleOnly ? [] : (wanted.size ? appList.filter(({ nom }) => wanted.has(nom)) : appList);
  const selectedConsoleScreens = wanted.size ? consoleList.filter(({ nom }) => wanted.has(nom)) : consoleList;
  const appPasses = appScreens.length ? shard.passes : [];
  const consolePasses = selectedConsoleScreens.length ? shard.passes.filter((pass) => pass.apparence === gaiaParDefaut) : [];
  const needsTenant = appScreens.length > 0 && appPasses.length > 0;
  const needsConsole = selectedConsoleScreens.length > 0 && consolePasses.length > 0;
  const filtered = consoleOnly || requested.length > 0;
  const filterSummary = [
    ...(consoleOnly ? ['--console'] : []),
    ...requested.map((name) => `--ecran=${name}`),
  ].join(' ');
  if (!needsTenant && !needsConsole) {
    throw new ScreenListError(`aucun rendu sélectionné${filterSummary ? ` (${filterSummary})` : ''}${shard.label}.`);
  }
  return {
    appScreens,
    consoleScreens: selectedConsoleScreens,
    appPasses,
    consolePasses,
    needsTenant,
    needsConsole,
    filtered,
    filterSummary,
  };
}

// The renders of a list of screens, one per state and variant, each with its screen's name, its address
// and its session (the state's own, if it has one), among `sessions` (by default, the espace's), whether
// the pointer holds it (`survol`, which it does not unless the state says so), whether it must run serially
// (`serie`, which defaults to false and may be set at screen or state level), and the widths it is shown at
// (`largeurs`, among those of `viewports`; by default, all of them), and whether it is also shown on a large
// screen (`grandEcran`, which it is not unless its screen says so; see viewportsOf). A screen must account for
// each of the nine states once: shown in it, or left out with a reason. The console fournisseur's states may
// also name their inventory and what its fictitious espaces answer (console-screens.mjs).
export function planOf(list, { sessions: allowed = sessions } = {}) {
  const fail = (message) => { throw new ScreenListError(`liste des écrans : ${message}`); };
  const names = new Set();
  const known = (session) => session === undefined || allowed.includes(session);
  return list.flatMap(({ nom, path, session, serie = false, grandEcran: large = false, statut, etats, exclus }) => {
    if (typeof nom !== 'string' || !nom) fail('un écran n’a pas de nom.');
    if (names.has(nom)) fail(`l’écran « ${nom} » figure deux fois.`);
    names.add(nom);
    if (typeof path !== 'string' && typeof path !== 'function') fail(`l’écran « ${nom} » n’a pas d’adresse.`);
    if (!known(session)) fail(`l’écran « ${nom} » est montré à une session inconnue « ${session} ».`);
    if (typeof serie !== 'boolean') fail(`l’écran « ${nom} » donne à serie une valeur qui n’est ni true ni false.`);
    if (typeof large !== 'boolean') fail(`l’écran « ${nom} » donne à grandEcran une valeur qui n’est ni true ni false.`);
    const shown = new Set();
    const widths = viewports.map(({ width }) => width);
    const renders = etats.map(({ etat, variante, path: own, session: whose = session, reached, survol = false, serie: serial = serie, statut: status = statut, reponses = {}, espaceFictif = {}, inventaire, largeurs = widths }) => {
      const label = `« ${stateLabel({ etat, variante })} »`;
      if (!states.includes(etat)) fail(`l’écran « ${nom} » a un état inconnu ${label}.`);
      if (shown.has(label)) fail(`l’écran « ${nom} » a deux fois l’état ${label}.`);
      if (typeof reached !== 'function') fail(`l’écran « ${nom} » ne dit pas comment atteindre l’état ${label}.`);
      if (!known(whose)) fail(`l’écran « ${nom} » montre l’état ${label} à une session inconnue « ${whose} ».`);
      if (typeof survol !== 'boolean') fail(`l’écran « ${nom} » donne à l’état ${label} un survol qui n’est ni true ni false.`);
      if (typeof serial !== 'boolean') fail(`l’écran « ${nom} » donne à l’état ${label} une valeur de serie qui n’est ni true ni false.`);
      if (status !== undefined && !(Number.isInteger(status) && status >= 100 && status < 600)) {
        fail(`l’écran « ${nom} » attend pour l’état ${label} un statut HTTP inconnu « ${status} ».`);
      }
      if (!Array.isArray(largeurs) || !largeurs.length || largeurs.some((width) => !widths.includes(width))) {
        fail(`l’écran « ${nom} » montre l’état ${label} à des largeurs inconnues ; connues : ${widths.join(' et ')} px.`);
      }
      shown.add(label);
      return { ecran: nom, path: own ?? path, session: whose, etat, variante, reached, survol, serie: serial, statut: status, reponses, espaceFictif, inventaire, largeurs, grandEcran: large };
    });
    const covered = new Set(etats.map(({ etat }) => etat));
    for (const [etat, raison] of Object.entries(exclus)) {
      if (!states.includes(etat)) fail(`l’écran « ${nom} » laisse de côté un état inconnu « ${etat} ».`);
      if (covered.has(etat)) fail(`l’écran « ${nom} » est montré dans l’état « ${etat} » et le laisse de côté.`);
      if (typeof raison !== 'string' || !raison.trim()) fail(`l’écran « ${nom} » laisse de côté l’état « ${etat} » sans dire pourquoi.`);
    }
    const missing = states.filter((etat) => !covered.has(etat) && !(etat in exclus));
    if (missing.length) fail(`l’écran « ${nom} » ne dit rien des états ${missing.map((etat) => `« ${etat} »`).join(', ')}.`);
    return renders;
  });
}

// The lines that say, per screen, whether it is also shown on a large screen, the states shown (with their
// width, when they are shown at only one) and those left out with why.
export function coverageOf(list) {
  const only = ({ largeurs }) => (largeurs && largeurs.length < viewports.length ? ` (${largeurs.join(' et ')} px seulement)` : '');
  const large = ({ grandEcran: shown }) => (shown ? ` (aussi à ${grandEcran.width} px, sous ${gaiaParDefaut.nom})` : '');
  return list.flatMap(({ nom, etats, exclus, ...screen }) => [
    `${nom}${large(screen)} : ${etats.map((etat) => `${stateLabel(etat)}${only(etat)}`).join(' ; ')}.`,
    ...Object.entries(exclus).map(([etat, raison]) => `  sans « ${etat} » : ${raison}`),
  ]);
}

// The pages the check does not open, by application, each with why: an address that shows no screen of its
// own.
export const pagesLeftOut = {
  web: {},
  console: {
    '/modeles': 'Redirige vers /service-ia.',
    '/workspaces/[slug]/assignments': 'Redirige vers /workspaces/[slug]/catalogue.',
  },
};

// The addresses of an application (a Next.js `app` folder) that no screen of `list` opens, nor any of its
// states, and that `leftOut` does not leave out with a reason. A page is told by the address it serves, its
// dynamic segments as written (`/workspaces/[slug]/branding`). An address opened belongs to the page Next.js
// would serve it with: a static page before a dynamic one, a dynamic one before a catch-all. So a new page
// cannot go unchecked: it gets a screen, or a reason. An address given as a function is not counted.
export function unopenedPages(appDir, list, leftOut = {}) {
  const routes = routesOf(appDir);
  for (const [route, raison] of Object.entries(leftOut)) {
    if (typeof raison !== 'string' || !raison.trim()) throw new ScreenListError(`liste des écrans : la page « ${route} » est laissée de côté sans dire pourquoi.`);
    if (!routes.includes(route)) throw new ScreenListError(`liste des écrans : la page « ${route} » est laissée de côté, mais elle n’existe plus.`);
  }
  const patterns = routes.map((route) => ({ route, pattern: patternOf(route) }));
  const opened = new Set(list.flatMap(({ path, etats }) => [path, ...etats.map(({ path: statePath }) => statePath)])
    .filter((path) => typeof path === 'string')
    .map((path) => decodeURIComponent(new URL(path, 'https://ecran.invalid').pathname))
    .map((path) => patterns.filter(({ pattern }) => pattern.test(path)).map(({ route }) => route).sort(byPrecedence)[0]));
  return routes.filter((route) => !opened.has(route) && !(route in leftOut)).sort();
}

// The addresses Next.js serves the pages of an `app` folder at, each once. A route group `(x)` and a slot
// `@x` add nothing to the address; a private folder `_x` serves nothing; an interception `(.)x` only shows,
// in place, a page that has an address of its own.
function routesOf(appDir) {
  const pages = readdirSync(appDir, { recursive: true }).map((file) => file.split(sep))
    .filter((segments) => /^page\.(tsx|ts|jsx|js)$/.test(segments.at(-1)))
    .map((segments) => segments.slice(0, -1))
    .filter((folders) => !folders.some((folder) => folder.startsWith('_') || /^\(\.{1,3}\)/.test(folder)));
  return [...new Set(pages.map((folders) => `/${folders.filter((folder) => !/^\(.*\)$/.test(folder) && !folder.startsWith('@')).join('/')}`))];
}

// The addresses a page serves: a dynamic segment `[x]` is any one segment, a catch-all `[...x]` one or more,
// an optional catch-all `[[...x]]` none or more.
function patternOf(route) {
  const body = route.split('/').filter(Boolean).map((segment) => {
    if (/^\[\[\.\.\..+\]\]$/.test(segment)) return '(?:/.+)?';
    if (/^\[\.\.\..+\]$/.test(segment)) return '/.+';
    if (/^\[.+\]$/.test(segment)) return '/[^/]+';
    return `/${segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`;
  }).join('');
  return new RegExp(`^${body}/?$`);
}

// How late Next.js tries a page for an address, segment by segment from the start: a static segment
// first, then a dynamic one, then a catch-all.
function byPrecedence(a, b) {
  const kind = (segment = '') => (/^\[\[\.\.\./.test(segment) ? 3 : /^\[\.\.\./.test(segment) ? 2 : /^\[/.test(segment) ? 1 : 0);
  const [left, right] = [a, b].map((route) => route.split('/').filter(Boolean));
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    if (kind(left[index]) !== kind(right[index])) return kind(left[index]) - kind(right[index]);
  }
  return 0;
}

// A dialog the robot closes plays its exit and leaves the page; then the focus is back on the command that opened
// it (DESIGN.md). `opener` is that command as it shows once the dialog has left, or null when closing the dialog
// took it away (the conversation or the model it deleted).
export async function dialogLeft(page, dialog, opener) {
  await dialog.waitFor({ state: 'detached' });
  if (opener) await opener.and(page.locator(':focus')).waitFor();
}

// From here on, the page never fires the timers of a second or more it starts, so that what leaves on its own
// after a while stays while the state is inspected, as a held request keeps a state waiting: the tick of a copy,
// two seconds. Shorter timers, which a click or a transition may need, still fire, and so do those already started.
export async function holdTimers(page) {
  await page.evaluate(() => {
    const start = window.setTimeout;
    window.setTimeout = (callback, delay, ...rest) => (delay >= 1000 ? 0 : start(callback, delay, ...rest));
  });
}

// What shows the connexion screen at its first step.
async function addressStep(page) {
  await page.getByRole('heading', { name: 'Connexion', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Continuer' }).waitFor();
  await page.getByRole('button', { name: 'Se connecter avec Google' }).waitFor();
}

// The connexion screen at its second step, for the administrateur d'entreprise.
async function passwordStep(page) {
  await addressStep(page);
  await page.getByLabel('Adresse e-mail').fill('admin@example.test');
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.getByRole('button', { name: 'Se connecter', exact: true }).waitFor();
}

// A password typed in at the second step, and sent.
async function passwordSubmitted(page) {
  await passwordStep(page);
  await page.getByLabel('Mot de passe', { exact: true }).fill('mot-de-passe-fictif');
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
}

// The invitation screen, once the link is verified.
async function invitationForm(page) {
  await page.getByRole('heading', { name: 'Bienvenue' }).waitFor();
  await page.getByRole('button', { name: 'Créer mon accès' }).waitFor();
  await page.getByRole('button', { name: 'Activer mon accès avec Google' }).waitFor();
}

// An administration tab once its content is shown, by the heading only it shows.
const tab = (heading) => async (page) => {
  await page.getByRole('heading', { name: 'Administration', exact: true }).waitFor();
  await page.getByRole('heading', { name: heading, exact: true }).waitFor();
};
const usersTab = tab('Membres');
const creditsTab = tab('Limites individuelles');
const journalTab = tab('Journal des changements');

// A loading state: the skeleton and the message that names what loads.
const loading = (message) => async (page) => {
  await page.getByRole('status').filter({ hasText: message }).waitFor({ state: 'attached' });
  await page.locator('.tenant-admin-skeleton').waitFor();
};

// What opens the menu of the account (#345): the line of the account at the foot of the bar or, bar folded, the
// initials of the rail. One of the two shows at a time.
const accountOpener = (page) => page.getByRole('button', { name: /^Compte : / });

// On a phone the bar is a drawer (#348) behind its button, « Navigation » in the application and « Menu » in the
// console: opened, and at rest beside the page it pushed, unless it is open already. On a laptop the bar is
// beside the page: nothing to open.
export async function openDrawer(page, button) {
  const drawer = page.getByRole('dialog', { name: 'Navigation', exact: true });
  const toggle = page.getByRole('button', { name: button, exact: true });
  if (await drawer.count() || !await toggle.isVisible()) return;
  await toggle.click();
  await drawer.waitFor();
  await page.waitForFunction(() => {
    const overlay = document.querySelector('.gaia-drawer-overlay');
    const moving = [overlay?.firstElementChild, document.querySelector('.gaia-screen')].flatMap((element) => element?.getAnimations() ?? []);
    return overlay?.hasAttribute('data-open') && moving.every((animation) => animation.playState !== 'running');
  });
}
const openNavigation = (page) => openDrawer(page, 'Navigation');

// The menu of the account, opened from what shows of the account; on a phone, the drawer of the bar is opened
// first. Returns the menu.
async function openAccountMenu(page) {
  await openNavigation(page);
  await accountOpener(page).click();
  const menu = page.getByRole('menu', { name: 'Compte', exact: true });
  await menu.getByRole('menuitem', { name: 'Se déconnecter' }).waitFor();
  return menu;
}
const accountMenu = (shown) => async (page) => {
  await shown(page);
  await openAccountMenu(page);
};

// The message an administration tab shows once the administrateur d'entreprise has lost access to it.
async function accessRemoved(page) {
  await page.getByRole('heading', { name: 'Administration', exact: true }).waitFor();
  await page.getByText('Vous n’avez plus accès à l’administration.').waitFor();
}

// The invitation dialog, open, with the address typed in.
async function invitationDialog(page, address) {
  await usersTab(page);
  await page.getByRole('button', { name: 'Inviter une personne' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('heading', { name: 'Inviter une personne' }).waitFor();
  if (address === undefined) return dialog;
  await dialog.getByLabel('Adresse e-mail').fill(address);
  await dialog.getByRole('button', { name: 'Créer l’invitation' }).click();
  return dialog;
}

// The dialog a row action of the users tab opens, for the member or the invitation of this address.
async function rowDialog(page, address, action, heading) {
  await usersTab(page);
  await page.getByRole('row').filter({ hasText: address }).getByRole('button', { name: action, exact: true }).click();
  await page.getByRole('dialog').getByRole('heading', { name: heading, exact: true }).waitFor();
}

// The individual limits section of the credits tab: its buttons, the interface that saves it and the
// message once saved.
const limitSection = {
  section: 'Limites individuelles', edit: 'Modifier les limites', save: 'Enregistrer les limites',
  request: 'PUT /api/admin/credits/limits', saved: 'Limites enregistrées',
};

// The individual limits in edition, the administrateur's limit typed in. Returns the section.
async function limitEdition(page, limit) {
  await creditsTab(page);
  // The section first: the table it holds is a region of the same name.
  const section = page.getByRole('region', { name: limitSection.section, exact: true }).first();
  await section.getByRole('button', { name: limitSection.edit, exact: true }).click();
  await section.getByLabel(/^Limite en crédits/).first().fill(limit);
  return section;
}

// The individual limits, changed and saved. Returns the section.
async function limitSaved(page) {
  const section = await limitEdition(page, '300');
  await section.getByRole('button', { name: limitSection.save, exact: true }).click();
  return section;
}

// The private chat. Its interfaces, as the browser asks them.
const conversationPath = `/?thread=${chat.conversationId}`;
const threadsRequest = 'GET /api/chat/threads';
const modelsRequest = 'GET /api/chat/models';
const eventsRequest = `GET /api/chat/threads/${chat.conversationId}/events`;
const searchRequest = `GET /api/chat/threads?q=${chat.searchQuery}`;
const sendRequest = `POST /api/agent-controller/gaia-chat/sessions/${chat.conversationId}/messages`;
// « Arrêter », refused in the browser: nothing is stopped in the espace.
const stopRequest = `POST /api/agent-controller/gaia-chat/sessions/${chat.conversationId}/abort`;
const renameRequest = `PATCH /api/chat/threads/${chat.conversationId}`;
const deleteRequest = `DELETE /api/chat/threads/${chat.conversationId}`;
const acknowledgeRequest = `PUT /api/credits/alerts/${chat.creditAlerts.individual}/acknowledge`;
const creditsRequest = 'GET /api/credits/me';
const feedbackRequest = 'POST /api/feedback';
// Signing out, held or refused in the browser: the session of the robot stays.
const signOutRequest = 'POST /api/auth/sign-out';

// The history and the catalogue, as most states show them; with the conversation open, finished.
const withHistory = { [threadsRequest]: answered(200, () => chat.threads()), [modelsRequest]: answered(200, chat.catalogue) };
const withConversation = { ...withHistory, [eventsRequest]: streamed([['snapshot', chat.conversation]]) };

// The model the composer has chosen, once the catalogue is read.
const modelChosen = (page) => page.locator('.chat-model-trigger').filter({ hasText: chat.catalogue.models[0].name }).waitFor();

// A new conversation: the question Gaia asks, the composer and the ideas under it.
async function newConversation(page) {
  await page.getByRole('heading', { name: 'Que voulez-vous faire\u00a0?' }).waitFor();
  await modelChosen(page);
}

// A conversation open: its title, the question and Gaia's answer, whole or begun.
async function shownConversation(page) {
  await page.getByRole('heading', { name: chat.conversation.title, level: 1 }).waitFor();
  await page.getByRole('article', { name: 'Gaia' }).getByText(/^Voici les cinq points essentiels/).waitFor();
  await modelChosen(page);
}

// The conversation open, finished, with its variants.
async function openConversation(page) {
  await shownConversation(page);
  await page.getByRole('navigation', { name: 'Variantes de conversation' }).waitFor();
}

// The conversation open at its top, its end farther than a screen: « Revenir en bas », which it returns.
async function scrolledUp(page) {
  await openConversation(page);
  const toEnd = page.getByRole('button', { name: 'Revenir en bas', exact: true });
  await toEnd.waitFor();
  return toEnd;
}

// An action under a message of the open conversation: one of Gaia's (`Gaia`) or of the member's (`Vous`).
const messageAction = (page, author, action) => page.getByRole('article', { name: author }).getByRole('button', { name: action, exact: true });

// The menu of the open conversation, from its header, then one of its items.
async function conversationMenu(page, item) {
  await openConversation(page);
  await page.locator('.chat-header').getByRole('button', { name: /^Actions sur / }).click();
  const menu = page.getByRole('menu');
  await menu.waitFor();
  if (item) await menu.getByRole('menuitem', { name: item }).click();
}

// The title of the open conversation in edition, in its row of the history: from the menu « … » of the row (on
// a phone, in the menu « Navigation », which stays open). Returns the field.
async function renamingInRow(page) {
  await openConversation(page);
  await openNavigation(page);
  const history = page.getByRole('navigation', { name: 'Historique privé' });
  await history.getByRole('button', { name: `Actions sur ${chat.conversation.title}` }).click();
  await page.getByRole('menu').getByRole('menuitem', { name: 'Renommer' }).click();
  const field = history.getByRole('textbox', { name: 'Titre de la conversation' });
  await field.waitFor();
  return field;
}

// A new title typed in the row of the open conversation, and saved with Enter.
async function renamedInRow(page) {
  const field = await renamingInRow(page);
  await field.fill('Synthèse du rapport annuel 2026');
  await field.press('Enter');
  return field;
}

// The title of the open conversation in edition, in the header, from its menu « … ».
async function renamingInHeader(page) {
  await conversationMenu(page, 'Renommer');
  await page.locator('.chat-header').getByRole('textbox', { name: 'Titre de la conversation' }).waitFor();
}

// The dialog that deletes the open conversation.
async function deleteDialog(page) {
  await conversationMenu(page, 'Supprimer');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('heading', { name: 'Supprimer cette conversation\u00a0?' }).waitFor();
  return dialog;
}

// A message typed in the open conversation, and sent.
async function sent(page) {
  await openConversation(page);
  await page.getByRole('textbox', { name: 'Votre message' }).fill('Peux-tu détailler le troisième point ?');
  await page.getByRole('button', { name: 'Envoyer', exact: true }).click();
}

// The search of the history, its word typed in.
async function searched(page) {
  await page.getByRole('heading', { name: 'Recherche', level: 1 }).waitFor();
  // The field of the sidebar on a laptop, that of the page on a phone.
  await page.getByRole('searchbox', { name: 'Rechercher une conversation' }).filter({ visible: true }).fill(chat.searchQuery);
}

// The sidebar folded into its rail from its button, on a laptop (#333): the rail at its width, once the bar
// has left it (under reduced motion the width changes at once, and the bar still fades). The browser alone
// keeps it folded: nothing is asked of the espace, nor of the console, whose bar folds the same way (#334).
export const folded = (shown) => async (page) => {
  await shown(page);
  await page.getByRole('button', { name: 'Replier la barre latérale' }).click();
  await page.getByRole('button', { name: 'Afficher la barre latérale' }).waitFor();
  await page.waitForFunction(() => {
    const bar = document.querySelector('aside[aria-label="Navigation principale"]');
    return bar.getBoundingClientRect().width === 64 && bar.getAnimations({ subtree: true }).every((animation) => animation.playState !== 'running');
  });
};

// The fenêtre « Votre avis sur Gaia », opened from « Donner votre avis » in the menu of the account (on a
// phone, in the drawer behind « Navigation », which leaves before the fenêtre opens). The espace of the robot
// collects avis d'utilisateur; a sending is always held or answered by the browser, never recorded.
async function feedbackDialog(page) {
  await newConversation(page);
  await (await openAccountMenu(page)).getByRole('menuitem', { name: 'Donner votre avis' }).click();
  const dialog = page.getByRole('dialog', { name: 'Votre avis sur Gaia', exact: true });
  await dialog.getByRole('heading', { name: 'Votre avis sur Gaia' }).waitFor();
  await page.getByRole('dialog', { name: 'Navigation', exact: true }).waitFor({ state: 'detached' });
  return dialog;
}
// What the fenêtre gives the focus back to: the line of the account; on a phone, « Navigation », the line being
// in the drawer, which has left.
async function feedbackOpener(page) {
  const toggle = page.getByRole('button', { name: 'Navigation', exact: true });
  return await toggle.isVisible() ? toggle : accountOpener(page);
}

// A fictitious avis, written and sent, in the window given or in one opened for it.
async function feedbackSent(page, dialog) {
  dialog ??= await feedbackDialog(page);
  await dialog.getByRole('textbox', { name: 'Votre message' }).fill('Le bouton « Copier » ne répond pas sur mon téléphone.\nJe dois sélectionner le texte à la main.');
  await dialog.getByRole('button', { name: 'Envoyer', exact: true }).click();
  return dialog;
}

// The credit notices of the administrateur d'entreprise, their budget's then the company's, in the composer
// of a new conversation.
async function creditNotice(page) {
  await newConversation(page);
  await page.getByText('Vous avez atteint 80 % de votre limite de crédits IA.').waitFor();
  await page.getByText('L’entreprise a atteint 80 % de son enveloppe de crédits IA.').waitFor();
}

// The notice of the administrateur's budget, marked as read.
async function acknowledged(page) {
  await creditNotice(page);
  await page.getByRole('button', { name: 'Marquer comme lue' }).first().click();
}

const noDialog = 'aucune boîte de dialogue ne s’y ouvre.';
const noMenu = 'aucun menu ne s’y ouvre.';

const googleToolsRequest = 'GET /api/settings/google-tools';
const googleToolsStartRequest = 'POST /api/google-tools/start';
const googleToolsDisconnected = {
  capabilities: ['drive_read', 'gmail'],
  status: 'disconnected',
  accountEmail: null,
  loginEmail: 'lea@example.test',
};
const googleToolsConnected = {
  capabilities: ['drive_read', 'gmail'],
  status: 'connected',
  accountEmail: 'lea.personnelle@example.test',
  loginEmail: 'lea@example.test',
};
const googleToolsReauth = {
  capabilities: ['drive_read', 'docs', 'gmail'],
  status: 'reauthorize_required',
  accountEmail: 'lea.personnelle@example.test',
  loginEmail: 'lea@example.test',
};
const googleToolsDisabled = {
  capabilities: [],
  status: 'disabled',
  accountEmail: null,
  loginEmail: 'lea@example.test',
};
const googleToolsWrongAccount = {
  capabilities: ['drive_read', 'gmail'],
  status: 'disconnected',
  accountEmail: null,
  loginEmail: 'lea@example.test',
};

async function settingsShown(page, text) {
  await page.getByRole('heading', { name: 'Réglages', level: 1 }).waitFor();
  await page.getByRole('heading', { name: 'Connexions', level: 2 }).waitFor();
  await page.getByText(text).waitFor();
}

export const screens = [
  {
    nom: 'connexion',
    path: '/connexion',
    etats: [
      { etat: 'repos', reached: addressStep },
      {
        etat: 'erreur sous un champ', variante: 'adresse',
        async reached(page) {
          await addressStep(page);
          await page.getByLabel('Adresse e-mail').fill('adresse-invalide');
          await page.getByRole('button', { name: 'Continuer' }).click();
          await page.getByText('Saisissez une adresse e-mail valide.').waitFor();
        },
      },
      {
        etat: 'erreur sous un champ', variante: 'mot de passe',
        async reached(page) {
          await passwordStep(page);
          await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
          await page.getByText('Saisissez votre mot de passe.').waitFor();
        },
      },
      {
        etat: 'attente',
        reponses: { 'POST /api/auth/sign-in/email': held },
        async reached(page) {
          await passwordSubmitted(page);
          await page.getByRole('button', { name: 'Connexion…' }).waitFor();
        },
      },
      {
        etat: 'erreur sous un champ', variante: 'mot de passe incorrect',
        reponses: { 'POST /api/auth/sign-in/email': connexion.wrongPassword },
        async reached(page) {
          await passwordSubmitted(page);
          await page.getByText('Adresse e-mail ou mot de passe incorrect', { exact: true }).waitFor();
        },
      },
      {
        // Back from Google with an account the espace does not know.
        etat: 'erreur sous un champ', variante: 'connexion Google refusée',
        path: '/connexion?google=refused',
        async reached(page) {
          await addressStep(page);
          await page.getByText('Connexion Google refusée', { exact: true }).waitFor();
        },
      },
      {
        etat: 'attente', variante: 'connexion Google',
        reponses: { 'POST /api/auth/google/start': held },
        async reached(page) {
          await addressStep(page);
          await page.getByRole('button', { name: 'Se connecter avec Google' }).click();
          await page.getByRole('button', { name: 'Connexion…' }).waitFor();
        },
      },
      {
        etat: 'réussite',
        path: '/connexion?invitation=acceptee',
        async reached(page) {
          await addressStep(page);
          await page.getByText('Votre accès a été activé. Vous pouvez vous connecter.').waitFor();
        },
      },
      {
        // Where the chat sends a member whose session its interfaces no longer know (#249).
        etat: 'accès retiré', variante: 'session expirée',
        path: '/connexion?session=expiree',
        async reached(page) {
          await addressStep(page);
          await page.getByText('Votre session a expiré. Reconnectez-vous pour continuer.').waitFor();
        },
      },
    ],
    exclus: {
      chargement: 'l’écran arrive complet du serveur : le navigateur n’attend aucune réponse pour l’afficher.',
      vide: 'aucune liste ne s’y affiche.',
      'dialogue ouvert': noDialog,
      'menu ouvert': noMenu,
    },
  },
  {
    nom: 'invitation',
    path: (espace) => espace.invitation.path,
    etats: [
      {
        etat: 'chargement',
        reponses: { 'POST /api/invitations/preview': held },
        async reached(page) {
          await page.getByRole('heading', { name: 'Bienvenue' }).waitFor();
          await page.getByText('Vérification du lien d’invitation…').waitFor();
        },
      },
      { etat: 'repos', reached: invitationForm },
      {
        etat: 'erreur sous un champ',
        async reached(page) {
          await invitationForm(page);
          await page.getByLabel('Choisissez un mot de passe', { exact: true }).fill('court');
          await page.getByRole('button', { name: 'Créer mon accès' }).click();
          await page.getByText(/^Minimum\s: \d+ caractères\.$/).waitFor();
        },
      },
      {
        etat: 'attente',
        reponses: { 'POST /api/invitations/accept': held },
        async reached(page) {
          await invitationForm(page);
          await page.getByLabel('Choisissez un mot de passe', { exact: true }).fill('mot-de-passe-fictif');
          await page.getByLabel('Répétez-le', { exact: true }).fill('mot-de-passe-fictif');
          await page.getByRole('button', { name: 'Créer mon accès' }).click();
          await page.getByRole('button', { name: 'Activation…' }).waitFor();
        },
      },
      {
        // A link whose invitation was cancelled, as the espace answers it.
        etat: 'accès retiré',
        path: '/invitation#token=invitation-annulee',
        async reached(page) {
          await page.getByRole('heading', { name: 'Bienvenue' }).waitFor();
          await page.getByText('Ce lien d’invitation est incomplet ou n’est plus valable.', { exact: false }).waitFor();
        },
      },
    ],
    exclus: {
      vide: 'aucune liste ne s’y affiche.',
      réussite: 'l’accès activé ouvre l’écran de connexion, vérifié dans son état « réussite ».',
      'dialogue ouvert': noDialog,
      'menu ouvert': noMenu,
    },
  },
  {
    nom: 'administration utilisateurs',
    grandEcran: true,
    path: '/administration',
    session: 'administrateur',
    etats: [
      {
        etat: 'chargement',
        reponses: { 'GET /api/admin/users': held },
        reached: loading('Chargement des membres et des invitations…'),
      },
      {
        etat: 'repos',
        async reached(page) {
          await usersTab(page);
          await page.getByText('ada@example.test').first().waitFor();
        },
      },
      {
        etat: 'vide',
        reponses: { 'GET /api/admin/users': administration.noInvitation },
        async reached(page) {
          await usersTab(page);
          await page.getByText('Aucune invitation n’attend de réponse.').waitFor();
        },
      },
      {
        etat: 'dialogue ouvert', variante: 'inviter une personne',
        async reached(page) { await invitationDialog(page); },
      },
      // The administrateur is the last one: the dialog shows the administrateur right checked and disabled.
      ...[
        ['droits du membre', 'admin@example.test', 'Modifier les droits', 'Modifier les droits'],
        ['droits de l’invitation', 'ada@example.test', 'Modifier les droits', 'Modifier les droits de l’invitation'],
        ['renvoyer l’invitation', 'ada@example.test', 'Renvoyer', 'Renvoyer l’invitation\u00a0?'],
        ['annuler l’invitation', 'ada@example.test', 'Annuler l’invitation', 'Annuler l’invitation\u00a0?'],
      ].map(([variante, address, action, heading]) => ({
        etat: 'dialogue ouvert', variante,
        async reached(page) { await rowDialog(page, address, action, heading); },
      })),
      {
        etat: 'erreur sous un champ',
        async reached(page) {
          const dialog = await invitationDialog(page, 'adresse-invalide');
          await dialog.getByRole('alert').getByText('Saisissez une adresse e-mail valide.').waitFor();
        },
      },
      {
        etat: 'attente',
        reponses: { 'POST /api/admin/invitations': held },
        async reached(page) {
          const dialog = await invitationDialog(page, 'nouvelle.personne@example.test');
          await dialog.getByRole('button', { name: 'En cours…' }).waitFor();
        },
      },
      {
        // The invitation link the espace would give: that of the pending invitation.
        etat: 'réussite',
        reponses: { 'POST /api/admin/invitations': administration.invitationCreated },
        async reached(page) {
          const dialog = await invitationDialog(page, 'nouvelle.personne@example.test');
          await dialog.getByRole('heading', { name: 'Invitation créée.' }).waitFor();
          await dialog.getByRole('button', { name: 'Copier le lien' }).waitFor();
          // Behind the dialog the list loads again, its actions waiting (aria-disabled) the while: the state is
          // seen once it is loaded, not at a moment that depends on the speed of the machine.
          await page.locator('.tenant-admin-toolbar .gaia-action-button[aria-haspopup="dialog"]:not([aria-disabled="true"])').waitFor({ state: 'attached' });
        },
      },
      {
        // The espace fails while the members load: the tab offers to try again.
        etat: 'erreur sous un champ', variante: 'erreur serveur',
        reponses: { 'GET /api/admin/users': administration.serverError },
        async reached(page) {
          await usersTab(page);
          await page.getByText('Impossible de charger cette page.', { exact: true }).waitFor();
          await page.getByRole('button', { name: 'Réessayer' }).waitFor();
        },
      },
      {
        // A lapsed session is not shown here: it leads to the connexion screen, in its state « accès retiré,
        // session expirée ».
        etat: 'accès retiré',
        reponses: { 'GET /api/admin/users': administration.forbidden },
        reached: accessRemoved,
      },
      { etat: 'menu ouvert', reached: accountMenu(usersTab) },
      {
        // The rail of the Administration: « Espace de travail » above the initials.
        etat: 'repos', variante: 'barre repliée', largeurs: [1366],
        reached: folded(async (page) => {
          await usersTab(page);
          await page.getByText('ada@example.test').first().waitFor();
        }),
      },
    ],
    exclus: {},
  },
  {
    nom: 'administration crédits',
    grandEcran: true,
    path: '/administration?onglet=credits',
    session: 'administrateur',
    etats: [
      {
        etat: 'chargement',
        reponses: { 'GET /api/admin/credits': held },
        reached: loading('Chargement des crédits…'),
      },
      {
        etat: 'repos',
        async reached(page) {
          await creditsTab(page);
          await page.getByRole('button', { name: 'Modifier les limites', exact: true }).waitFor();
        },
      },
      {
        // No credit cycle under way, as in an espace whose envelope Gaia has not set yet.
        etat: 'vide',
        reponses: { 'GET /api/admin/credits': administration.noCycle },
        async reached(page) {
          await page.getByRole('heading', { name: 'Enveloppe de crédits IA' }).waitFor();
          await page.getByText(/^Aucun cycle de crédits n’est en cours\./).waitFor();
        },
      },
      {
        etat: 'erreur sous un champ',
        async reached(page) {
          const section = await limitEdition(page, '-1');
          await section.getByText(/^Saisissez un nombre entier positif ou nul/).waitFor();
        },
      },
      {
        etat: 'attente',
        reponses: { [limitSection.request]: held },
        async reached(page) {
          const section = await limitSaved(page);
          await section.getByRole('button', { name: 'Enregistrement…' }).waitFor();
        },
      },
      {
        // The limits the espace gives back, as after a save.
        etat: 'réussite',
        reponses: { [limitSection.request]: administration.limitsSaved },
        async reached(page) {
          await limitSaved(page);
          await page.getByText(limitSection.saved, { exact: true }).waitFor();
        },
      },
      {
        etat: 'accès retiré',
        reponses: { 'GET /api/admin/credits': administration.forbidden },
        reached: accessRemoved,
      },
      { etat: 'menu ouvert', reached: accountMenu(creditsTab) },
    ],
    exclus: {
      'dialogue ouvert': 'aucune boîte de dialogue ne s’y ouvre : les limites se modifient dans la page.',
    },
  },
  {
    nom: 'administration journal',
    grandEcran: true,
    path: '/administration?onglet=journal',
    session: 'administrateur',
    etats: [
      {
        etat: 'chargement',
        reponses: { 'GET /api/admin/journal': held },
        reached: loading('Chargement du journal…'),
      },
      {
        etat: 'repos',
        async reached(page) {
          await journalTab(page);
          await page.getByText('Invitation acceptée').first().waitFor();
        },
      },
      {
        // An espace whose changes are all older than 90 days.
        etat: 'vide',
        reponses: { 'GET /api/admin/journal': administration.noEvent },
        async reached(page) {
          await journalTab(page);
          await page.getByText('Aucun changement administratif n’a encore été enregistré.').waitFor();
        },
      },
      {
        etat: 'accès retiré',
        reponses: { 'GET /api/admin/journal': administration.forbidden },
        reached: accessRemoved,
      },
      { etat: 'menu ouvert', reached: accountMenu(journalTab) },
    ],
    exclus: {
      attente: 'rien ne s’y enregistre : le journal se lit seulement.',
      'erreur sous un champ': 'aucun champ ne s’y remplit.',
      réussite: 'aucune action ne s’y fait.',
      'dialogue ouvert': noDialog,
    },
  },
  {
    // Signed in as a member, the most common user of the chat; the credit notice is the administrateur's.
    nom: 'chat privé',
    path: '/?new=1',
    session: 'membre',
    etats: [
      { etat: 'repos', variante: 'nouvelle conversation', reponses: withHistory, reached: newConversation },
      { etat: 'repos', variante: 'conversation', path: conversationPath, reponses: withConversation, reached: openConversation },
      {
        etat: 'repos', variante: 'recherche',
        path: '/?search=1&new=1',
        reponses: { ...withHistory, [searchRequest]: answered(200, () => chat.searchResults()) },
        async reached(page) {
          await searched(page);
          await page.locator('.chat-results-list mark').filter({ hasText: chat.searchQuery }).first().waitFor();
        },
      },
      { etat: 'repos', variante: 'renommage', path: conversationPath, reponses: withConversation, reached: renamingInRow },
      { etat: 'repos', variante: 'renommage dans l’en-tête', path: conversationPath, reponses: withConversation, reached: renamingInHeader },
      { etat: 'repos', variante: 'avis de crédits', session: 'administrateur', reponses: withHistory, reached: creditNotice },
      {
        // The pointer on the copy of Gaia's answer: its tooltip, which the pointer keeps open.
        etat: 'repos', variante: 'infobulle',
        path: conversationPath, reponses: withConversation, survol: true,
        async reached(page) {
          await openConversation(page);
          // React Aria opens a tooltip on hover only once the pointer has moved in the page, as a hand moves a
          // mouse: on a page just opened, the pointer enters the button before its first move.
          await page.mouse.move(1, 1);
          await messageAction(page, 'Gaia', 'Copier').hover();
          await page.getByRole('tooltip').filter({ hasText: 'Copier' }).waitFor();
        },
      },
      {
        etat: 'repos', variante: 'modification d’un message',
        path: conversationPath, reponses: withConversation,
        async reached(page) {
          await openConversation(page);
          await messageAction(page, 'Vous', 'Modifier').click();
          await page.getByText('Modification d’un message').waitFor();
          await page.getByRole('button', { name: 'Envoyer la modification' }).waitFor();
          // The message modified is ringed; Gaia's answer comes after it, and fades (#369).
          await page.getByRole('article', { name: 'Vous' }).locator('~ article[aria-label="Gaia"]').first().waitFor();
        },
      },
      {
        // A conversation longer than its screen opens at its top (#368): « Revenir en bas » stands above the
        // message, at rest, then with the focus of the keyboard.
        etat: 'repos', variante: 'remonté dans la conversation',
        path: conversationPath, reponses: withConversation,
        async reached(page) { await scrolledUp(page); },
      },
      {
        etat: 'repos', variante: 'remonté dans la conversation, focus',
        path: conversationPath, reponses: withConversation,
        async reached(page) {
          const toEnd = await scrolledUp(page);
          // From the message and back: the keyboard gives the focus, and the conversation stays where it is.
          await toEnd.focus();
          await page.keyboard.press('Tab');
          await page.keyboard.press('Shift+Tab');
          await toEnd.and(page.locator(':focus-visible')).waitFor();
        },
      },
      {
        // Under the pointer, which holds it: hovering each control in turn brings those of Gaia's answer into
        // view, which takes the conversation to its end, where « Revenir en bas » is no longer shown.
        etat: 'repos', variante: 'remonté dans la conversation, survol',
        path: conversationPath, reponses: withConversation, survol: true,
        async reached(page) {
          const toEnd = await scrolledUp(page);
          // As a hand moves a mouse: the pointer moves in the page, then enters the button.
          await page.mouse.move(1, 1);
          await toEnd.hover();
          await toEnd.and(page.locator('[data-hovered]')).waitFor();
        },
      },
      {
        // What « Arrêter » leaves: the start of Gaia's answer, and the conversation stopped.
        etat: 'repos', variante: 'réponse arrêtée',
        path: conversationPath,
        reponses: { ...withHistory, [eventsRequest]: streamed([['snapshot', chat.stoppedConversation]]) },
        async reached(page) {
          await shownConversation(page);
          await page.getByText('Génération arrêtée.', { exact: true }).waitFor();
        },
      },
      {
        // The history is still asked: nothing can be written yet, and three lines of skeleton stand for it in
        // the bar (#367); on a phone, in the drawer.
        etat: 'chargement', variante: 'historique',
        reponses: { ...withHistory, [threadsRequest]: held },
        async reached(page) {
          await page.getByRole('heading', { name: 'Que voulez-vous faire\u00a0?' }).waitFor();
          await page.locator('.chat-field textarea[disabled]').waitFor();
          await openNavigation(page);
          await page.locator('.chat-history-skeleton .gaia-skeleton').nth(2).waitFor();
        },
      },
      {
        // The conversation is still asked (#367): its title, from the history, and a skeleton for its messages.
        etat: 'chargement', variante: 'conversation',
        path: conversationPath,
        reponses: { ...withHistory, [eventsRequest]: held },
        async reached(page) {
          await page.getByRole('heading', { name: chat.conversation.title, level: 1 }).waitFor();
          await page.locator('.chat-skeleton .gaia-skeleton').nth(5).waitFor();
          await modelChosen(page);
        },
      },
      {
        etat: 'chargement', variante: 'recherche',
        path: '/?search=1&new=1',
        reponses: { ...withHistory, [searchRequest]: held },
        async reached(page) {
          await searched(page);
          await page.getByText('Recherche…', { exact: true }).waitFor();
        },
      },
      {
        // The new title is being saved: the field stays in place, read-only.
        etat: 'attente', variante: 'renommage',
        path: conversationPath,
        reponses: { ...withConversation, [renameRequest]: held },
        async reached(page) {
          const field = await renamedInRow(page);
          await field.and(page.locator('[readonly]')).waitFor();
        },
      },
      {
        etat: 'attente', variante: 'envoi',
        path: conversationPath,
        reponses: { ...withConversation, [sendRequest]: held },
        async reached(page) {
          await sent(page);
          await page.getByRole('button', { name: 'Envoi…' }).waitFor();
        },
      },
      {
        // Gaia thinks before the first word of its answer: its work indicator, and the action that stops it.
        etat: 'attente', variante: 'réflexion',
        path: conversationPath,
        reponses: { ...withHistory, [eventsRequest]: streamed([['snapshot', chat.thinkingConversation]]) },
        async reached(page) {
          await page.getByRole('button', { name: 'Arrêter' }).waitFor();
          await page.locator('.chat-generation').getByText('Gaia réfléchit…').waitFor();
        },
      },
      {
        // Gaia thinks from a condensed context: the summary, then its work indicator.
        etat: 'attente', variante: 'réflexion, contexte condensé',
        path: conversationPath,
        reponses: { ...withHistory, [eventsRequest]: streamed([['snapshot', chat.condensedThinkingConversation]]) },
        async reached(page) {
          await page.getByRole('button', { name: 'Arrêter' }).waitFor();
          await page.locator('.chat-generation').getByText('Gaia réfléchit…').waitFor();
        },
      },
      {
        // Gaia writes its answer: the start of it, its cursor, and the action that stops it.
        etat: 'attente', variante: 'réponse en cours',
        path: conversationPath,
        reponses: { ...withHistory, [eventsRequest]: streamed([['snapshot', chat.runningConversation]]) },
        async reached(page) {
          await page.getByRole('button', { name: 'Arrêter' }).waitFor();
          await page.locator('.chat-writing-cursor').waitFor();
        },
      },
      {
        // Gaia writes its answer from a condensed context: the summary above it, the start of the answer.
        etat: 'attente', variante: 'réponse en cours, contexte condensé',
        path: conversationPath,
        reponses: { ...withHistory, [eventsRequest]: streamed([['snapshot', chat.condensedRunningConversation]]) },
        async reached(page) {
          await page.getByRole('button', { name: 'Arrêter' }).waitFor();
          await page.locator('.chat-writing-cursor').waitFor();
        },
      },
      {
        etat: 'attente', variante: 'avis de crédits', session: 'administrateur',
        reponses: { ...withHistory, [acknowledgeRequest]: held },
        async reached(page) {
          await acknowledged(page);
          await page.getByRole('button', { name: 'Enregistrement…' }).waitFor();
        },
      },
      {
        etat: 'attente', variante: 'avis',
        reponses: { ...withHistory, [feedbackRequest]: held },
        async reached(page) {
          const dialog = await feedbackSent(page);
          await dialog.getByRole('button', { name: 'Envoi…' }).waitFor();
        },
      },
      {
        // No model can answer: the draft is kept.
        etat: 'erreur sous un champ', variante: 'envoi refusé',
        path: conversationPath,
        reponses: { ...withConversation, [sendRequest]: answered(503, chat.unavailable) },
        async reached(page) {
          await sent(page);
          await page.getByText('Génération indisponible. Votre brouillon est conservé.').waitFor();
        },
      },
      {
        // The espace does not confirm the stop: Gaia goes on writing, « Arrêter » stays, and the refusal shows
        // under the field.
        etat: 'erreur sous un champ', variante: 'arrêt non confirmé',
        path: conversationPath,
        reponses: {
          ...withHistory, [eventsRequest]: streamed([['snapshot', chat.runningConversation]]),
          [stopRequest]: answered(503, chat.unavailable),
        },
        async reached(page) {
          await page.locator('.chat-writing-cursor').waitFor();
          await page.getByRole('button', { name: 'Arrêter' }).click();
          await page.getByText('Arrêt non confirmé.', { exact: true }).waitFor();
          await page.getByRole('button', { name: 'Arrêter' }).waitFor();
        },
      },
      {
        etat: 'erreur sous un champ', variante: 'crédits épuisés',
        path: conversationPath,
        reponses: { ...withConversation, [creditsRequest]: answered(200, chat.exhaustedCredits) },
        async reached(page) {
          await openConversation(page);
          await page.getByText('Les crédits IA disponibles sont épuisés.').waitFor();
        },
      },
      {
        etat: 'erreur sous un champ', variante: 'catalogue indisponible',
        reponses: { ...withHistory, [modelsRequest]: answered(503, chat.unavailable) },
        async reached(page) {
          await page.getByRole('heading', { name: 'Que voulez-vous faire\u00a0?' }).waitFor();
          await page.getByText('Modèles indisponibles.').waitFor();
          await page.getByRole('button', { name: 'Réessayer' }).waitFor();
        },
      },
      {
        // The conversation is busy elsewhere: its title is not changed.
        etat: 'erreur sous un champ', variante: 'renommage refusé',
        path: conversationPath,
        reponses: { ...withConversation, [renameRequest]: answered(409, chat.busy) },
        async reached(page) {
          await renamedInRow(page);
          await page.getByRole('alert').getByText('Renommage non confirmé. Réessayez.').waitFor();
        },
      },
      {
        // The espace cannot be reached. A lapsed session would lead to the connexion screen instead.
        etat: 'erreur sous un champ', variante: 'avis de crédits', session: 'administrateur',
        reponses: { ...withHistory, [acknowledgeRequest]: answered(503, chat.unavailable) },
        async reached(page) {
          await acknowledged(page);
          await page.getByText('Impossible de marquer cette alerte comme lue. Réessayez.').waitFor();
        },
      },
      {
        etat: 'erreur sous un champ', variante: 'avis vide',
        reponses: withHistory,
        async reached(page) {
          const dialog = await feedbackDialog(page);
          await dialog.getByRole('button', { name: 'Envoyer', exact: true }).click();
          await dialog.getByRole('alert').getByText('Écrivez votre message avant d’envoyer.').waitFor();
        },
      },
      {
        // The espace cannot be reached: the text stays in the field.
        etat: 'erreur sous un champ', variante: 'avis non parti',
        reponses: { ...withHistory, [feedbackRequest]: answered(503, chat.unavailable) },
        async reached(page) {
          const dialog = await feedbackSent(page);
          await dialog.getByRole('alert').getByText('Le message n’est pas parti. Votre texte est gardé\u00a0: réessayez.').waitFor();
        },
      },
      {
        etat: 'vide', variante: 'historique',
        reponses: { ...withHistory, [threadsRequest]: answered(200, chat.noThreads) },
        async reached(page) {
          await newConversation(page);
          await page.getByText('Vos conversations apparaîtront ici.').waitFor({ state: 'attached' });
        },
      },
      {
        etat: 'vide', variante: 'aucun modèle',
        reponses: { ...withHistory, [modelsRequest]: answered(200, chat.noModel) },
        async reached(page) {
          await page.getByRole('heading', { name: 'Que voulez-vous faire\u00a0?' }).waitFor();
          await page.getByText('Aucun modèle disponible.').waitFor();
        },
      },
      {
        etat: 'vide', variante: 'recherche',
        path: '/?search=1&new=1',
        reponses: { ...withHistory, [searchRequest]: answered(200, chat.noThreads) },
        async reached(page) {
          await searched(page);
          await page.getByText('Aucune conversation trouvée.').waitFor();
        },
      },
      {
        etat: 'réussite', variante: 'conversation supprimée',
        path: conversationPath,
        reponses: { ...withConversation, [deleteRequest]: answered(204) },
        async reached(page) {
          const dialog = await deleteDialog(page);
          await dialog.getByRole('button', { name: 'Supprimer', exact: true }).click();
          // The conversation deleted, its menu went with it.
          await dialogLeft(page, dialog, null);
          await page.getByText('Conversation supprimée.').waitFor();
        },
      },
      {
        // The tick « Copier » draws (#369) would leave after two seconds, before the state is inspected: the
        // page's timers are held first. The page writes the answer to its clipboard.
        etat: 'réussite', variante: 'copié',
        path: conversationPath, reponses: withConversation,
        async reached(page) {
          await openConversation(page);
          await holdTimers(page);
          const copy = messageAction(page, 'Gaia', 'Copier');
          await copy.click();
          await copy.locator('use[href$="#coche"]').waitFor();
        },
      },
      {
        etat: 'réussite', variante: 'avis envoyé',
        reponses: { ...withHistory, [feedbackRequest]: answered(204) },
        async reached(page) {
          let dialog = await feedbackDialog(page);
          // What opened the menu of the account the fenêtre was asked from: the line of the account or, on a
          // phone, « Navigation ».
          const opener = await feedbackOpener(page);
          // Closed by « Annuler », then by Escape, the window leaves and gives the focus back to what opened it;
          // opened a third time, it sends.
          await dialog.getByRole('button', { name: 'Annuler', exact: true }).click();
          await dialogLeft(page, dialog, opener);
          dialog = await feedbackDialog(page);
          await page.keyboard.press('Escape');
          await dialogLeft(page, dialog, opener);
          dialog = await feedbackDialog(page);
          await feedbackSent(page, dialog);
          await dialogLeft(page, dialog, opener);
          await page.getByText('Merci, votre message est envoyé.').waitFor();
        },
      },
      { etat: 'dialogue ouvert', variante: 'supprimer la conversation', path: conversationPath, reponses: withConversation, reached: deleteDialog },
      { etat: 'dialogue ouvert', variante: 'avis', reponses: withHistory, async reached(page) { await feedbackDialog(page); } },
      {
        etat: 'dialogue ouvert', variante: 'supprimer toutes les conversations',
        reponses: withHistory,
        async reached(page) {
          await newConversation(page);
          await openNavigation(page);
          await page.getByRole('button', { name: 'Supprimer toutes les conversations' }).click();
          await page.getByRole('dialog').getByRole('heading', { name: 'Supprimer toutes les conversations\u00a0?' }).waitFor();
        },
      },
      {
        etat: 'menu ouvert', variante: 'actions de la conversation',
        path: conversationPath, reponses: withConversation,
        async reached(page) { await conversationMenu(page); },
      },
      {
        etat: 'menu ouvert', variante: 'choix du modèle',
        reponses: withHistory,
        async reached(page) {
          await newConversation(page);
          await page.locator('.chat-model-trigger').click();
          await page.getByRole('listbox').getByRole('option', { name: new RegExp(chat.catalogue.models[1].name) }).waitFor();
        },
      },
      { etat: 'menu ouvert', variante: 'compte', reponses: withHistory, reached: accountMenu(newConversation) },
      {
        // On a phone, « Navigation » opens the bar as a drawer that pushes the page (#348): the brand, the
        // commands, the history and the line of the account, beside what is left of the page under its veil.
        etat: 'menu ouvert', variante: 'tiroir ouvert', largeurs: [390],
        path: conversationPath, reponses: withConversation,
        async reached(page) {
          await openConversation(page);
          await openNavigation(page);
          await page.getByRole('dialog', { name: 'Navigation', exact: true }).getByRole('button', { name: /^Compte : / }).waitFor();
        },
      },
      {
        // « Se déconnecter » pressed: the menu stays open, its entry waits with the ring and answers no more.
        etat: 'attente', variante: 'déconnexion', largeurs: [1366],
        reponses: { ...withHistory, [signOutRequest]: held },
        async reached(page) {
          await newConversation(page);
          const menu = await openAccountMenu(page);
          await menu.getByRole('menuitem', { name: 'Se déconnecter' }).click();
          await menu.getByRole('menuitem', { name: 'Déconnexion…' }).waitFor();
        },
      },
      {
        // The espace does not confirm: the entry is « Se déconnecter » again in the menu still open, and the
        // notification comes down.
        etat: 'erreur sous un champ', variante: 'déconnexion non confirmée', largeurs: [1366],
        reponses: { ...withHistory, [signOutRequest]: answered(503, chat.unavailable) },
        async reached(page) {
          await newConversation(page);
          const menu = await openAccountMenu(page);
          await menu.getByRole('menuitem', { name: 'Se déconnecter' }).click();
          await page.getByRole('alertdialog').getByText('Déconnexion non confirmée').waitFor();
          await page.getByText('Réessayez dans un instant.').waitFor();
          await menu.getByRole('menuitem', { name: 'Se déconnecter' }).waitFor();
        },
      },
      // The sidebar folded into its rail (#333), which exists on a laptop only.
      { etat: 'repos', variante: 'barre repliée', path: conversationPath, reponses: withConversation, largeurs: [1366], reached: folded(openConversation) },
      {
        // The loupe of the rail in relief: the page « Recherche », its field in the page.
        etat: 'repos', variante: 'recherche depuis la bande', largeurs: [1366],
        path: conversationPath,
        reponses: { ...withConversation, [searchRequest]: answered(200, () => chat.searchResults()) },
        async reached(page) {
          await folded(openConversation)(page);
          await page.getByRole('button', { name: 'Rechercher', exact: true }).click();
          await searched(page);
          await page.locator('.chat-results-list mark').filter({ hasText: chat.searchQuery }).first().waitFor();
        },
      },
      {
        // The pointer on a command of the rail: its tooltip, on the right of the rail.
        etat: 'repos', variante: 'infobulle de la bande', largeurs: [1366],
        path: conversationPath, reponses: withConversation, survol: true,
        async reached(page) {
          await folded(openConversation)(page);
          // As for the tooltip of an answer: the pointer has moved in the page before it enters the command.
          await page.mouse.move(1, 1);
          await page.getByRole('button', { name: 'Rechercher', exact: true }).hover();
          await page.getByRole('tooltip').filter({ hasText: 'Rechercher' }).waitFor();
        },
      },
      {
        // The initials of the rail open the same menu of the account on its right: the address, the credits
        // consumed, then its entries.
        etat: 'menu ouvert', variante: 'compte depuis la bande', largeurs: [1366],
        path: conversationPath, reponses: withConversation,
        async reached(page) {
          await folded(openConversation)(page);
          await openAccountMenu(page);
        },
      },
    ],
    exclus: {
      // An interface of the chat that no longer knows the session sends the page to /connexion?session=expiree
      // (apps/web/lib/session-fetch.ts). The robot's session stays valid for the server, which would send it
      // back to the chat: the screen it leads to is shown on its own.
      'accès retiré': 'une session expirée ramène à l’écran de connexion, vérifiée dans son état « accès retiré, session expirée ».',
    },
  },
  {
    nom: 'réglages',
    path: '/reglages',
    session: 'membre',
    etats: [
      {
        etat: 'repos',
        reponses: { [googleToolsRequest]: answered(200, googleToolsDisconnected) },
        async reached(page) {
          await settingsShown(page, 'Pas connecté. Gaia ne peut pas accéder à vos outils Google.');
          await page.getByRole('button', { name: 'Connecter' }).waitFor();
        },
      },
      {
        // The rail of the Réglages (#333), which exists on a laptop only: « Espace de travail » above the initials.
        etat: 'repos', variante: 'barre repliée', largeurs: [1366],
        reponses: { [googleToolsRequest]: answered(200, googleToolsDisconnected) },
        reached: folded(async (page) => {
          await settingsShown(page, 'Pas connecté. Gaia ne peut pas accéder à vos outils Google.');
          await page.getByRole('button', { name: 'Connecter' }).waitFor();
        }),
      },
      {
        etat: 'repos', variante: 'connecté',
        reponses: { [googleToolsRequest]: answered(200, googleToolsConnected) },
        async reached(page) {
          await settingsShown(page, `Connecté\u00a0: ${googleToolsConnected.accountEmail}`);
          await page.getByRole('button', { name: 'Déconnecter' }).waitFor();
        },
      },
      {
        etat: 'repos', variante: 'à réautoriser',
        reponses: { [googleToolsRequest]: answered(200, googleToolsReauth) },
        async reached(page) {
          await settingsShown(page, 'Les droits nécessaires ont changé ou l’autorisation a expiré.');
          await page.getByRole('button', { name: 'Réautoriser' }).waitFor();
        },
      },
      {
        etat: 'repos', variante: 'aucun outil activé',
        reponses: { [googleToolsRequest]: answered(200, googleToolsDisabled) },
        async reached(page) {
          await settingsShown(page, 'Aucun outil Google n’est activé pour cet espace.');
        },
      },
      {
        etat: 'chargement',
        reponses: { [googleToolsRequest]: held },
        async reached(page) {
          await page.getByRole('heading', { name: 'Réglages', level: 1 }).waitFor();
          await page.locator('.tenant-settings-skeleton .gaia-skeleton').first().waitFor();
        },
      },
      {
        etat: 'attente',
        reponses: { [googleToolsRequest]: answered(200, googleToolsDisconnected), [googleToolsStartRequest]: held },
        async reached(page) {
          await settingsShown(page, 'Pas connecté. Gaia ne peut pas accéder à vos outils Google.');
          await page.getByRole('button', { name: 'Connecter' }).click();
          await page.getByRole('button', { name: 'Connexion…' }).waitFor();
        },
      },
      {
        etat: 'erreur sous un champ', variante: 'mauvais compte',
        path: '/reglages?google_tools=wrong_account',
        reponses: { [googleToolsRequest]: answered(200, googleToolsWrongAccount) },
        async reached(page) {
          await settingsShown(page, 'Ce n’est pas le bon compte.');
          await page.getByRole('alert').getByText(googleToolsWrongAccount.loginEmail).waitFor();
        },
      },
      {
        etat: 'erreur sous un champ', variante: 'échec de connexion',
        path: '/reglages?google_tools=failed',
        reponses: { [googleToolsRequest]: answered(200, googleToolsDisconnected) },
        async reached(page) {
          await settingsShown(page, 'La connexion du compte Google n’a pas abouti. Réessayez.');
        },
      },
      {
        etat: 'erreur sous un champ', variante: 'lecture impossible',
        reponses: { [googleToolsRequest]: answered(503, { error: 'unavailable' }) },
        async reached(page) {
          await page.getByRole('heading', { name: 'Réglages', level: 1 }).waitFor();
          await page.getByText('Impossible de charger vos connexions.').waitFor();
          await page.getByRole('button', { name: 'Réessayer' }).waitFor();
        },
      },
      {
        etat: 'réussite', variante: 'compte connecté',
        path: '/reglages?google_tools=connected',
        reponses: { [googleToolsRequest]: answered(200, googleToolsConnected) },
        async reached(page) {
          await settingsShown(page, `Connecté\u00a0: ${googleToolsConnected.accountEmail}`);
          await page.getByText('Compte Google connecté.').waitFor();
        },
      },
      {
        // The menu of the account (#347), from the line of the account at the foot of the bar; on a phone, in
        // the drawer behind « Navigation » (#348).
        etat: 'menu ouvert', variante: 'compte',
        reponses: { [googleToolsRequest]: answered(200, googleToolsConnected) },
        async reached(page) {
          await settingsShown(page, `Connecté\u00a0: ${googleToolsConnected.accountEmail}`);
          await openAccountMenu(page);
        },
      },
      {
        etat: 'dialogue ouvert', variante: 'déconnecter',
        reponses: { [googleToolsRequest]: answered(200, googleToolsConnected) },
        async reached(page) {
          await settingsShown(page, `Connecté\u00a0: ${googleToolsConnected.accountEmail}`);
          await page.getByRole('button', { name: 'Déconnecter' }).click();
          const dialog = page.getByRole('dialog');
          await dialog.getByRole('heading', { name: 'Déconnecter ce compte Google\u00a0?' }).waitFor();
          await dialog.getByRole('button', { name: 'Annuler' }).and(page.locator(':focus')).waitFor();
        },
      },
    ],
    exclus: {
      vide: 'Une ligne fixe de connexion Google, aucune liste.',
      // Like the chat's, the interfaces of the réglages send a lapsed session to /connexion?session=expiree (#249).
      'accès retiré': 'une session expirée ramène à l’écran de connexion, vérifiée dans son état « accès retiré, session expirée ».',
    },
  },
  {
    // An address no page answers (app/not-found.tsx), shown like « Espace indisponible » (#280).
    nom: 'page introuvable',
    path: '/adresse-inconnue',
    statut: 404,
    etats: [
      {
        etat: 'repos',
        async reached(page) {
          await page.getByRole('heading', { name: 'Page introuvable', level: 1 }).waitFor();
          await page.getByRole('link', { name: 'Retour au chat' }).waitFor();
        },
      },
    ],
    exclus: {
      chargement: 'l’écran arrive complet du serveur : le navigateur n’attend aucune réponse pour l’afficher.',
      attente: 'rien ne s’y enregistre : un lien ramène au chat.',
      'erreur sous un champ': 'aucun champ ne s’y remplit.',
      vide: 'aucune liste ne s’y affiche.',
      réussite: 'aucune action ne s’y fait.',
      'accès retiré': 'l’écran ne lit aucune session : il est le même pour tous.',
      'dialogue ouvert': noDialog,
      'menu ouvert': noMenu,
    },
  },
];
