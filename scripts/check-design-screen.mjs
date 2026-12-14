// Rendered design check: reports the elements of the application's screens that drift from their component
// entries in DESIGN.md, the interactive elements no entry describes, what stays nuit under a client's
// apparence, what can no longer be read or told apart under it, a logo that does not fit its bar, and the
// entries and selector exceptions no screen shows. It starts the application in one
// disposable espace d'entreprise (Docker is needed), prepares it once through its normal interfaces (and its
// database, for the one thing none prepares: an unread credit alert), and opens every screen of
// check-design/screens.mjs in each of its states, under five fictitious apparences de
// l'espace, and under Gaia par défaut a second time with forced colours, where it only checks the borders of
// buttons and fields. It also opens the console fournisseur of this checkout, started with a disposable state
// (disposable-console.mjs), on every screen of check-design/console-screens.mjs in each of its states, under
// Gaia's theme only, which is the console's: with and without forced colours, in the passes of Gaia par
// défaut. It saves a screenshot of every screen it renders, in captures/design-ecran/.
// With --shard=n/m, it renders only part n of m of the passes (see shardOf in check-design/screens.mjs).
// With --concurrency=<n>, it inspects up to n independent screens in parallel in the same browser.
// With --json=<file>, it also writes its findings to that file, one object per finding, for a program to
// read: see `record`.
// Usage: pnpm check:design:screen [--strict] [--shard=n/m] [--concurrency=<n>] [--json=<file>] [--console] [--ecran=<name>]
import { randomBytes } from 'node:crypto';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { answerRequests } from './check-design/answers.mjs';
import { apparenceFailure, apparences, consoleFailure, gaiaParDefaut, logoOrigin, logoResponse, shownApparence } from './check-design/apparences.mjs';
import { creditAlerts, creditAlertsStatement } from './check-design/chat.mjs';
import { consoleReaders, consoleScreens, consoleSessions } from './check-design/console-screens.mjs';
import { DesignError, readHeader } from './check-design/design.mjs';
import { atRest, capturePage, screenCheck } from './check-design/page.mjs';
import { readOptions, report, stop } from './check-design/report.mjs';
import { concurrencyOf, runTasks } from './check-design/runner.mjs';
import { captureName, coverageOf, notReached, planOf, ScreenListError, screens, selectScreens, shardOf, stateLabel, viewports } from './check-design/screens.mjs';
import { startDisposableConsoles, withDisposableRun } from './disposable-console.mjs';
import { withDisposableTenant } from './disposable-tenant.mjs';
import { launchPreviewBrowser } from './preview-browser.mjs';
import { parseInvitation } from './preview-fixtures/invitation.mjs';

const name = 'Vérification du design à l’écran';

// The screenshots of the last run, one per screen, state, apparence and width. CI uploads this directory.
const captures = fileURLToPath(new URL('../captures/design-ecran/', import.meta.url));

// A pass over the screens, as findings and screenshots name it: an apparence, with forced colours or not.
const passLabel = ({ apparence, forcedColours }) => (forcedColours ? `${apparence.nom}, couleurs forcées` : apparence.nom);

const captureOf = (render, pass, viewport) =>
  join(captures, captureName(render, { apparence: pass.apparence.nom, couleursForcees: pass.forcedColours }, viewport.width));

// Two image pixels per CSS pixel, as on the screens the captures are looked at: at one, they show blurred.
// The rules measure in CSS pixels, whatever the density.
const deviceScaleFactor = 2;

// The espace offers Google sign-in, as most will: its button is on the connexion screen. Nothing is signed
// in with Google, so this broker, which does not exist, is never contacted.
const googleLoginBrokerOrigin = 'https://google-login.invalid';

// Calls an interface of the espace from its own origin, with the page's session, or with the given
// authorization.
async function call(page, method, path, { body, authorization } = {}) {
  return page.evaluate(async ({ method, path, body, authorization }) => {
    const response = await fetch(path, {
      method, redirect: 'error', signal: AbortSignal.timeout(30_000),
      headers: { 'Content-Type': 'application/json', ...(authorization && { Authorization: authorization }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: response.ok ? await response.json().catch(() => null) : null };
  }, { method, path, body, authorization });
}

// Calls the provisioning interface of the espace from its own origin, as the console fournisseur does.
const provisioning = (page, { provisionSecret }, method, path, body) =>
  call(page, method, path, { body, authorization: `Bearer ${provisionSecret}` });

// The answer of an interface that must succeed; otherwise, what failed.
async function succeed(what, request) {
  const { status, body } = await request;
  if (status < 200 || status > 299) throw Error(`${what} (HTTP ${status}).`);
  return body;
}

// Enables Google sign-in in the disposable espace d'entreprise, through the setting the console fournisseur
// changes.
async function enableGoogleLogin(page, tenant) {
  const current = await provisioning(page, tenant, 'GET', '/api/auth/google/setting');
  if (current.status !== 200 || typeof current.body?.google !== 'boolean') {
    throw Error(`la connexion Google n’a pas pu être lue (/api/auth/google/setting : HTTP ${current.status}).`);
  }
  if (current.body.google) return;
  const { status } = await provisioning(page, tenant, 'POST', '/api/auth/google/setting', { google: true, revision: current.body.revision });
  if (status !== 200) throw Error(`la connexion Google n’a pas pu être activée (/api/auth/google/setting : HTTP ${status}).`);
}

// Turns on « Recueillir les avis » in the disposable espace d'entreprise, through the setting the console
// fournisseur changes: the application then shows « Donner votre avis ».
async function collectFeedback(page, tenant) {
  const { status, body } = await provisioning(page, tenant, 'PUT', '/api/feedback/setting', { enabled: true });
  if (status !== 200 || body?.enabled !== true) throw Error(`le recueil des avis n’a pas pu être allumé (/api/feedback/setting : HTTP ${status}).`);
}

// The apparence as the espace stores it.
const brandingOf = (apparence) => ({ name: apparence.entreprise, logoUrl: apparence.logo?.url ?? '', color: apparence.couleurPrimaire });

// Signs in at the espace, in the context of this page, which then keeps the session.
const signIn = (page, email, password) => succeed(`${email} n’a pas pu se connecter (POST /api/auth/sign-in/email)`,
  call(page, 'POST', '/api/auth/sign-in/email', { body: { email, password } }));

// Invites someone as the administrateur, and accepts the invitation with this password. No email is sent:
// the administrateur passes the link on.
async function admit(page, tenant, email, password) {
  const { invitationUrl } = await succeed(`${email} n’a pas pu être invité (POST /api/admin/invitations)`, call(page,
    'POST', '/api/admin/invitations', { body: { email, role: 'member', designer: false } }));
  const { token } = parseInvitation(invitationUrl, tenant.origin);
  await succeed(`${email} n’a pas pu accepter son invitation (POST /api/invitations/accept)`,
    call(page, 'POST', '/api/invitations/accept', { body: { token, password } }));
}

// Prepares the espace d'entreprise the screens are shown with, once, through its normal interfaces, as the
// isolated previews do: what screens.mjs describes as `espace`. `page` is on the espace, in a context of its
// own, which keeps the administrateur's session; `member`, in another, keeps the member's.
async function prepare(page, member, tenant) {
  const email = 'admin@example.test';
  const password = randomBytes(24).toString('base64url');
  // With Gaia's apparence: a fresh espace has no apparence yet.
  const { invitationUrl } = await succeed('l’espace n’a pas pu être provisionné (POST /api/provision)',
    provisioning(page, tenant, 'POST', '/api/provision', { ...brandingOf(gaiaParDefaut), email }));
  const { token } = parseInvitation(invitationUrl, tenant.origin);
  await succeed('l’administrateur n’a pas pu accepter son invitation (POST /api/invitations/accept)',
    call(page, 'POST', '/api/invitations/accept', { body: { token, password } }));
  await signIn(page, email, password);
  await enableGoogleLogin(page, tenant);
  await collectFeedback(page, tenant);

  // A member, who uses the chat.
  const memberEmail = 'lea@example.test';
  const memberPassword = randomBytes(24).toString('base64url');
  await admit(page, tenant, memberEmail, memberPassword);
  await signIn(member, memberEmail, memberPassword);

  // A credit cycle under way, from today, in which the administrateur has a limit and the member has none.
  const day = 24 * 3600 * 1000;
  const date = (time) => new Date(time).toISOString().slice(0, 10);
  await succeed('le cycle de crédits n’a pas pu être ouvert (POST /api/credits/initialize)', provisioning(page, tenant,
    'POST', '/api/credits/initialize', { startsOn: date(Date.now()), endsOn: date(Date.now() + 30 * day), envelope: 1000 }));
  const credits = await succeed('les crédits n’ont pas pu être lus (GET /api/admin/credits)', call(page, 'GET', '/api/admin/credits'));
  const configuredLimits = { [email]: 400 };
  const limits = credits.members.filter((person) => person.email in configuredLimits)
    .map((person) => ({ memberId: person.id, previousLimit: person.limit, limit: configuredLimits[person.email] }));
  await succeed('les limites n’ont pas pu être réglées (PUT /api/admin/credits/limits)', call(page,
    'PUT', '/api/admin/credits/limits', { body: { cycleId: credits.cycle.id, limits } }));

  // The 80 % alerts of the administrateur, their own and the company's, unread. Only credits really spent by a
  // model bring one, and a disposable espace has no model: they are written in the database, which no
  // interface does otherwise.
  const administrateur = credits.members.find((person) => person.email === email);
  await tenant.database(creditAlertsStatement, { ...creditAlerts, cycle: credits.cycle.id, subject: administrateur.id });

  // A pending invitation, the one the invitation screen opens.
  const invitation = await succeed('l’invitation n’a pas pu être créée (POST /api/admin/invitations)', call(page,
    'POST', '/api/admin/invitations', { body: { email: 'ada@example.test', role: 'member', designer: true } }));
  const { url } = parseInvitation(invitation.invitationUrl, tenant.origin);
  const parsed = new URL(url);

  // What the administration interfaces answer for this espace, which no state changes.
  const donnees = {};
  for (const section of ['users', 'credits', 'journal']) {
    donnees[section] = await succeed(`l’administration n’a pas pu être lue (GET /api/admin/${section})`,
      call(page, 'GET', `/api/admin/${section}`));
  }
  return {
    sessions: { administrateur: await page.context().storageState(), membre: await member.context().storageState() },
    invitation: { url, path: `${parsed.pathname}${parsed.hash}`, expiresAt: invitation.expiresAt },
    donnees,
  };
}

// Gives the espace an apparence through the branding interface the console fournisseur uses.
async function setApparence(page, tenant, apparence) {
  const { status } = await provisioning(page, tenant, 'PATCH', '/api/branding', brandingOf(apparence));
  if (status !== 200) throw Error(`l’apparence « ${apparence.nom} » n’a pas pu être réglée (/api/branding : HTTP ${status}).`);
}

// The requests to the espace that change nothing, though they are not GET: reading an invitation.
const readers = ['/api/invitations/preview'];

// A browser context in which nothing leaves the machine: the logos are served here, at their fictitious
// address, and any other request outside the application at `origin` is refused, and recorded in `escaped`.
// With `readOnly`, a request that could change the application is refused too, but for its `readers`, and
// recorded in `writes`: a state that the browser does not answer for must leave it as it was prepared.
async function isolatedContext(browser, { origin }, options, { readOnly = false, readers: reading = readers } = {}) {
  const context = await browser.newContext(options);
  const escaped = [];
  const writes = [];
  await context.route('**/*', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin) {
      if (!readOnly || ['GET', 'HEAD'].includes(request.method()) || reading.includes(url.pathname)) return route.continue();
      writes.push(`${request.method()} ${url.pathname}`);
      return route.abort('blockedbyclient');
    }
    if (url.origin === logoOrigin) return route.fulfill(logoResponse(url.href));
    escaped.push(url.href);
    return route.abort('blockedbyclient');
  });
  return { context, escaped, writes };
}

// Opens a screen in one state at one width, in one pass, and returns its findings. `site` is the application
// the screen belongs to: its origin, the sessions it is shown in, the data its answers are made from, its
// readers, the options of its browser contexts, what its fictitious espaces answer (the console's), why a
// screen does not show its apparence (`failure`), and the file that lists its screens (`screensFile`, which a
// state not reached names). A screen or a state that cannot be reached, a screen that does not show its apparence, that
// requests something outside the machine or that tries to change the application is an error: it must never
// pass as « no finding ».
async function inspectScreen(browser, site, check, render, pass, viewport, { signal } = {}) {
  signal?.throwIfAborted();
  const { origin, donnees } = site;
  const { apparence, forcedColours } = pass;
  const { context, escaped, writes } = await isolatedContext(browser, site,
    { viewport, deviceScaleFactor, storageState: render.session ? site.sessions[render.session] : undefined, ...site.contextOptions },
    { readOnly: true, readers: site.readers });
  const closeOnAbort = () => { void context.close().catch(() => {}); };
  signal?.addEventListener('abort', closeOnAbort, { once: true });
  try {
    signal?.throwIfAborted();
    site.espacesFictifs?.answer(render.espaceFictif);
    const page = await context.newPage();
    page.setDefaultTimeout(30_000);
    if (forcedColours) await page.emulateMedia({ forcedColors: 'active' });
    const answers = await answerRequests(page, render.reponses, donnees);
    const path = typeof render.path === 'function' ? render.path(donnees) : render.path;
    const response = await page.goto(`${origin}${path}`);
    if (!response?.ok()) throw Error(`l’écran ne répond pas (HTTP ${response?.status() ?? 'inconnu'}).`);
    // The whole page, as it is inspected or as it stands when it fails, so that it shows what went wrong.
    const capture = () => capturePage(page, captureOf(render, pass, viewport), { forcedColours });
    try {
      await render.reached(page);
      // A state the browser answers for is reached only once the page has asked.
      const notMade = await answers.notMade();
      if (notMade.length) throw Error(`la page n’a pas fait la requête ${notMade.join(', ')}.`);
    } catch (error) {
      signal?.throwIfAborted();
      // A page that cannot even be captured must not hide why the state was not reached.
      await capture().catch(() => {});
      throw notReached(render, error, site.screensFile);
    }
    await atRest(page, { survol: render.survol });
    const shown = await shownApparence(page);
    // Fonts and logo loaded, before the apparence can fail the screen.
    await capture();
    // A refused request can explain an apparence not shown: it is said first.
    const nothingLeft = () => {
      if (escaped.length) throw Error(`l’écran a demandé des adresses hors de la machine, refusées : ${[...new Set(escaped)].join(', ')}.`);
      if (writes.length) throw Error(`l’écran a voulu modifier l’espace, refusé : ${[...new Set(writes)].join(', ')}.`);
    };
    nothingLeft();
    const failure = site.failure(shown, apparence);
    if (failure) throw Error(failure);
    const findings = await check.inspect(page, apparence, { forcedColours });
    nothingLeft();
    // An element without an entry is named in the message.
    return findings.map(({ component, element, rule, message, selector, property, found, expected, box }) => ({
      where: `${render.ecran} (${stateLabel(render)}, ${passLabel(pass)}, ${viewport.width} px) ${component ?? 'sans fiche'}`, rule, message,
      ecran: render.ecran, etat: render.etat, variante: render.variante ?? null, apparence: apparence.nom, couleursForcees: forcedColours,
      largeur: viewport.width, component: component ?? null, element: element ?? null, selector, property, found, expected, box,
    }));
  } finally {
    signal?.removeEventListener('abort', closeOnAbort);
    site.espacesFictifs?.answer();
    await context.close().catch((error) => { if (!signal?.aborted) throw error; });
  }
}

const usage = 'pnpm check:design:screen [--strict] [--shard=n/m] [--concurrency=<n>] [--json=<fichier>] [--console] [--ecran=<nom>]';
const { strict, given, values, repeated, operands } = readOptions(
  name,
  usage,
  process.argv.slice(2),
  ['shard', 'concurrency', 'json'],
  ['strict', 'console'],
  ['ecran'],
);
if (operands.length) stop(name, `argument inattendu ${operands.join(', ')}. Usage : ${usage}`);
if (values.json === '') stop(name, `--json sans fichier. Usage : ${usage}`);

// A finding as --json writes it: its rule; on a screen, the screen, its state and variant, the apparence,
// whether colours are forced, the width, the component entry (null for an element without one) and the
// element, with, when the rule gives them, the selector of the entry, what is compared (`property`), the
// value found, the value expected and the box of the element in the screenshot, in pixels of the page (`box`:
// x, y, width, height); on a line of DESIGN.md, the file, the line and the component entry or the selector
// of the exception; and the message, in French. What does not apply is null.
const record = ({ rule, ecran = null, etat = null, variante = null, apparence = null, couleursForcees = null, largeur = null,
  component = null, element = null, selector = null, property = null, found = null, expected = null, box = null, file = null, line = null, message }) =>
  ({ rule, ecran, etat, variante, apparence, couleursForcees, largeur, component, element, selector, property, found, expected, box, file, line, message });

// An unreadable design or list of screens stops the check before anything is started.
let check, plan, consolePlan, shard, selection, concurrency;
try {
  concurrency = concurrencyOf(values.concurrency);
  check = screenCheck(readHeader(fileURLToPath(new URL('../', import.meta.url))));
  plan = planOf(screens);
  consolePlan = planOf(consoleScreens, { sessions: consoleSessions });
  shard = shardOf(values.shard);
  selection = selectScreens({
    screens,
    consoleScreens,
    ecran: repeated.ecran,
    consoleOnly: given.console,
    shard,
  });
} catch (error) {
  if (error instanceof DesignError || error instanceof ScreenListError) stop(name, error.message);
  throw error;
}

const selectedAppNames = new Set(selection.appScreens.map(({ nom }) => nom));
const selectedConsoleNames = new Set(selection.consoleScreens.map(({ nom }) => nom));
const appPlan = plan.filter(({ ecran }) => selectedAppNames.has(ecran));
const selectedConsolePlan = consolePlan.filter(({ ecran }) => selectedConsoleNames.has(ecran));

// Screenshots of an earlier run would pass for this one's.
rmSync(captures, { recursive: true, force: true });
mkdirSync(captures, { recursive: true });

// The page writes to its clipboard, as the member copies Gaia's answer and the fournisseur an invitation link.
const contextOptions = { permissions: ['clipboard-read', 'clipboard-write'] };

async function startConsoles(run) {
  const started = await startDisposableConsoles(run);
  const consoleSite = ({ origin, session }) => ({
    origin, sessions: { fournisseur: session }, donnees: {}, readers: consoleReaders, failure: consoleFailure,
    screensFile: 'scripts/check-design/console-screens.mjs', espacesFictifs: started.espaces, contextOptions,
  });
  return { remplie: consoleSite(started.remplie), vide: consoleSite(started.vide) };
}

// Every state of a plan at each width, in one pass, each on the site `siteOf` gives for it.
async function inspectPlan(browser, run, list, siteOf, pass) {
  const tasks = list.flatMap((render) =>
    viewports
      .filter(({ width }) => render.largeurs.includes(width))
      .map((viewport) => ({
        render,
        viewport,
        serial: Object.keys(render.espaceFictif ?? {}).length > 0,
        label: `écran ${render.ecran}, ${stateLabel(render)}, ${passLabel(pass)}, ${viewport.width} px`,
      })));
  run.stage(passLabel(pass));
  return runTasks(tasks, (task, signal) =>
    inspectScreen(browser, siteOf(task.render), check, task.render, pass, task.viewport, { signal }),
  { concurrency, signal: run.signal });
}

let findings;
if (selection.needsTenant) {
  try {
    findings = await withDisposableTenant(async (tenant) => {
      tenant.stage('navigateur');
      const browser = await launchPreviewBrowser({ args: tenant.browserArgs, signal: tenant.signal });
      tenant.onCleanup('navigateur', () => browser.close());
      // The page that talks to the espace's interfaces, from its own origin, as the console fournisseur does,
      // and as the administrateur d'entreprise.
      const { context } = await isolatedContext(browser, tenant);
      tenant.onCleanup('page d’administration', () => context.close());
      const admin = await context.newPage();
      // The member's, in a context of its own: a session is a cookie of the context.
      const { context: memberContext } = await isolatedContext(browser, tenant);
      tenant.onCleanup('page du membre', () => memberContext.close());
      const member = await memberContext.newPage();
      tenant.stage('préparation de l’espace');
      for (const page of [admin, member]) {
        if (!(await page.goto(`${tenant.origin}/connexion`))?.ok()) throw Error('l’application ne répond pas.');
      }
      const espace = await prepare(admin, member, tenant);
      const site = {
        origin: tenant.origin, sessions: espace.sessions, donnees: espace, readers, failure: apparenceFailure,
        screensFile: 'scripts/check-design/screens.mjs', contextOptions,
      };
      // The console fournisseur, only when selected console screens run under Gaia par défaut.
      const consoles = selection.needsConsole ? await startConsoles(tenant) : undefined;
      const found = [];
      for (const apparence of apparences) {
        const own = shard.passes.filter((pass) => pass.apparence === apparence);
        if (!own.length) continue;
        const appOwn = own.filter((pass) => selection.appPasses.includes(pass));
        const consoleOwn = own.filter((pass) => selection.consolePasses.includes(pass));
        if (!appOwn.length && !consoleOwn.length) continue;
        tenant.signal.throwIfAborted();
        tenant.stage(`apparence ${apparence.nom}`);
        await setApparence(admin, tenant, apparence);
        for (const pass of own) {
          if (appOwn.includes(pass)) found.push(...await inspectPlan(browser, tenant, appPlan, () => site, pass));
          if (consoleOwn.includes(pass)) found.push(...await inspectPlan(browser, tenant, selectedConsolePlan, (render) => consoles[render.inventaire ?? 'remplie'], pass));
        }
      }
      return found;
    }, { googleLoginBrokerOrigin });
  } catch (error) {
    // Nothing was started: Docker is missing, or is not local.
    console.error(`${name} impossible : l’espace jetable n’a pas pu démarrer (${error.message}). Docker est nécessaire, comme pour les aperçus isolés.`);
    process.exitCode = 1;
  }
} else {
  findings = await withDisposableRun(async (run) => {
    run.stage('navigateur');
    const browser = await launchPreviewBrowser({ signal: run.signal });
    run.onCleanup('navigateur', () => browser.close());
    const consoles = await startConsoles(run);
    const found = [];
    for (const pass of selection.consolePasses) {
      found.push(...await inspectPlan(browser, run, selectedConsolePlan, (render) => consoles[render.inventaire ?? 'remplie'], pass));
    }
    return found;
  });
}
// After a failure or an interruption, the exit status is already set and nothing is reported.
if (findings) {
  // What no screen showed concerns DESIGN.md, on the line that names it. Only the first part sees every
  // screen under Gaia par défaut: it alone says it, once, and never on a filtered run.
  const { findings: coverage, planned } = shard.first && !selection.filtered ? check.finish() : { findings: [], planned: [] };
  const unseen = coverage.map((finding) => ({ where: `${finding.file}:${finding.line}`, ...finding }));
  const scopeLabel = selection.filtered ? `${shard.label} (${selection.filterSummary})` : shard.label;
  report(`${name}${scopeLabel}`, [...findings, ...unseen], { strict, title: 'Design à l’écran' });
  if (values.json) writeFileSync(values.json, `${JSON.stringify([...findings, ...unseen].map(record), null, 2)}\n`);
  if (selection.filtered) console.log(`Filtre actif : ${selection.filterSummary} (couverture globale de DESIGN.md désactivée).`);
  if (planned.length) console.log(`Fiches prévues, sur aucun écran (pour information) : ${planned.join(', ')}.`);
  if (selection.appScreens.length && selection.appPasses.length) {
    console.log(`\nÉcrans et états vérifiés${shard.label}, sous ${selection.appPasses.map(passLabel).join(' ; ')} :\n${coverageOf(selection.appScreens).join('\n')}`);
  }
  if (selection.consoleScreens.length && selection.consolePasses.length) {
    console.log(`\nÉcrans de la console fournisseur vérifiés${shard.label}, sous ${selection.consolePasses.map(passLabel).join(' ; ')} :\n${coverageOf(selection.consoleScreens).join('\n')}`);
  }
}
// The findings may be written beside them, with --json.
const saved = readdirSync(captures).filter((name) => name.endsWith('.png')).length;
if (saved) console.log(`Captures d’écran (${saved}) : ${captures}`);
