// THROWAWAY: real Node/Hono + Better Auth + three isolated PostgreSQL databases.
import { readFile } from 'node:fs/promises';
import { randomBytes, randomUUID, createHash, createCipheriv, createDecipheriv } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { Pool } from 'pg';
import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { betterAuth } from 'better-auth';
import { getMigrations } from 'better-auth/db/migration';
import { admin, genericOAuth, jwt } from 'better-auth/plugins';
import { oauthProvider } from '@better-auth/oauth-provider';
import { OAuth2Client } from 'google-auth-library';
import { defaultAc, userAc } from 'better-auth/plugins/admin/access';

const env = process.env;
const required = (key) => { if (!env[key]) throw new Error(`Missing external setting: ${key}`); return env[key]; };
const hash = (s) => createHash('sha256').update(s).digest('hex');
const random = () => randomBytes(32).toString('base64url');
const scope = new AsyncLocalStorage();
const providerOrigin = 'http://localhost:4310';
const providerIssuer = `${providerOrigin}/api/auth`;
const providerActorRole = defaultAc.newRole({ user: ['impersonate', 'impersonate-admins'], session: [] });
const schema = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
const providerPassword = required('QUAL_PROVIDER_PASSWORD');
const ownerPassword = required('QUAL_OWNER_PASSWORD');
if (providerPassword.length < 12 || ownerPassword.length < 12) throw new Error('Synthetic passwords must be at least 12 characters.');
const dbUrls = ['DATABASE_PROVIDER_URL', 'DATABASE_A_URL', 'DATABASE_B_URL'].map(required);
if (new Set(dbUrls.map((v) => { const u = new URL(v); return `${u.hostname}:${u.port || '5432'}${u.pathname}`; })).size !== 3) {
  throw new Error('Three distinct PostgreSQL databases are required, not three schemas.');
}
for (const value of dbUrls) {
  const u = new URL(value);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)) throw new Error('Scratch PostgreSQL must be loopback-only.');
}
const secrets = ['AUTH_SECRET_PROVIDER', 'AUTH_SECRET_A', 'AUTH_SECRET_B'].map(required);
if (secrets.some((s) => s.length < 32) || new Set(secrets).size !== 3) throw new Error('Use three distinct secrets of at least 32 characters.');
const googleLoginEnabled = Boolean(env.GOOGLE_LOGIN_CLIENT_ID && env.GOOGLE_LOGIN_CLIENT_SECRET);
if (Boolean(env.GOOGLE_LOGIN_CLIENT_ID) !== Boolean(env.GOOGLE_LOGIN_CLIENT_SECRET)) throw new Error('Provide both Google LOGIN credentials or neither.');
const googleToolsEnabled = Boolean(env.GOOGLE_TOOLS_CLIENT_ID && env.GOOGLE_TOOLS_CLIENT_SECRET);
if (Boolean(env.GOOGLE_TOOLS_CLIENT_ID) !== Boolean(env.GOOGLE_TOOLS_CLIENT_SECRET)) throw new Error('Provide both Google TOOLS credentials or neither.');
const pools = dbUrls.map((connectionString) => new Pool({ connectionString }));
const servers = [];
const escape = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const input = (name, label, type = 'text', value = '') => `<label>${escape(label)} <input name="${escape(name)}" type="${type}" value="${escape(value)}" required></label>`;
const action = (path, label, fields = '') => `<form method="post" action="${path}">${fields}<button>${escape(label)}</button></form>`;
const json = (value) => `<pre>${escape(JSON.stringify(value, null, 2))}</pre>`;
const page = (title, body) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escape(title)}</title><style>body{font:16px system-ui;max-width:1100px;margin:2rem auto;padding:0 1rem}label{display:inline-block;margin:.4rem}button,a{margin:.25rem}form{padding:.4rem;border-bottom:1px solid #ddd}pre{white-space:pre-wrap;background:#f3f5f7;padding:1rem}aside{border-left:4px solid #ad5913;padding:1rem}h2{margin-top:2rem}</style></head><body><h1>${escape(title)}</h1><aside>Throwaway decision prototype — real authentication and PostgreSQL, no production integration. Does provider OIDC + local authorization preserve the real actor without adding rights? Does invitation-only Google login remain separate from optional Google tools?</aside><nav><a href="http://localhost:4310">Provider</a><a href="http://localhost:4311">Company A</a><a href="http://localhost:4312">Company B</a></nav>${body}</body></html>`;
const cookieOptions = { httpOnly: true, sameSite: 'Lax', path: '/', secure: false };
async function tx(pool, fn) {
  const client = await pool.connect();
  try { await client.query('BEGIN'); const result = await fn(client); await client.query('COMMIT'); return result; }
  catch (e) { await client.query('ROLLBACK'); throw e; }
  finally { client.release(); }
}
function installCommon(app, origin) {
  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store'); c.header('Referrer-Policy', 'strict-origin');
    c.header('X-Content-Type-Options', 'nosniff');
    // Prevent localhost Host-header/DNS rebinding and cross-port form CSRF.
    if (new URL(c.req.url).host !== new URL(origin).host) return c.text('Wrong instance origin', 403);
    const isProviderToken = origin === providerOrigin && new URL(c.req.url).pathname === '/api/auth/oauth2/token';
    if (!isProviderToken && !['GET', 'HEAD', 'OPTIONS'].includes(c.req.method) && c.req.header('origin') !== origin) return c.text('Same-origin form required', 403);
    await next();
  });
  app.onError((error, c) => {
    // No raw OAuth errors/URLs/headers: these may contain credentials or tokens.
    console.error(`[${new URL(origin).port}] request rejected: ${error.code || error.name || 'Error'}`);
    return c.html(page('Request rejected', '<p>The server refused this action. Inspect the safe state panel; no identity or invitation was inferred from browser input.</p><a href="/">Return</a>'), 400);
  });
}
async function passResponse(c, response, location = '/') {
  if (response.status < 200 || response.status >= 400) {
    const body = await response.clone().json().catch(() => ({}));
    const candidate = body.code || body.error;
    const safeCode = typeof candidate === 'string' && /^[a-z0-9_]{1,100}$/i.test(candidate) ? candidate : 'UNCLASSIFIED';
    const error = new Error('Authentication operation rejected');
    error.code = `AUTH_${response.status}_${safeCode}`;
    throw error;
  }
  for (const cookie of response.headers.getSetCookie()) c.header('Set-Cookie', cookie, { append: true });
  return c.redirect(location);
}
async function passOAuth(c, response) {
  if (response.status < 200 || response.status >= 400) throw new Error('OAuth authorization start refused');
  const location = response.headers.get('location');
  const data = location ? {} : await response.clone().json();
  const destination = location || data.url || data.redirect_uri;
  if (!destination) throw new Error('OAuth redirect missing');
  return passResponse(c, response, destination);
}
async function migrate(options) { const migration = await getMigrations(options); await migration.runMigrations(); }
function baseOptions(index, origin, prefix) {
  return { database: pools[index], secret: secrets[index], baseURL: origin, trustedOrigins: [origin],
    advanced: { cookiePrefix: prefix }, session: { cookieCache: { enabled: false }, expiresIn: 86400, updateAge: 3600 },
    account: { accountLinking: { enabled: false, disableImplicitLinking: true }, updateUserInfoOnLink: false },
    emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 12 } };
}
const providerOptions = { ...baseOptions(0, providerOrigin, 'qualification-provider'),
  disabledPaths: ['/token', '/sign-up/email'],
  plugins: [admin(), jwt({ disableSettingJwtHeader: true, jwt: { issuer: providerIssuer } }), oauthProvider({
    loginPage: '/login', consentPage: '/consent', scopes: ['openid', 'profile', 'email'],
    allowDynamicClientRegistration: false,
    clientPrivileges: ({ user }) => user?.role === 'admin' && user.email === 'provider.actor@qualification.invalid',
    // Local web clients, not native clients: no variable-port redirect exception.
    allowInsecureRedirectUri: (url) => [
      'http://localhost:4311/api/auth/callback/provider',
      'http://localhost:4312/api/auth/callback/provider',
    ].includes(url.href),
  })] };
await migrate(providerOptions);
const provider = betterAuth(providerOptions);
const providerActorEmail = 'provider.actor@qualification.invalid';
let actor = (await pools[0].query('SELECT id,email FROM "user" WHERE email=$1', [providerActorEmail])).rows[0];
if (!actor) {
  const created = await provider.api.createUser({ body: { email: providerActorEmail, name: 'Synthetic real provider actor', password: providerPassword, role: 'admin', data: { emailVerified: true } } });
  actor = created.user;
}
const providerApp = new Hono();
installCommon(providerApp, providerOrigin);
providerApp.get('/', async (c) => c.html(page('Provider console — 4310', `<p>Real actor: ${escape(providerActorEmail)}. Password comes only from the external environment file. Company entry always starts at the company, with a target selected there.</p><p>No Google client is configured here. Existing provider cookies never replace fresh credential entry for an opening.</p>`)));
providerApp.get('/login', (c) => c.html(page('Fresh provider credential login', action('/login', 'Authenticate this opening', input('email', 'Provider email', 'email', providerActorEmail) + input('password', 'Password', 'password') + `<input type="hidden" name="oauth_query" value="${escape(new URL(c.req.url).search.slice(1))}">`))));
providerApp.post('/login', async (c) => {
  const form = await c.req.parseBody();
  const response = await provider.api.signInEmail({ body: { email: String(form.email), password: String(form.password), oauth_query: String(form.oauth_query || '') }, headers: c.req.raw.headers, asResponse: true });
  // Official provider hooks verify the signed query and resume authorization on fresh login.
  if (form.oauth_query) return passOAuth(c, response);
  return passResponse(c, response);
});
providerApp.get('/consent', (c) => c.html(page('Provider OIDC consent', action('/consent', 'Approve identity only', `<input type="hidden" name="oauth_query" value="${escape(new URL(c.req.url).search.slice(1))}">`) + '<p>This authenticates the actor only; company permissions are not granted here.</p>')));
providerApp.post('/consent', async (c) => {
  const form = await c.req.parseBody();
  const result = await provider.api.oauth2Consent({ headers: c.req.raw.headers, body: { accept: true, oauth_query: String(form.oauth_query) } });
  return c.redirect(result.redirect_uri || result.url);
});
providerApp.all('/api/auth/*', async (c) => {
  const path = new URL(c.req.url).pathname.replace('/api/auth', '');
  if (!['/oauth2/authorize', '/oauth2/token', '/oauth2/userinfo', '/jwks', '/.well-known/openid-configuration', '/.well-known/oauth-authorization-server'].includes(path)) return c.text('Provider endpoint not exposed', 403);
  return provider.handler(c.req.raw);
});
// Discovery helpers are exported by the official OAuth Provider package below.
const { oauthProviderOpenIdConfigMetadata, oauthProviderAuthServerMetadata } = await import('@better-auth/oauth-provider');
providerApp.get('/.well-known/openid-configuration', (c) => oauthProviderOpenIdConfigMetadata(provider)(c.req.raw));
providerApp.get('/.well-known/oauth-authorization-server', (c) => oauthProviderAuthServerMetadata(provider)(c.req.raw));
servers.push(serve({ fetch: providerApp.fetch, hostname: '127.0.0.1', port: 4310 }));

// Clients are intentionally re-created on each throwaway launch; no client secret is written to disk.
const clients = [];
// Unlike Admin createUser's server-only provisioning path, OAuth client creation
// requires a real authenticated session even when invoked through the server API.
const bootstrapLogin = await provider.api.signInEmail({
  headers: new Headers({ origin: providerOrigin }),
  body: { email: providerActorEmail, password: providerPassword }, asResponse: true,
});
if (!bootstrapLogin.ok) throw new Error('Synthetic provider bootstrap authentication refused');
const bootstrapHeaders = new Headers({
  origin: providerOrigin,
  cookie: bootstrapLogin.headers.getSetCookie().map((cookie) => cookie.split(';', 1)[0]).join('; '),
});
for (const port of [4311, 4312]) {
  const client = await provider.api.adminCreateOAuthClient({ headers: bootstrapHeaders, body: { client_name: `Qualification company ${port}`, application_type: 'web', redirect_uris: [`http://localhost:${port}/api/auth/callback/provider`], scope: 'openid profile email', grant_types: ['authorization_code'], response_types: ['code'], token_endpoint_auth_method: 'client_secret_post', require_pkce: true, skip_consent: true } });
  clients.push(client);
}
await provider.api.signOut({ headers: bootstrapHeaders });

for (const [offset, name] of ['A', 'B'].entries()) {
  await createCompany(offset + 1, name, 4311 + offset, clients[offset]);
}
console.log('Qualification ready: provider http://localhost:4310, company A http://localhost:4311, company B http://localhost:4312 (loopback only).');
async function shutdown() { for (const server of servers) server.close(); await Promise.all(pools.map((p) => p.end())); }
process.once('SIGINT', () => { shutdown().finally(() => process.exit()); });
process.once('SIGTERM', () => { shutdown().finally(() => process.exit()); });

async function createCompany(index, name, port, oidcClient) {
  const origin = `http://localhost:${port}`;
  const prefix = `qualification-${name.toLowerCase()}`;
  const pool = pools[index];
  const companyGoogleLogin = googleLoginEnabled && env[`QUAL_GOOGLE_LOGIN_${name}`] === 'true';
  const mailbox = new Map();
  const inviteCookie = `${prefix}.invitation`;
  const openingCookie = `${prefix}.opening`;
  const toolCookie = `${prefix}.tools`;
  let auth;
  const options = { ...baseOptions(index, origin, prefix),
    emailAndPassword: { enabled: true, disableSignUp: false, minPasswordLength: 12 },
    socialProviders: companyGoogleLogin ? { google: { clientId: env.GOOGLE_LOGIN_CLIENT_ID, clientSecret: env.GOOGLE_LOGIN_CLIENT_SECRET,
      disableImplicitSignUp: true, prompt: 'select_account', includeGrantedScopes: false } } : {},
    user: { validateUserInfo: async ({ user, source }) => {
      const current = scope.getStore();
      if (!current) return { error: 'server_flow_required' };
      if (source.action === 'link-account') return { error: 'later_identity_linking_disabled' };
      if (source.oauth?.providerId === 'provider') {
        const claims = source.oauth.profile;
        const subject = String(claims?.sub || '');
        const allowed = await pool.query('SELECT subject FROM qualification_actor_allowlist WHERE issuer=$1 AND subject=$2 AND enabled', [providerIssuer, subject]);
        if (!subject || !allowed.rowCount || !current.opening || claims?.iss !== providerIssuer) return { error: 'actor_not_locally_allowed' };
        if (!Number.isSafeInteger(claims.auth_time) || claims.auth_time < Math.floor(new Date(current.opening.created_at).getTime() / 1000) || claims.auth_time > Math.floor(Date.now() / 1000) + 5) return { error: 'fresh_provider_credentials_required' };
        await pool.query('UPDATE qualification_opening SET actor_subject=$2,auth_time=$3,authenticated_at=now() WHERE id=$1 AND used_at IS NULL AND expires_at>now()', [current.opening.id, subject, claims.auth_time]);
        current.provision = { kind: 'actor', subject, issuer: providerIssuer };
        return;
      }
      if (source.oauth?.providerId === 'google') {
        if (source.oauth.profile?.email_verified !== true) return { error: 'google_email_must_be_verified' };
        if (source.action === 'sign-in') return;
        const invite = await eligibleInvite(current.inviteToken, 'google');
        if (!invite || invite.email.toLowerCase() !== String(user.email).toLowerCase()) return { error: 'eligible_named_invitation_required' };
        current.provision = { kind: 'invite', invite };
        return;
      }
      if (!current.provision) return { error: 'invitation_required' };
    } },
    databaseHooks: {
      user: { create: { before: async (user) => {
        const authorization = scope.getStore()?.provision;
        if (!authorization) return false;
        const id = randomUUID();
        // signUpEmail creates its first session before this user transaction commits.
        // Bind that session to the exact server-minted user ID, never a browser ID.
        authorization.createdUserId = id;
        await pool.query('INSERT INTO qualification_user_authorization(user_id,kind,invite_id,subject,issuer,role,method) VALUES($1,$2,$3,$4,$5,$6,$7)', [id, authorization.kind, authorization.invite?.id || null, authorization.subject || null, authorization.issuer || null, authorization.role || null, authorization.method || null]);
        return { data: { ...user, id, role: authorization.kind === 'actor' ? 'provider-actor' : 'user' } };
      } } },
      session: { create: { before: async (session) => {
        const member = (await pool.query('SELECT departed_at FROM qualification_member WHERE user_id=$1', [session.userId])).rows[0];
        if (member?.departed_at) return false;
        const current = scope.getStore();
        const invitedCreation = current?.provision?.kind === 'invite' && current.provision.createdUserId === session.userId;
        if (!member && !invitedCreation && !current?.opening && !current?.impersonating) return false;
        return { data: session };
      } } },
    },
    plugins: [admin({ impersonationSessionDuration: 1800, adminRoles: ['provider-actor'], roles: { 'provider-actor': providerActorRole, user: userAc } }), genericOAuth({ config: [{
      providerId: 'provider', clientId: oidcClient.client_id, clientSecret: oidcClient.client_secret,
      discoveryUrl: `${providerOrigin}/.well-known/openid-configuration`, requireIdTokenVerification: true,
      scopes: ['openid', 'email', 'profile'], pkce: true, prompt: 'login', authorizationUrlParams: { max_age: '0' },
      // In 1.7.23 this public callback runs only AFTER discovery/JWKS ID-token and nonce verification.
      getUserInfo: async (tokens) => {
        if (!tokens.idToken || !tokens.accessToken) return null;
        const claims = JSON.parse(Buffer.from(tokens.idToken.split('.')[1], 'base64url').toString('utf8'));
        // OAuth Provider emits protocol claims in ID tokens; scope-derived
        // email/profile belong to its standard authenticated UserInfo endpoint.
        const response = await fetch(`${providerIssuer}/oauth2/userinfo`, {
          headers: { authorization: `Bearer ${tokens.accessToken}` }, redirect: 'error',
        });
        if (!response.ok) return null;
        const profile = await response.json();
        if (profile.sub !== claims.sub) return null;
        return { sub: claims.sub, email: profile.email, name: profile.name, emailVerified: profile.email_verified,
          iss: claims.iss, auth_time: claims.auth_time };
      },
      disableImplicitSignUp: true, disableProviderLogout: true,
    }] })],
  };
  await migrate(options);
  await pool.query(schema);
  await pool.query('INSERT INTO qualification_actor_allowlist(issuer,subject) VALUES($1,$2) ON CONFLICT DO NOTHING', [providerIssuer, actor.id]);
  auth = betterAuth(options);
  const ownerEmail = `owner.${name.toLowerCase()}@qualification.invalid`;
  const alreadyProvisioned = (await pool.query('SELECT user_id FROM qualification_member LIMIT 1')).rowCount > 0;
  if (!alreadyProvisioned) await scope.run({ provision: { kind: 'seed', role: 'admin', method: 'password' } }, () => auth.api.createUser({ body: { email: ownerEmail, name: `Synthetic company ${name} owner`, password: ownerPassword, data: { emailVerified: true } } }));
  const app = new Hono();
  installCommon(app, origin);
  async function audit(actionName, identity, detail = '') {
    await pool.query('INSERT INTO qualification_audit(action,user_id,actor_user_id,actor_subject,detail) VALUES($1,$2,$3,$4,$5)', [actionName, identity?.userId || null, identity?.actorUserId || null, identity?.actorSubject || null, detail]);
  }
  async function eligibleInvite(token, method) {
    if (!token) return null;
    return (await pool.query('SELECT * FROM qualification_invite WHERE token_hash=$1 AND method=$2 AND accepted_at IS NULL AND invalidated_at IS NULL AND expires_at>now()', [hash(token), method])).rows[0];
  }
  async function identity(headers, allowActor = false) {
    const session = await auth.api.getSession({ headers, query: { disableCookieCache: true } });
    if (!session) throw new Error('Local session required');
    const result = await identityBySession(session.session.id, allowActor);
    if (result.userId !== session.user.id) throw new Error('Session identity mismatch');
    return { ...result, session };
  }
  async function identityBySession(sessionId, allowActor = false, db = pool) {
    const row = (await db.query('SELECT s.id,s."userId",s."impersonatedBy",s."expiresAt",m.role,m.departed_at FROM session s LEFT JOIN qualification_member m ON m.user_id=s."userId" WHERE s.id=$1 AND s."expiresAt">clock_timestamp()', [sessionId])).rows[0];
    if (!row || row.departed_at) throw new Error('Session revoked, expired, or departed');
    if (!row.role) {
      if (!allowActor || row.impersonatedBy) throw new Error('Provider actor has no company rights');
      return { userId: row.userId, actorUserId: row.userId, sessionId, isActor: true };
    }
    let actorSubject = null;
    let absoluteExpiresAt = row.expiresAt;
    if (row.impersonatedBy) {
      const delegation = (await db.query('SELECT d.actor_subject,d.expires_at FROM qualification_delegation d JOIN qualification_actor_allowlist a ON a.issuer=d.actor_issuer AND a.subject=d.actor_subject WHERE d.session_id=$1 AND d.target_id=$2 AND d.actor_user_id=$3 AND d.expires_at>clock_timestamp() AND d.revoked_at IS NULL AND a.enabled', [sessionId, row.userId, row.impersonatedBy])).rows[0];
      if (!delegation) throw new Error('Delegation revoked, expired, or actor removed');
      actorSubject = delegation.actor_subject;
      absoluteExpiresAt = delegation.expires_at;
    }
    return { userId: row.userId, actorUserId: row.impersonatedBy || row.userId, actorSubject, role: row.role, sessionId, absoluteExpiresAt, impersonated: Boolean(row.impersonatedBy) };
  }
  async function adminIdentity(c) { const who = await identity(c.req.raw.headers); if (who.role !== 'admin') throw new Error('Local administrator required'); return who; }
  app.get('/', async (c) => {
    let who = null;
    try { who = await identity(c.req.raw.headers, true); } catch { /* Anonymous or invalidated session is shown as signed out. */ }
    const members = who?.role === 'admin' ? (await pool.query('SELECT u.id,u.email,m.role,m.method,m.departed_at FROM qualification_member m JOIN "user" u ON u.id=m.user_id ORDER BY u.email')).rows : [];
    let body = `<p>Company ${name}; database ${escape(new URL(dbUrls[index]).pathname.slice(1))}; cookie prefix ${prefix}. Google login ${companyGoogleLogin ? 'enabled' : 'disabled by instance configuration; no fake OAuth'}.</p><h2>Safe current identity</h2>${json(who ? { effectiveUser: who.userId, realActor: who.actorUserId, providerSubject: who.actorSubject, effectiveRole: who.role || 'none', providerOnly: who.isActor || false, impersonated: who.impersonated || false, sessionId: who.sessionId, absoluteExpiry: who.absoluteExpiresAt } : { signedIn: false })}`;
    body += '<h2>Login</h2>' + action('/login/password', 'Sign in with local password', input('email', 'Email', 'email', ownerEmail) + input('password', 'Password', 'password'));
    if (companyGoogleLogin) body += action('/login/google', 'Sign in with Google (no tools scopes)');
    body += action('/logout', 'Sign out locally (also ends impersonation)');
    body += `<h2>Local synthetic members / provider entry</h2>${json(members)}<p>The target is only a request. Server validates it locally after fresh provider OIDC. Provider actor gets no company permissions of its own.</p>`;
    body += action('/impersonation/open', 'Open provider session (fresh credentials required)', input('target', 'Represent local member ID'));
    if (who && !who.isActor) {
      body += '<h2>Tools (optional; never a login identity)</h2><p>Decline by doing nothing. Disconnect removes only local tool tokens; Google revocation may affect both clients and all company grants in the same project.</p>';
      const grant = (await pool.query('SELECT subject,email,scopes,connected_at FROM qualification_tool_grant WHERE user_id=$1', [who.userId])).rows[0];
      body += json(grant || { toolsAccountIdentityRecorded: false, workspaceAuthorizationExercised: false });
      body += toolsUI();
      body += '<h2>Server-side synthetic operation</h2>' + action('/jobs/start', 'Start 8-second actor-preserving job') + action('/scenario/expire-current', 'Expire THIS impersonation now (scenario)');
      const jobs = (await pool.query('SELECT id,user_id,actor_user_id,actor_subject,state,created_at,completed_at FROM qualification_job WHERE user_id=$1 ORDER BY created_at DESC LIMIT 12', [who.userId])).rows;
      body += json(jobs);
    }
    if (who?.role === 'admin') {
      body += '<h2>Invitation administration</h2>' + action('/invitations', 'Invite / resend (invalidates previous link)', input('email', 'Exact invited email', 'email') + '<label>Method <select name="method"><option value="password">Email/password</option><option value="google">Google</option></select></label><label>Role <select name="role"><option value="member">Member</option><option value="admin">Administrator</option></select></label>');
      const invites = (await pool.query('SELECT id,email,role,method,expires_at,accepted_at,invalidated_at FROM qualification_invite ORDER BY created_at DESC LIMIT 20')).rows;
      body += json(invites) + '<p>Synthetic mailbox controls emulate delivery, not email verification. They are intentionally local qualification controls, not production routes.</p><a href="/mailbox">Open synthetic mailbox</a>';
      body += action('/invitations/cancel', 'Cancel one pending invitation', input('invitationId', 'Local invitation ID'));
      body += action('/scenario/invitation-expire', 'Expire one pending invitation now (real database scenario)', input('invitationId', 'Local invitation ID'));
      body += '<h2>Local controls</h2>' + action('/members/depart', 'Confirm permanent departure (last admin protected)', '<p>Warning: immediately removes sessions, login credentials and optional Google grants, anonymizes the personal profile, and stops pending work at its next authorization boundary. Existing external effects are not undone. A later invitation creates a new identity and cannot restore deleted personal data.</p>' + input('target', 'Local member ID') + input('confirmationEmail', 'Confirm the departing member’s exact email', 'email')) + action('/members/role', 'Change local role (last admin protected)', input('target', 'Local member ID') + '<select name="role"><option value="member">Member</option><option value="admin">Administrator</option></select>') + action('/sessions/revoke', 'Revoke one local session', input('sessionId', 'Local session ID')) + action('/actors/toggle', 'Toggle provider actor local authorization');
      const sessions = (await pool.query('SELECT s.id,s."userId",s."expiresAt" FROM session s ORDER BY s."createdAt" DESC LIMIT 20')).rows;
      body += json(sessions);
    }
    const events = who && !who.isActor ? (await pool.query("SELECT at,action,user_id,actor_user_id,detail FROM qualification_audit WHERE user_id=$1 AND actor_subject IS NULL AND action NOT LIKE 'impersonation.%' ORDER BY id DESC LIMIT 25", [who.userId])).rows : [];
    body += '<h2>Your non-provider events (no private activity of other users)</h2><p>Provider impersonation traces are not a tenant journal: the qualification runner inspects them directly in the scratch database. This page is a qualification state inspector, not the product administration UI.</p>' + json(events);
    body += '<h2>Guided qualification</h2><ol><li>Login as owner; invite two nominal addresses; resend and try the old mailbox entry, then accept the newest invitation exactly once.</li><li>Attempt a new Google identity without an invitation; decline tools; login must remain available.</li><li>Start provider opening for a member, enter provider credentials, inspect actor/effective role. Repeat opening: password is required again.</li><li>Start a delayed job; in another owner session revoke that session or expire it here. Refresh: job must be refused before commit.</li><li>Try member/session IDs from the other company: no cross-instance access. Try another user’s tool request: ownership is derived from session, never browser ID.</li><li>Real Google scope/client/revocation behavior remains unqualified until explicitly exercised with authorized credentials.</li></ol>';
    return c.html(page(`Company ${name} — ${port}`, body));
  });
  app.post('/login/password', async (c) => {
    const form = await c.req.parseBody();
    return scope.run({}, async () => passResponse(c, await auth.api.signInEmail({ headers: c.req.raw.headers, body: { email: String(form.email), password: String(form.password) }, asResponse: true })));
  });
  async function startGoogle(c, invited) {
    if (!companyGoogleLogin) return c.text('Google login is disabled for this company', 503);
    if (invited && !await eligibleInvite(getCookie(c, inviteCookie), 'google')) throw new Error('Invitation required');
    const response = await auth.api.signInSocial({ headers: c.req.raw.headers, body: { provider: 'google', callbackURL: '/', errorCallbackURL: '/', requestSignUp: invited }, asResponse: true });
    return passOAuth(c, response);
  }
  app.post('/login/google', (c) => startGoogle(c, false));
  app.post('/invite/google', (c) => startGoogle(c, true));
  app.post('/logout', async (c) => {
    const response = await auth.api.signOut({ headers: c.req.raw.headers, asResponse: true });
    deleteCookie(c, openingCookie, cookieOptions);
    return passResponse(c, response);
  });
  app.post('/invitations', async (c) => {
    const who = await adminIdentity(c); const form = await c.req.parseBody();
    const email = String(form.email || '').trim().toLowerCase(); const method = String(form.method); const role = String(form.role);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !['password', 'google'].includes(method) || !['admin', 'member'].includes(role)) throw new Error('Invalid invitation');
    if (method === 'google' && !companyGoogleLogin) throw new Error('Google disabled for this company');
    const token = random(); const id = randomUUID();
    await tx(pool, async (db) => {
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`invitation:${email}`]);
      if ((await db.query('SELECT id FROM "user" WHERE lower(email)=$1', [email])).rowCount) throw new Error('Already registered');
      await db.query('UPDATE qualification_invite SET invalidated_at=now() WHERE lower(email)=$1 AND accepted_at IS NULL AND invalidated_at IS NULL', [email]);
      await db.query("INSERT INTO qualification_invite(id,email,role,method,token_hash,expires_at) VALUES($1,$2,$3,$4,$5,now()+interval '14 days')", [id, email, role, method, hash(token)]);
    });
    mailbox.set(id, token);
    await audit('invitation.sent', who, `${email}; method=${method}; previous pending link invalidated`);
    return c.redirect('/mailbox');
  });
  app.post('/invitations/cancel', async (c) => {
    const who = await adminIdentity(c); const form = await c.req.parseBody();
    const result = await pool.query('UPDATE qualification_invite SET invalidated_at=now() WHERE id=$1 AND accepted_at IS NULL AND invalidated_at IS NULL AND expires_at>now() RETURNING id', [String(form.invitationId || '')]);
    if (!result.rowCount) throw new Error('Pending local invitation required');
    await audit('invitation.cancelled', who, result.rows[0].id);
    return c.redirect('/');
  });
  app.post('/scenario/invitation-expire', async (c) => {
    const who = await adminIdentity(c); const form = await c.req.parseBody();
    const result = await pool.query('UPDATE qualification_invite SET expires_at=now() WHERE id=$1 AND accepted_at IS NULL AND invalidated_at IS NULL RETURNING id', [String(form.invitationId)]);
    if (!result.rowCount) throw new Error('Pending local invitation required');
    await audit('scenario.invitation.expired', who, result.rows[0].id);
    return c.redirect('/');
  });
  app.get('/mailbox', async (c) => {
    const invites = (await pool.query('SELECT id,email,method,accepted_at,invalidated_at,expires_at FROM qualification_invite ORDER BY created_at DESC LIMIT 30')).rows;
    return c.html(page('Synthetic invitation mailbox', '<p>Local-only delivery harness. It deliberately grants possession of synthetic invitation mail; it is not a claim of actual email delivery. Old entries remain to exercise resend invalidation. After restart, resend to deliver a fresh entry.</p>' + invites.map((i) => json(i) + (mailbox.has(i.id) ? action(`/mailbox/open/${i.id}`, 'Open this delivered invitation') : '<p>Not in this process mailbox; resend required.</p>')).join('')));
  });
  app.post('/mailbox/open/:id', (c) => {
    const token = mailbox.get(c.req.param('id')); if (!token) throw new Error('No delivered invitation');
    setCookie(c, inviteCookie, token, { ...cookieOptions, maxAge: 14 * 86400 }); return c.redirect('/invite');
  });
  app.get('/invite', async (c) => {
    const token = getCookie(c, inviteCookie);
    const invite = await eligibleInvite(token, 'password') || await eligibleInvite(token, 'google');
    if (!invite) return c.html(page('Invitation unavailable', '<p>Expired, resent, or already accepted. No account was created.</p>'), 403);
    return c.html(page('Accept nominal invitation', `<p>Email: ${escape(invite.email)}; method: ${invite.method}; expires: ${escape(invite.expires_at)}.</p>` + (invite.method === 'google' ? action('/invite/google', 'Accept with invited Google identity') : action('/invite/password', 'Accept with email/password', input('name', 'Name') + input('password', 'New password (12+ characters)', 'password')))));
  });
  app.post('/invite/password', async (c) => {
    const token = getCookie(c, inviteCookie); const invite = await eligibleInvite(token, 'password');
    if (!invite) throw new Error('Eligible invitation required');
    const form = await c.req.parseBody();
    const response = await scope.run({ provision: { kind: 'invite', invite } }, () => auth.api.signUpEmail({ headers: c.req.raw.headers, body: { email: invite.email, name: String(form.name), password: String(form.password) }, asResponse: true }));
    if (response.ok) deleteCookie(c, inviteCookie, cookieOptions);
    return passResponse(c, response);
  });
  app.post('/impersonation/open', async (c) => {
    const form = await c.req.parseBody(); const target = String(form.target || '');
    if (!(await pool.query('SELECT user_id FROM qualification_member WHERE user_id=$1 AND departed_at IS NULL', [target])).rowCount) throw new Error('Active local target required');
    const token = random();
    await pool.query('INSERT INTO qualification_opening(id,cookie_hash,target_id) VALUES($1,$2,$3)', [randomUUID(), hash(token), target]);
    setCookie(c, openingCookie, token, { ...cookieOptions, maxAge: 300 });
    const response = await auth.api.signInSocial({ headers: c.req.raw.headers, body: { provider: 'provider', callbackURL: '/impersonation/complete', errorCallbackURL: '/', requestSignUp: true }, asResponse: true });
    return passOAuth(c, response);
  });
  app.get('/impersonation/complete', async (c) => {
    const who = await identity(c.req.raw.headers, true); if (!who.isActor) throw new Error('OIDC actor session required');
    const token = getCookie(c, openingCookie); if (!token) throw new Error('Opening cookie required');
    const account = (await pool.query('SELECT "accountId" FROM account WHERE "userId"=$1 AND "providerId"=$2', [who.userId, 'provider'])).rows[0];
    if (!account) throw new Error('Verified provider identity required');
    const opening = await tx(pool, async (db) => {
      const entry = (await db.query('UPDATE qualification_opening SET used_at=now() WHERE cookie_hash=$1 AND used_at IS NULL AND expires_at>now() RETURNING *', [hash(token)])).rows[0];
      if (!entry || !entry.authenticated_at || entry.actor_subject !== account.accountId || Number(entry.auth_time) < Math.floor(new Date(entry.created_at).getTime() / 1000) || new Date(who.session.session.createdAt) < new Date(entry.created_at)) throw new Error('Fresh verified provider credential session for this opening required');
      if (!(await db.query('SELECT subject FROM qualification_actor_allowlist WHERE issuer=$1 AND subject=$2 AND enabled', [providerIssuer, account.accountId])).rowCount) throw new Error('Actor locally revoked');
      return entry;
    });
    // Only this private server call can use Admin impersonation. All public /admin/* are blocked.
    const response = await scope.run({ impersonating: true }, () => auth.api.impersonateUser({ headers: c.req.raw.headers, body: { userId: opening.target_id }, asResponse: true }));
    if (!response.ok) throw new Error('Admin impersonation refused');
    // The official response contains the actual new session; never infer it from the browser's target ID.
    const result = await response.clone().json();
    const delegatedSession = result.session;
    if (!delegatedSession?.id || delegatedSession.userId !== opening.target_id || delegatedSession.impersonatedBy !== who.userId) throw new Error('Actor marker missing');
    const expiresAt = new Date(Math.min(Date.now() + 1800000, new Date(opening.created_at).getTime() + 1800000));
    await tx(pool, async (db) => {
      await db.query('UPDATE session SET "expiresAt"=$2 WHERE id=$1', [delegatedSession.id, expiresAt]);
      await db.query('INSERT INTO qualification_delegation(session_id,actor_user_id,actor_subject,actor_issuer,target_id,expires_at) VALUES($1,$2,$3,$4,$5,$6)', [delegatedSession.id, who.userId, account.accountId, providerIssuer, opening.target_id, expiresAt]);
      // Eliminate the intermediate actor session; ending impersonation always signs out locally.
      await db.query('DELETE FROM session WHERE id=$1', [who.sessionId]);
    });
    deleteCookie(c, openingCookie, cookieOptions);
    await audit('impersonation.opened', { userId: opening.target_id, actorUserId: who.userId, actorSubject: account.accountId }, `absolute expiry ${expiresAt.toISOString()}`);
    return passResponse(c, response);
  });
  app.post('/sessions/revoke', async (c) => {
    const who = await adminIdentity(c); const form = await c.req.parseBody();
    const result = await pool.query('DELETE FROM session WHERE id=$1 RETURNING id', [String(form.sessionId)]);
    if (!result.rowCount) throw new Error('No such local session');
    await audit('session.revoked', who, result.rows[0].id); return c.redirect('/');
  });
  app.post('/actors/toggle', async (c) => {
    const who = await adminIdentity(c);
    await pool.query('UPDATE qualification_actor_allowlist SET enabled=NOT enabled WHERE issuer=$1 AND subject=$2', [providerIssuer, actor.id]);
    await audit('actor.authorization.toggled', who, actor.id); return c.redirect('/');
  });
  app.post('/scenario/expire-current', async (c) => {
    const who = await identity(c.req.raw.headers); if (!who.impersonated) throw new Error('Only delegated session can be expired by this control');
    await pool.query('UPDATE qualification_delegation SET expires_at=now() WHERE session_id=$1', [who.sessionId]);
    await pool.query('UPDATE session SET "expiresAt"=now() WHERE id=$1', [who.sessionId]);
    await audit('scenario.session.expired', who); return c.redirect('/');
  });
  async function changeMember(c, departure) {
    const who = await adminIdentity(c); const form = await c.req.parseBody(); const target = String(form.target); const role = String(form.role);
    await tx(pool, async (db) => {
      await db.query("SELECT pg_advisory_xact_lock(hashtext('qualification-membership'))");
      const member = (await db.query('SELECT m.*,u.email FROM qualification_member m JOIN "user" u ON u.id=m.user_id WHERE user_id=$1 AND departed_at IS NULL FOR UPDATE', [target])).rows[0];
      if (!member) throw new Error('Active local member required');
      if (departure && String(form.confirmationEmail || '').trim().toLowerCase() !== member.email.toLowerCase()) throw new Error('Exact nominative email confirmation required');
      if (!departure && !['member', 'admin'].includes(role)) throw new Error('Invalid role');
      if (member.role === 'admin' && (departure || role !== 'admin')) {
        const count = (await db.query("SELECT count(*)::int AS n FROM qualification_member WHERE role='admin' AND departed_at IS NULL")).rows[0].n;
        if (count <= 1) throw new Error('Last administrator cannot depart or be demoted');
      }
      if (departure) {
        await db.query('UPDATE qualification_member SET departed_at=now() WHERE user_id=$1', [target]);
        await db.query('INSERT INTO qualification_departure(user_id) VALUES($1) ON CONFLICT DO NOTHING', [target]);
        await db.query('DELETE FROM qualification_tool_grant WHERE user_id=$1', [target]);
        await db.query('DELETE FROM qualification_tool_flow WHERE user_id=$1', [target]);
        await db.query('DELETE FROM session WHERE "userId"=$1', [target]);
        await db.query('DELETE FROM account WHERE "userId"=$1', [target]);
        const anonymizedEmail = `departed-${target}@qualification.invalid`;
        await db.query('UPDATE "user" SET email=$2,name=$3,image=NULL,"emailVerified"=false,"updatedAt"=now() WHERE id=$1', [target, anonymizedEmail, 'Departed member']);
        await db.query('UPDATE qualification_invite SET email=$2,invalidated_at=COALESCE(invalidated_at,now()) WHERE lower(email)=lower($1)', [member.email, anonymizedEmail]);
        await db.query('UPDATE qualification_opening SET used_at=COALESCE(used_at,now()) WHERE target_id=$1', [target]);
        await db.query("UPDATE qualification_audit SET detail=replace(detail,$1,'[deleted email]') WHERE strpos(detail,$1)>0", [member.email]);
        await db.query("UPDATE qualification_audit SET detail='[personal account detail removed after departure]' WHERE user_id=$1 AND action LIKE 'tools.%'", [target]);
      } else await db.query('UPDATE qualification_member SET role=$2 WHERE user_id=$1', [target, role]);
    });
    await audit(departure ? 'member.permanently_departed' : 'member.role.changed', who, target); return c.redirect('/');
  }
  app.post('/members/depart', (c) => changeMember(c, true));
  app.post('/members/role', (c) => changeMember(c, false));
  app.post('/jobs/start', async (c) => {
    const who = await identity(c.req.raw.headers); const id = randomUUID();
    await pool.query("INSERT INTO qualification_job(id,session_id,user_id,actor_user_id,actor_subject,state) VALUES($1,$2,$3,$4,$5,'running')", [id, who.sessionId, who.userId, who.actorUserId, who.actorSubject]);
    await audit('job.started', who, id);
    setTimeout(async () => {
      try {
        // Re-read session, local membership, actor authorization and absolute expiry before committing.
        await tx(pool, async (db) => {
          // Serialize the commit boundary with session revocation/departure.
          await db.query('SELECT id FROM session WHERE id=$1 FOR UPDATE', [who.sessionId]);
          const current = await identityBySession(who.sessionId, false, db);
          if (current.userId !== who.userId || current.actorUserId !== who.actorUserId || current.actorSubject !== who.actorSubject) throw new Error('Actor changed');
          await db.query("UPDATE qualification_job SET state='committed synthetic action',completed_at=now() WHERE id=$1", [id]);
          await db.query('INSERT INTO qualification_audit(action,user_id,actor_user_id,actor_subject,detail) VALUES($1,$2,$3,$4,$5)', ['job.committed', current.userId, current.actorUserId, current.actorSubject, id]);
        });
      } catch {
        await pool.query("UPDATE qualification_job SET state='refused: session revoked, expired, departed, or authorization removed',completed_at=now() WHERE id=$1", [id]);
        await audit('job.refused', who, id);
      }
    }, 8000);
    return c.redirect('/');
  });
  const toolsScopes = ['openid', 'email', 'profile'];
  if (env.QUAL_GOOGLE_TOOLS_SCOPES && env.QUAL_GOOGLE_TOOLS_SCOPES !== 'identity') throw new Error('Only identity consent is authorized for this qualification.');
  const toolKey = createHash('sha256').update(secrets[index]).update('tool-grant-encryption').digest();
  function seal(tokens) {
    const iv = randomBytes(12); const cipher = createCipheriv('aes-256-gcm', toolKey, iv);
    const body = Buffer.concat([cipher.update(JSON.stringify(tokens), 'utf8'), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
  }
  function unseal(value) {
    const data = Buffer.from(value, 'base64url'); const decipher = createDecipheriv('aes-256-gcm', toolKey, data.subarray(0, 12));
    decipher.setAuthTag(data.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8'));
  }
  function googleToolsClient() {
    if (!googleToolsEnabled) throw new Error('Separate Google tools client is not configured');
    return new OAuth2Client(env.GOOGLE_TOOLS_CLIENT_ID, env.GOOGLE_TOOLS_CLIENT_SECRET, `${origin}/tools/callback/google`);
  }
  function toolsUI() {
    if (!googleToolsEnabled) return '<p>Separate tools client not configured. No OAuth is simulated.</p>';
    return '<p><strong>Identité du compte outils — autorisation Workspace non exercée.</strong> Identity scopes only (openid, email, profile). No Drive API, no file access, no Google MCP. A recorded identity grant is not evidence that tools have permission to run.</p>'
      + action('/tools/connect', 'Choose optional tools-account identity (Google)')
      + action('/tools/disconnect', 'Disconnect locally — preserve Hyperdesk login')
      + action('/tools/revoke-google', 'Revoke Google project grants AND disconnect locally', input('confirmation', 'Type REVOKE PROJECT GRANTS'));
  }
  async function toolOwner(c) {
    const who = await identity(c.req.raw.headers);
    if (who.impersonated) throw new Error('Consent requires the real member, not a provider impersonation');
    return who;
  }
  app.post('/tools/connect', async (c) => {
    const who = await toolOwner(c); const client = googleToolsClient();
    const state = random(); const cookie = random(); const nonce = random();
    const { codeVerifier, codeChallenge } = await client.generateCodeVerifierAsync();
    await pool.query('INSERT INTO qualification_tool_flow(state_hash,user_id,session_id,cookie_hash,verifier,nonce) VALUES($1,$2,$3,$4,$5,$6)', [hash(state), who.userId, who.sessionId, hash(cookie), codeVerifier, nonce]);
    setCookie(c, toolCookie, cookie, { ...cookieOptions, maxAge: 300 });
    const url = client.generateAuthUrl({ access_type: 'offline', scope: toolsScopes, state, nonce,
      code_challenge: codeChallenge, code_challenge_method: 'S256', prompt: 'consent select_account',
      include_granted_scopes: false });
    await audit('tools.identity.authorization.started', who, 'identity only; no Workspace permissions');
    return c.redirect(url);
  });
  app.get('/tools/callback/google', async (c) => {
    const who = await toolOwner(c); const cookie = getCookie(c, toolCookie); const state = c.req.query('state');
    if (!cookie || !state) throw new Error('State and browser binding required');
    // Consume before exchange, bound to this exact instance, browser, effective member and current session.
    const flow = (await pool.query('DELETE FROM qualification_tool_flow WHERE state_hash=$1 AND cookie_hash=$2 AND user_id=$3 AND session_id=$4 AND expires_at>now() RETURNING *', [hash(state), hash(cookie), who.userId, who.sessionId])).rows[0];
    if (!flow) throw new Error('Unknown, used, expired, wrong-user or wrong-instance callback');
    deleteCookie(c, toolCookie, cookieOptions);
    if (c.req.query('error')) { await audit('tools.identity.authorization.refused', who, 'Hyperdesk login preserved'); return c.redirect('/'); }
    const code = c.req.query('code'); if (!code) throw new Error('Authorization code required');
    const client = googleToolsClient();
    const { tokens } = await client.getToken({ code, codeVerifier: flow.verifier, redirect_uri: `${origin}/tools/callback/google` });
    if (!tokens.id_token) throw new Error('Verified tool account ID token required');
    const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: env.GOOGLE_TOOLS_CLIENT_ID });
    const claims = ticket.getPayload();
    if (!claims?.sub || claims.nonce !== flow.nonce || claims.email_verified !== true || !claims.email) throw new Error('Tool identity/nonce verification failed');
    const member = (await pool.query('SELECT method FROM qualification_member WHERE user_id=$1 AND departed_at IS NULL', [who.userId])).rows[0];
    if (!member) throw new Error('Active local member required');
    if (member.method === 'google') {
      const login = (await pool.query('SELECT "accountId" FROM account WHERE "userId"=$1 AND "providerId"=$2', [who.userId, 'google'])).rows[0];
      if (!login || login.accountId !== claims.sub) throw new Error('Google-login user must authorize the exact same stable Google subject for tools');
    }
    // Recheck session after the remote exchange; logout/revoke/departure during consent must win.
    await tx(pool, async (db) => {
      const live = (await db.query('SELECT id FROM session WHERE id=$1 AND "userId"=$2 AND "expiresAt">now() FOR UPDATE', [who.sessionId, who.userId])).rowCount;
      const active = (await db.query('SELECT user_id FROM qualification_member WHERE user_id=$1 AND departed_at IS NULL FOR UPDATE', [who.userId])).rowCount;
      if (!live || !active) throw new Error('Local access revoked during authorization');
      await db.query('INSERT INTO qualification_tool_grant(user_id,subject,email,encrypted_tokens,scopes) VALUES($1,$2,$3,$4,$5) ON CONFLICT(user_id) DO UPDATE SET subject=EXCLUDED.subject,email=EXCLUDED.email,encrypted_tokens=EXCLUDED.encrypted_tokens,scopes=EXCLUDED.scopes,connected_at=now()', [who.userId, claims.sub, claims.email, seal(tokens), toolsScopes.join(' ')]);
    });
    await audit('tools.identity.grant.recorded', who, `subject=${claims.sub}; identity only; Workspace not exercised`);
    return c.redirect('/');
  });
  app.post('/tools/disconnect', async (c) => {
    const who = await toolOwner(c);
    await pool.query('DELETE FROM qualification_tool_grant WHERE user_id=$1', [who.userId]);
    await pool.query('DELETE FROM qualification_tool_flow WHERE user_id=$1', [who.userId]);
    await audit('tools.disconnected.locally', who, 'Login account and Google project authorization unchanged');
    return c.redirect('/');
  });
  app.post('/tools/revoke-google', async (c) => {
    const who = await toolOwner(c); const form = await c.req.parseBody();
    if (form.confirmation !== 'REVOKE PROJECT GRANTS') throw new Error('Explicit project-wide revocation confirmation required');
    const grant = (await pool.query('DELETE FROM qualification_tool_grant WHERE user_id=$1 RETURNING encrypted_tokens', [who.userId])).rows[0];
    await pool.query('DELETE FROM qualification_tool_flow WHERE user_id=$1', [who.userId]);
    if (!grant) throw new Error('No local tools grant');
    const tokens = unseal(grant.encrypted_tokens);
    const token = tokens.refresh_token || tokens.access_token;
    if (!token) throw new Error('No revocable Google token');
    try {
      await googleToolsClient().revokeToken(token);
      await audit('tools.google.project.revoked', who, 'Other clients and instances in the same project may require new authorization; Hyperdesk login account retained');
    } catch {
      await audit('tools.google.revoke.failed', who, 'Local disconnect completed; Google-side revocation NOT proven');
    }
    return c.redirect('/');
  });
  app.all('/api/auth/*', async (c) => {
    const path = new URL(c.req.url).pathname.replace('/api/auth', '');
    // A closed surface also blocks direct signup, linking, arbitrary admin impersonation, user deletion and set-role.
    if (!['/callback/google', '/callback/provider'].includes(path)) return c.text('Auth endpoint deliberately not exposed; use controlled server actions', 403);
    const token = getCookie(c, openingCookie);
    const opening = token ? (await pool.query('SELECT * FROM qualification_opening WHERE cookie_hash=$1 AND used_at IS NULL AND expires_at>now()', [hash(token)])).rows[0] : null;
    return scope.run({ inviteToken: getCookie(c, inviteCookie), opening }, () => auth.handler(c.req.raw));
  });
  servers.push(serve({ fetch: app.fetch, hostname: '127.0.0.1', port }));
}
