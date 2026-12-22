// The espace d'entreprise the rendered design check shows its screens with, and the demonstration preview its
// application with: a disposable espace, prepared once through its normal interfaces, as the isolated previews
// do (and its database, for the one thing none prepares: an unread credit alert), and the browser contexts in
// which nothing leaves the machine.
import { randomBytes } from 'node:crypto';
import { gaiaParDefaut, logoOrigin, logoResponse } from './apparences.mjs';
import { creditAlerts, creditAlertsStatement } from './chat.mjs';
import { parseInvitation } from '../preview-fixtures/invitation.mjs';

// The espace offers Google sign-in, as most will: its button is on the connexion screen. Nothing is signed
// in with Google, so this broker, which does not exist, is never contacted.
export const googleLoginBrokerOrigin = 'https://google-login.invalid';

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

// The apparence as the espace stores it, with the file of its logo, sent as the console fournisseur sends it
// (#232). A logo that does not draw is a file whose first bytes say PNG, and nothing after them: the espace
// takes it, the browser cannot draw it.
const failingPng = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
const brandingOf = ({ entreprise, couleurPrimaire, nomSousLogo = false, logo, logoFondClair = null }) => ({
  name: entreprise, color: couleurPrimaire, showName: nomSousLogo,
  logo: logo && { name: logo.name, content: (logo.svg ? Buffer.from(logo.svg) : failingPng).toString('base64'), correction: logo.correction },
  lightLogo: logoFondClair && { name: logoFondClair.name, content: Buffer.from(logoFondClair.svg).toString('base64') },
});
const provisionOf = ({ entreprise, couleurPrimaire }, email) => ({ name: entreprise, color: couleurPrimaire, email });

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
    provisioning(page, tenant, 'POST', '/api/provision', provisionOf(gaiaParDefaut, email)));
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

// Gives the espace an apparence through the branding interface the console fournisseur uses. Its logos are then
// at the addresses the espace serves them at, which the screens shown with this apparence look for.
export async function setApparence(page, tenant, apparence) {
  const { status, body } = await provisioning(page, tenant, 'PATCH', '/api/branding', brandingOf(apparence));
  if (status !== 200) throw Error(`l’apparence « ${apparence.nom} » n’a pas pu être réglée (/api/branding : HTTP ${status}).`);
  if (apparence.logo) apparence.logo.url = new URL(body.logo.url, tenant.origin).href;
  if (apparence.logoFondClair) apparence.logoFondClair.url = new URL(body.lightLogo.url, tenant.origin).href;
}

// The requests to the espace that change nothing, though they are not GET: reading an invitation.
export const readers = ['/api/invitations/preview'];

// A browser context in which nothing leaves the machine: the logos are served here, at their fictitious
// address, and any other request outside the application at `origin` is refused, and recorded in `escaped`.
// With `readOnly`, a request that could change the application is refused too, but for its `readers`, and
// recorded in `writes`: a state that the browser does not answer for must leave it as it was prepared.
export async function isolatedContext(browser, { origin }, options, { readOnly = false, readers: reading = readers } = {}) {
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

// Prepares the disposable espace d'entreprise `tenant` in `browser`, once: what screens.mjs describes as
// `espace`, and the page of the administrateur d'entreprise, which talks to the espace's interfaces from its
// own origin, as the console fournisseur does, and keeps the administrateur's session.
export async function prepareEspace(browser, tenant) {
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
  return { admin, espace: await prepare(admin, member, tenant) };
}
