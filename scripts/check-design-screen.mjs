// Rendered design check: reports the elements of the application's screens that drift from their component
// entries in DESIGN.md, the interactive elements no entry describes, what stays nuit under a client's
// apparence, what can no longer be read or told apart under it, a logo that does not fit its bar, and the
// entries and selector exceptions no screen shows. It starts the application in one
// disposable espace d'entreprise (Docker is needed), prepares it once through its normal interfaces (and its
// database, for the one thing none prepares: an unread credit alert), and opens every screen of
// check-design/screens.mjs in each of its states, under five fictitious apparences de
// l'espace, and under Gaia par défaut a second time with forced colours, where it only checks the borders of
// buttons and fields. It saves a screenshot of every screen it renders, in captures/design-ecran/.
// With --shard=n/m, it renders only part n of m of the passes (see shardOf in check-design/screens.mjs).
// Usage: pnpm check:design:screen [--strict] [--shard=n/m]
import { randomBytes } from 'node:crypto';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { answerRequests } from './check-design/answers.mjs';
import { apparences, gaiaParDefaut, logoOrigin, logoResponse } from './check-design/apparences.mjs';
import { creditAlertId } from './check-design/chat.mjs';
import { DesignError, readHeader } from './check-design/design.mjs';
import { screenCheck } from './check-design/page.mjs';
import { readOptions, report, stop } from './check-design/report.mjs';
import { coverageOf, planOf, ScreenListError, screens, shardOf, stateLabel } from './check-design/screens.mjs';
import { withDisposableTenant } from './disposable-tenant.mjs';
import { launchPreviewBrowser } from './preview-browser.mjs';
import { parseInvitation } from './preview-fixtures/invitation.mjs';

const name = 'Vérification du design à l’écran';

// The screenshots of the last run, one per screen, state, apparence and width. CI uploads this directory.
const captures = fileURLToPath(new URL('../captures/design-ecran/', import.meta.url));

// A pass over the screens, as findings and screenshots name it: an apparence, with forced colours or not.
const passLabel = ({ apparence, forcedColours }) => (forcedColours ? `${apparence.nom}, couleurs forcées` : apparence.nom);

// A file name that reads as screen, state (and its variant), apparence (and forced colours) and width,
// without accents, spaces or punctuation.
const slug = (text) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const captureOf = (render, pass, viewport) =>
  join(captures, `${[render.ecran, stateLabel(render), pass.apparence.nom, ...(pass.forcedColours ? ['couleurs forcées'] : [])]
    .map(slug).join('_')}_${viewport.width}px.png`);

// A phone and a laptop.
const viewports = [{ width: 390, height: 844 }, { width: 1366, height: 768 }];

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

  // A member, who uses the chat.
  const memberEmail = 'lea@example.test';
  const memberPassword = randomBytes(24).toString('base64url');
  await admit(page, tenant, memberEmail, memberPassword);
  await signIn(member, memberEmail, memberPassword);

  // A credit cycle under way, from today, in which the administrateur and the member have a budget.
  const day = 24 * 3600 * 1000;
  const date = (time) => new Date(time).toISOString().slice(0, 10);
  await succeed('le cycle de crédits n’a pas pu être ouvert (POST /api/credits/initialize)', provisioning(page, tenant,
    'POST', '/api/credits/initialize', { startsOn: date(Date.now()), endsOn: date(Date.now() + 30 * day), envelope: 1000 }));
  const credits = await succeed('les crédits n’ont pas pu être lus (GET /api/admin/credits)', call(page, 'GET', '/api/admin/credits'));
  const budgets = { [email]: 400, [memberEmail]: 100 };
  const allocations = credits.members.filter((person) => person.email in budgets)
    .map((person) => ({ memberId: person.id, previousBudget: person.budget, budget: budgets[person.email] }));
  await succeed('les budgets n’ont pas pu être réglés (PUT /api/admin/credits/allocations)', call(page,
    'PUT', '/api/admin/credits/allocations', { body: { cycleId: credits.cycle.id, reason: 'Préparation de la vérification du design', allocations } }));

  // The 80 % alert of the administrateur, unread. Only credits really spent by a model bring one, and a
  // disposable espace has no model: it is written in the database, which no interface does otherwise.
  const administrateur = credits.members.find((person) => person.email === email);
  await tenant.database(`insert into gaia_credit_alert (id, cycle_id, scope, subject) values (:'alert', :'cycle', 'individual', :'subject');`,
    { alert: creditAlertId, cycle: credits.cycle.id, subject: administrateur.id });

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
// address, and any other request outside the espace is refused, and recorded in `escaped`. With `readOnly`,
// a request that could change the espace is refused too, and recorded in `writes`: a state that the browser
// does not answer for must leave the espace as it was prepared.
async function isolatedContext(browser, { origin }, options, { readOnly = false } = {}) {
  const context = await browser.newContext(options);
  const escaped = [];
  const writes = [];
  await context.route('**/*', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin) {
      if (!readOnly || ['GET', 'HEAD'].includes(request.method()) || readers.includes(url.pathname)) return route.continue();
      writes.push(`${request.method()} ${url.pathname}`);
      return route.abort('blockedbyclient');
    }
    if (url.origin === logoOrigin) return route.fulfill(logoResponse(url.href));
    escaped.push(url.href);
    return route.abort('blockedbyclient');
  });
  return { context, escaped, writes };
}

// Once every animation that ends has ended: an element that appears is inspected as it stays, not halfway
// through its entrance. A skeleton's shimmer or a spinner never ends: they are inspected as they are.
const settled = (page) => page.evaluate(() => Promise.all(document.getAnimations()
  .filter((animation) => Number.isFinite(animation.effect?.getComputedTiming().endTime))
  .map((animation) => animation.finished.catch(() => {}))));

// What the screen shows of the apparence: the company name, the logo (its address, and whether it loaded,
// once every image has finished loading or failing) and the couleur primaire, which the theme of the espace
// passes to the page as the accent property (packages/ui/src/theme.ts).
const shownApparence = (page) => page.evaluate(async () => {
  await document.fonts.ready;
  const brand = document.querySelector('.gaia-brand');
  const logo = brand?.querySelector('img');
  if (logo) await logo.decode().catch(() => {});
  return {
    name: brand?.querySelector('span')?.textContent.trim() ?? null,
    logo: logo ? { src: logo.src, loaded: logo.complete && logo.naturalWidth > 0 } : null,
    accent: getComputedStyle(document.querySelector('.gaia-screen') ?? document.body).getPropertyValue('--gaia-accent').trim(),
  };
});

// Why the screen does not show the apparence, or null when it does: its name, its logo (one that loads, or
// one whose address fails), and its couleur primaire.
function apparenceMismatch(shown, apparence) {
  const problems = [];
  if (shown.name !== apparence.entreprise) problems.push(`nom « ${shown.name ?? 'absent'} », attendu « ${apparence.entreprise} »`);
  const { logo } = apparence;
  if (!logo && shown.logo) problems.push(`logo « ${shown.logo.src} », attendu aucun`);
  if (logo && shown.logo?.src !== logo.url) problems.push(`logo « ${shown.logo?.src ?? 'absent'} », attendu « ${logo.url} »`);
  else if (logo && shown.logo.loaded !== Boolean(logo.svg)) problems.push(`logo ${shown.logo.loaded ? 'chargé' : 'non chargé'}, attendu ${logo.svg ? 'chargé' : 'en échec (HTTP 404)'}`);
  if (shown.accent.toLowerCase() !== apparence.couleurPrimaire.toLowerCase()) {
    problems.push(`couleur primaire « ${shown.accent || 'absente'} », attendu « ${apparence.couleurPrimaire} »`);
  }
  return problems.length ? problems.join(', ') : null;
}

// Opens a screen in one state at one width, in one pass, and returns its findings. A screen or a state that
// cannot be reached, a screen that does not show the apparence, that requests something outside the machine
// or that tries to change the espace is an error: it must never pass as « no finding ».
async function inspectScreen(browser, tenant, espace, check, render, pass, viewport) {
  const { origin } = tenant;
  const { apparence, forcedColours } = pass;
  const { context, escaped, writes } = await isolatedContext(browser, tenant,
    { viewport, storageState: render.session ? espace.sessions[render.session] : undefined }, { readOnly: true });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(30_000);
    if (forcedColours) await page.emulateMedia({ forcedColors: 'active' });
    const answers = await answerRequests(page, render.reponses, espace);
    const path = typeof render.path === 'function' ? render.path(espace) : render.path;
    const response = await page.goto(`${origin}${path}`);
    if (!response?.ok()) throw Error(`l’écran ne répond pas (HTTP ${response?.status() ?? 'inconnu'}).`);
    // The whole page, as it is inspected or as it stands when it fails, so that it shows what went wrong.
    const capture = () => page.screenshot({ path: captureOf(render, pass, viewport), fullPage: true });
    try {
      await render.reached(page);
      // A state the browser answers for is reached only once the page has asked.
      const notMade = await answers.notMade();
      if (notMade.length) throw Error(`la page n’a pas fait la requête ${notMade.join(', ')}.`);
    } catch (error) {
      // A page that cannot even be captured must not hide why the state was not reached.
      await capture().catch(() => {});
      throw Error(`l’état « ${stateLabel(render)} » n’a pas été atteint : ${error.message.split('\n')[0]}`);
    }
    await settled(page);
    const shown = await shownApparence(page);
    // Fonts and logo loaded, before the apparence can fail the screen.
    await capture();
    // A refused request can explain an apparence not shown: it is said first.
    const nothingLeft = () => {
      if (escaped.length) throw Error(`l’écran a demandé des adresses hors de la machine, refusées : ${[...new Set(escaped)].join(', ')}.`);
      if (writes.length) throw Error(`l’écran a voulu modifier l’espace, refusé : ${[...new Set(writes)].join(', ')}.`);
    };
    nothingLeft();
    const mismatch = apparenceMismatch(shown, apparence);
    if (mismatch) throw Error(`l’écran n’affiche pas l’apparence « ${apparence.nom} » : ${mismatch}.`);
    const findings = await check.inspect(page, apparence, { forcedColours });
    nothingLeft();
    // An element without an entry is named in the message.
    return findings.map(({ component, rule, message }) => ({
      where: `${render.ecran} (${stateLabel(render)}, ${passLabel(pass)}, ${viewport.width} px) ${component ?? 'sans fiche'}`, rule, message,
    }));
  } finally {
    await context.close();
  }
}

const usage = 'pnpm check:design:screen [--strict] [--shard=n/m]';
const { strict, values, operands } = readOptions(name, usage, process.argv.slice(2), ['shard']);
if (operands.length) stop(name, `argument inattendu ${operands.join(', ')}. Usage : ${usage}`);

// An unreadable design or list of screens stops the check before anything is started.
let check, plan, shard;
try {
  check = screenCheck(readHeader(fileURLToPath(new URL('../', import.meta.url))));
  plan = planOf(screens);
  shard = shardOf(values.shard);
} catch (error) {
  if (error instanceof DesignError || error instanceof ScreenListError) stop(name, error.message);
  throw error;
}

// Screenshots of an earlier run would pass for this one's.
rmSync(captures, { recursive: true, force: true });
mkdirSync(captures, { recursive: true });

let findings;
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
    const found = [];
    for (const apparence of apparences) {
      const own = shard.passes.filter((pass) => pass.apparence === apparence);
      if (!own.length) continue;
      tenant.signal.throwIfAborted();
      tenant.stage(`apparence ${apparence.nom}`);
      await setApparence(admin, tenant, apparence);
      for (const pass of own) {
        for (const render of plan) {
          for (const viewport of viewports) {
            // An interruption stops the check here, instead of opening the screens that remain.
            tenant.signal.throwIfAborted();
            tenant.stage(`écran ${render.ecran}, ${stateLabel(render)}, ${passLabel(pass)}, ${viewport.width} px`);
            found.push(...await inspectScreen(browser, tenant, espace, check, render, pass, viewport));
          }
        }
      }
    }
    return found;
  }, { googleLoginBrokerOrigin });
} catch (error) {
  // Nothing was started: Docker is missing, or is not local.
  console.error(`${name} impossible : l’espace jetable n’a pas pu démarrer (${error.message}). Docker est nécessaire, comme pour les aperçus isolés.`);
  process.exitCode = 1;
}
// After a failure or an interruption, the exit status is already set and nothing is reported.
if (findings) {
  // What no screen showed concerns DESIGN.md, on the line that names it. Only the first part sees every
  // screen under Gaia par défaut: it alone says it, once.
  const { findings: coverage, planned } = shard.first ? check.finish() : { findings: [], planned: [] };
  const unseen = coverage.map((finding) => ({ where: `${finding.file}:${finding.line}`, ...finding }));
  report(`${name}${shard.label}`, [...findings, ...unseen], { strict, title: 'Design à l’écran' });
  if (planned.length) console.log(`Fiches prévues, sur aucun écran (pour information) : ${planned.join(', ')}.`);
  console.log(`\nÉcrans et états vérifiés${shard.label}, sous ${shard.passes.map(passLabel).join(' ; ')} :\n${coverageOf(screens).join('\n')}`);
}
const saved = readdirSync(captures).length;
if (saved) console.log(`Captures d’écran (${saved}) : ${captures}`);
