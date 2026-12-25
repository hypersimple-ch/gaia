import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import { tenantApp } from '../dist/app.js';
import { googleBrokerFetch } from '../dist/google-broker-client.js';
import { googleLoginBroker } from '../dist/google-login.js';
import { googleLogin } from '../../provider/src/google-login.ts';
import { createGoogleBroker } from '../../provider/src/google-broker.ts';
import { startLocalGoogleBroker } from '../../provider/src/local-google-broker.ts';
import { migrate } from '../dist/migrate.js';
import { email, googleIdentityFixture } from '../../provider/test/google-identity-fixture.mjs';

const secret = 'regression-only-auth-secret-shared-deliberately';
const provisionSecret = 'regression-only-provision-secret';
const password = 'Alpine-passphrase-one';
const branding = { name: 'Alpine', color: '#315c49', email };

const gaiaOrigin = 'https://gaia.test';
const registered = new Set();
const broker = createGoogleBroker(gaiaOrigin, googleIdentityFixture(), async (origin, authorization) =>
  registered.has(origin) && authorization === `Bearer ${provisionSecret}`);

async function brokerCallback(space, start, code) {
  const url = (await start.json()).url;
  const authorize = await broker(new Request(url));
  assert.equal(authorize.status, 302);
  const target = new URL(authorize.headers.get('location'));
  const proof = await space.request(target.pathname + target.search, undefined, cookies(start));
  assert.equal(proof.status, 302);
  const google = await broker(new Request(proof.headers.get('location'), { headers: { cookie: cookies(authorize) } }));
  assert.equal(google.status, 302);
  const state = new URL(google.headers.get('location')).searchParams.get('state');
  const callback = await broker(new Request(`${gaiaOrigin}/api/google/callback?code=${code}&state=${state}`, { headers: { cookie: cookies(authorize) } }));
  assert.equal(callback.status, 302);
  const result = new URL(callback.headers.get('location'));
  return result.pathname + result.search;
}

async function tenant(t, origin, enabled) {
  assert.ok(process.env.TEST_DATABASE_URL, 'Set TEST_DATABASE_URL to a disposable PostgreSQL server/role with CREATEDB');
  const admin = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL });
  const name = `gaia_test_${randomUUID().replaceAll('-', '')}`;
  await admin.query(`CREATE DATABASE ${name}`);
  const url = new URL(process.env.TEST_DATABASE_URL);
  url.pathname = `/${name}`;
  const db = new Kysely({ dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString: url.href }) }) });
  t.after(async () => {
    await db.destroy();
    await admin.query(`DROP DATABASE ${name}`);
    await admin.end();
  });
  await migrate(db, origin, secret);
  registered.add(origin);
  t.after(() => registered.delete(origin));
  let brokerAvailable = true;
  const client = googleLoginBroker(gaiaOrigin, origin, provisionSecret, (url, init) => {
    if (!brokerAvailable) throw new Error('Broker unavailable');
    return broker(new Request(url, init));
  });
  const app = tenantApp(db, origin, secret, provisionSecret, client);
  const request = (path, body, cookie, authorization) => app.request(`${origin}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { origin, ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(cookie ? { cookie } : {}), ...(authorization ? { authorization } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const provision = await request('/api/provision', branding, undefined, `Bearer ${provisionSecret}`);
  assert.equal(provision.status, 200);
  if (enabled) assert.equal((await request('/api/auth/google/setting', { google: true, revision: 0 }, undefined, `Bearer ${provisionSecret}`)).status, 200);
  const { invitationUrl } = await provision.json();
  const token = new URLSearchParams(new URL(invitationUrl).hash.slice(1)).get('token');
  return { request, token, origin, stopBroker: () => { brokerAvailable = false; } };
}

const cookies = (response) => response.headers.getSetCookie().map((cookie) => cookie.split(';', 1)[0]).join('; ');

async function signIn(space, code, token) {
  const start = await space.request('/api/auth/google/start', token ? { token } : {});
  assert.equal(start.status, 200, await start.clone().text());
  const callback = await brokerCallback(space, start, code);
  return space.request(callback, undefined, cookies(start));
}

test('Google admission is invitation-bound and returning login uses only the stable identity within its space', async (t) => {
  const alpine = await tenant(t, 'https://alpine.test', true);
  const leman = await tenant(t, 'https://leman.test', false);
  assert.deepEqual(await (await alpine.request('/api/auth/methods')).json(), { google: true });
  assert.deepEqual(await (await leman.request('/api/auth/methods')).json(), { google: false });
  const disabled = await leman.request('/api/auth/google/start', { token: leman.token });
  assert.equal(disabled.status, 404);
  assert.equal((await disabled.json()).code, 'google_login_disabled');
  for (const [code, token] of [['valid', undefined], ['wrong-email', alpine.token], ['unverified', alpine.token]]) {
    const refused = await signIn(alpine, code, token);
    assert.equal(refused.headers.get('location'), token
      ? `${alpine.origin}/invitation?google=refused`
      : `${alpine.origin}/connexion?google=refused`);
    assert.equal((await alpine.request('/api/me', undefined, cookies(refused))).status, 401);
    assert.deepEqual(await (await alpine.request('/api/invitations/preview', { token: alpine.token })).json(), { email });
  }
  const accepted = await signIn(alpine, 'valid', alpine.token);
  assert.equal(accepted.headers.get('location'), alpine.origin);
  const session = cookies(accepted);
  assert.deepEqual(await (await alpine.request('/api/me', undefined, session)).json(), { email, role: 'admin', designer: false, feedbackEnabled: false });
  assert.equal((await alpine.request('/api/invitations/preview', { token: alpine.token })).status, 404);
  const consumed = await alpine.request('/api/auth/google/start', { token: alpine.token });
  assert.equal(consumed.status, 404);
  assert.equal((await consumed.json()).code, 'invalid_invitation');
  assert.notEqual((await alpine.request('/api/auth/sign-in/email', { email, password })).status, 200);
  assert.equal((await leman.request('/api/me', undefined, session)).status, 401);
  const returning = await signIn(alpine, 'renamed');
  assert.deepEqual(await (await alpine.request('/api/me', undefined, cookies(returning))).json(), { email, role: 'admin', designer: false, feedbackEnabled: false });
  assert.equal((await signIn(alpine, 'other-subject')).headers.get('location'), `${alpine.origin}/connexion?google=refused`);
  const duplicate = await alpine.request('/api/admin/invitations', {
    email: 'other@example.test', role: 'member', designer: true,
  }, session);
  assert.equal(duplicate.status, 201);
  const secondToken = new URLSearchParams(new URL((await duplicate.json()).invitationUrl).hash.slice(1)).get('token');
  const reusedSubject = await signIn(alpine, 'renamed', secondToken);
  assert.equal(reusedSubject.headers.get('location'), `${alpine.origin}/invitation?google=refused`);
  assert.deepEqual(await (await alpine.request('/api/invitations/preview', { token: secondToken })).json(), { email: 'other@example.test' });
  const invitedMember = await signIn(alpine, 'other-valid', secondToken);
  assert.deepEqual(await (await alpine.request('/api/me', undefined, cookies(invitedMember))).json(),
    { email: 'other@example.test', role: 'member', designer: true, feedbackEnabled: false });

  const independent = await tenant(t, 'https://independent.test', true);
  const independentLogin = await signIn(independent, 'valid', independent.token);
  assert.deepEqual(await (await independent.request('/api/me', undefined, cookies(independentLogin))).json(),
    { email, role: 'admin', designer: false, feedbackEnabled: false });
  assert.equal((await independent.request('/api/me', undefined, session)).status, 401);
  assert.equal((await alpine.request('/api/me', undefined, cookies(independentLogin))).status, 401);

  assert.equal((await leman.request('/api/invitations/accept', { token: leman.token, password })).status, 204);
  const passwordLogin = await leman.request('/api/auth/sign-in/email', { email, password });
  assert.equal(passwordLogin.status, 200);
  assert.deepEqual(await (await leman.request('/api/me', undefined, cookies(passwordLogin))).json(), { email, role: 'admin', designer: false, feedbackEnabled: false });
  const setting = '/api/auth/google/setting';
  const authorization = `Bearer ${provisionSecret}`;
  assert.equal((await alpine.request(setting, { google: false, revision: 1 }, session)).status, 401);
  assert.equal((await alpine.request(setting, { google: false, revision: 1 }, undefined, authorization)).status, 200);
  assert.deepEqual(await (await alpine.request('/api/auth/methods')).json(), { google: false });
  assert.equal((await alpine.request('/api/auth/google/start', {})).status, 404);
  assert.equal((await alpine.request('/api/me', undefined, session)).status, 200);
  assert.equal((await alpine.request(setting, { google: true, revision: 2 }, undefined, authorization)).status, 200);
  assert.deepEqual(await (await alpine.request('/api/me', undefined, cookies(await signIn(alpine, 'renamed')))).json(),
    { email, role: 'admin', designer: false, feedbackEnabled: false });
  assert.equal((await leman.request('/api/auth/sign-in/email', { email, password })).status, 200);
  alpine.stopBroker();
  assert.equal((await alpine.request('/api/auth/google/start', {})).status, 503);
  assert.equal((await alpine.request('/api/me', undefined, session)).status, 200);
  leman.stopBroker();
  assert.equal((await leman.request('/api/auth/sign-in/email', { email, password })).status, 200);
});

test('two simultaneous admissions of the same pending invitation create only one Google-bound member', async (t) => {
  const space = await tenant(t, 'https://admission-race.test', true);
  const results = await Promise.all([
    signIn(space, 'valid', space.token),
    signIn(space, 'valid', space.token),
  ]);
  const accepted = results.filter(response => response.headers.get('location') === space.origin);
  assert.equal(accepted.length, 1);
  const refused = results.find(response => response !== accepted[0]);
  assert.equal(refused.headers.get('location'), `${space.origin}/invitation?google=refused`);
  assert.equal((await space.request('/api/me', undefined, cookies(refused))).status, 401);
  const session = cookies(accepted[0]);
  assert.deepEqual(await (await space.request('/api/me', undefined, session)).json(), { email, role: 'admin', designer: false, feedbackEnabled: false });
  assert.equal((await space.request('/api/invitations/preview', { token: space.token })).status, 404);
  const returning = await signIn(space, 'renamed');
  assert.deepEqual(await (await space.request('/api/me', undefined, cookies(returning))).json(), { email, role: 'admin', designer: false, feedbackEnabled: false });
});

test('a transfer cannot open a tenant session in another browser, another space, or a second time', async (t) => {
  const alpine = await tenant(t, 'https://alpine-replay.test', true);
  const leman = await tenant(t, 'https://leman-replay.test', true);
  const start = await alpine.request('/api/auth/google/start', { token: alpine.token });
  assert.equal(start.status, 200);
  const stolenUrl = (await start.clone().json()).url;
  const otherBrowser = await broker(new Request(stolenUrl));
  const challenge = new URL(otherBrowser.headers.get('location'));
  const refusal = await alpine.request(challenge.pathname + challenge.search);
  assert.equal(refusal.headers.get('location'), `${alpine.origin}/connexion?google=refused`);
  const callback = await brokerCallback(alpine, start, 'valid');
  for (const [space, cookie] of [[alpine, undefined], [leman, cookies(start)]]) {
    const refused = await space.request(callback, undefined, cookie);
    assert.equal((await space.request('/api/me', undefined, cookies(refused))).status, 401);
  }
  const accepted = await alpine.request(callback, undefined, cookies(start));
  assert.equal((await alpine.request('/api/me', undefined, cookies(accepted))).status, 200);
  const replayed = await alpine.request(callback, undefined, cookies(start));
  assert.equal((await alpine.request('/api/me', undefined, cookies(replayed))).status, 401);
  assert.equal((await leman.request('/api/invitations/preview', { token: leman.token })).status, 200);
});

test('closing and reopening a space invalidates attempts already authorized by Google without consuming their invitation', async (t) => {
  const space = await tenant(t, 'https://interrupted.test', true);
  const start = await space.request('/api/auth/google/start', { token: space.token });
  assert.equal(start.status, 200);
  const callback = await brokerCallback(space, start, 'valid');
  const setting = '/api/auth/google/setting';
  const authorization = `Bearer ${provisionSecret}`;
  assert.equal((await space.request(setting, { google: false, revision: 1 }, undefined, authorization)).status, 200);
  assert.equal((await space.request(setting, { google: true, revision: 2 }, undefined, authorization)).status, 200);
  const refused = await space.request(callback, undefined, cookies(start));
  assert.equal(refused.headers.get('location'), `${space.origin}/invitation?google=refused`);
  assert.equal((await space.request('/api/me', undefined, cookies(refused))).status, 401);
  assert.equal((await space.request('/api/invitations/preview', { token: space.token })).status, 200);
  const accepted = await signIn(space, 'valid', space.token);
  assert.equal((await space.request('/api/me', undefined, cookies(accepted))).status, 200);
});

test('password admission never becomes a Google login through a matching email', async (t) => {
  const space = await tenant(t, 'https://password.test', true);
  assert.equal((await space.request('/api/invitations/accept', { token: space.token, password })).status, 204);
  const refused = await signIn(space, 'valid');
  assert.equal(refused.headers.get('location'), `${space.origin}/connexion?google=refused`);
  assert.equal((await space.request('/api/me', undefined, cookies(refused))).status, 401);
  assert.equal((await space.request('/api/auth/sign-in/email', { email, password })).status, 200);
});

// One browser cookie jar for a space: every response updates it, as two tabs would share it.
function browser() {
  const jar = new Map();
  return {
    header: () => [...jar].filter(([, value]) => value).map(([name, value]) => `${name}=${value}`).join('; '),
    absorb(response) {
      for (const cookie of response.headers.getSetCookie()) {
        const [pair] = cookie.split(';', 1);
        jar.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1));
      }
    },
  };
}

test('a stale callback from an earlier sign-in does not cancel the sign-in that replaced it', async (t) => {
  const space = await tenant(t, 'https://overlapping.test', true);
  const tabs = browser();
  const send = async (path, body) => {
    const response = await space.request(path, body, tabs.header());
    tabs.absorb(response);
    return response;
  };
  const older = await send('/api/auth/google/start', { token: space.token });
  const earlierCallback = await brokerCallback(space, older, 'valid');
  // Two tabs share one challenge cookie; the second start replaces the first challenge.
  const newer = await send('/api/auth/google/start', { token: space.token });
  const stale = await send(earlierCallback);
  assert.equal(stale.headers.get('location'), `${space.origin}/connexion?google=refused`);
  assert.equal((await send('/api/me')).status, 401);

  const accepted = await send(await brokerCallback(space, newer, 'valid'));
  assert.equal(accepted.headers.get('location'), space.origin);
  assert.deepEqual(await (await send('/api/me')).json(), { email, role: 'admin', designer: false, feedbackEnabled: false });
});

test('Google login client requests identity scopes only', () => {
  const login = googleLogin('https://example.test', 'google-login-client', 'google-login-secret');
  const url = new URL(login.authorizationUrl({ state: 'state', nonce: 'nonce', challenge: 'challenge' }));
  assert.deepEqual(url.searchParams.get('scope').split(' ').sort(), ['email', 'openid']);
  assert.equal(url.searchParams.get('client_id'), 'google-login-client');
  assert.equal(url.searchParams.get('redirect_uri'), 'https://example.test/api/google/callback');
});

test('local broker transport bridges local HTTP brokers without weakening HTTPS origins', async (t) => {
  const localOrigin = 'http://localhost:3100';
  assert.throws(() => googleBrokerFetch('https://gaia.test', 'unix:/tmp/x.sock'), /only allowed for local HTTP/);
  assert.throws(() => googleBrokerFetch('https://gaia.test', 'http://host.docker.internal:3100'), /only allowed for local HTTP/);
  for (const bad of ['http://evil.test:3100', 'unix:relative.sock', 'https://host.docker.internal:3100']) {
    assert.throws(() => googleBrokerFetch(localOrigin, bad), /must be a unix:\/... socket path/);
  }

  const forwarded = [];
  const spy = googleBrokerFetch(localOrigin, 'http://host.docker.internal:3100', async (input) => {
    forwarded.push(String(input));
    const state = 's'.repeat(43);
    return Response.json({ url: `${localOrigin}/api/google/authorize?state=${state}`, state });
  });
  const desktopClient = googleLoginBroker(localOrigin, 'https://desktop.localhost:17731', provisionSecret, spy);
  const started = await desktopClient.start('p'.repeat(43));
  assert.deepEqual(forwarded, ['http://host.docker.internal:3100/api/google/start']);
  assert.equal(started.url, `${localOrigin}/api/google/authorize?state=${'s'.repeat(43)}`);
  assert.ok(desktopClient.authorize('p'.repeat(43), 's'.repeat(43), 'b'.repeat(43)).startsWith(`${localOrigin}/api/google/authorize?`));

  if (process.platform !== 'linux') return;
  assert.ok(process.env.TEST_DATABASE_URL, 'Set TEST_DATABASE_URL to a disposable PostgreSQL server/role with CREATEDB');
  const dir = mkdtempSync(join(tmpdir(), 'gaia-backend-local-broker-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const socketPath = join(dir, 'broker.sock');
  const spaceOrigin = 'https://unix-broker.localhost:17731';
  const localBroker = createGoogleBroker(localOrigin, googleIdentityFixture(), async (origin, authorization) =>
    origin === spaceOrigin && authorization === `Bearer ${provisionSecret}`);
  const local = await startLocalGoogleBroker(localOrigin, () => ({ googleBroker: localBroker }), { socketPath });
  assert.ok(local);
  t.after(() => local.close());

  const adminUrl = new URL(process.env.TEST_DATABASE_URL);
  const admin = new pg.Client({ connectionString: adminUrl.href });
  await admin.connect();
  const name = `gaia_local_broker_${randomUUID().replaceAll('-', '')}`;
  await admin.query(`CREATE DATABASE ${name}`);
  adminUrl.pathname = `/${name}`;
  const db = new Kysely({ dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString: adminUrl.href }) }) });
  t.after(async () => {
    await db.destroy();
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.end();
  });
  await migrate(db, spaceOrigin, secret);

  const client = googleLoginBroker(
    localOrigin,
    spaceOrigin,
    provisionSecret,
    googleBrokerFetch(localOrigin, `unix:${socketPath}`),
  );
  const app = tenantApp(db, spaceOrigin, secret, provisionSecret, client);
  const req = (path, body, cookie, authorization) => app.request(`${spaceOrigin}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      origin: spaceOrigin,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(cookie ? { cookie } : {}),
      ...(authorization ? { authorization } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const provision = await req('/api/provision', branding, undefined, `Bearer ${provisionSecret}`);
  assert.equal(provision.status, 200);
  assert.equal((await req('/api/auth/google/setting', { google: true, revision: 0 }, undefined, `Bearer ${provisionSecret}`)).status, 200);
  const { invitationUrl } = await provision.json();
  const token = new URLSearchParams(new URL(invitationUrl).hash.slice(1)).get('token');

  const start = await req('/api/auth/google/start', { token });
  assert.equal(start.status, 200);
  const startUrl = (await start.clone().json()).url;
  assert.ok(startUrl.startsWith(`${localOrigin}/api/google/authorize?state=`));
  const authorize = await localBroker(new Request(startUrl));
  const target = new URL(authorize.headers.get('location'));
  const proof = await req(target.pathname + target.search, undefined, cookies(start));
  const googleAuth = await localBroker(new Request(proof.headers.get('location'), { headers: { cookie: cookies(authorize) } }));
  const state = new URL(googleAuth.headers.get('location')).searchParams.get('state');
  const callback = await localBroker(new Request(`${localOrigin}/api/google/callback?code=valid&state=${state}`, { headers: { cookie: cookies(authorize) } }));
  const result = new URL(callback.headers.get('location'));
  const accepted = await req(result.pathname + result.search, undefined, cookies(start));
  assert.equal(accepted.headers.get('location'), spaceOrigin);
  assert.deepEqual(await (await req('/api/me', undefined, cookies(accepted))).json(),
    { email, role: 'admin', designer: false, feedbackEnabled: false });
});
