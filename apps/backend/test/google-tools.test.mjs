import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import { tenantApp } from '../dist/app.js';
import { googleLoginBroker } from '../dist/google-login.js';
import { googleToolsBrokerClient } from '../dist/google-tools.js';
import { createGoogleBroker } from '../../provider/src/google-broker.ts';
import { createGoogleToolsBroker, GoogleToolsRevokedError } from '../../provider/src/google-tools-broker.ts';
import { migrate } from '../dist/migrate.js';
import { email, googleIdentityFixture } from '../../provider/test/google-identity-fixture.mjs';

const secret = 'regression-only-auth-secret-shared-deliberately';
const provisionSecret = 'regression-only-provision-secret';
const password = 'Alpine-passphrase-one';
const branding = { name: 'Alpine', logoUrl: '/gaia.svg', color: '#315c49', email };
const gaiaOrigin = 'https://gaia.test';

const registered = new Set();
const authCheck = async (origin, authorization) => registered.has(origin) && authorization === `Bearer ${provisionSecret}`;

function createToolsIdentityFixture() {
  let forceMissingScope = false;
  let forceRevoked = false;
  let forceRefreshNarrowScopes = false;
  let expiresInMs = 3600_000;
  let omittedRefreshOnReauth = false;
  const fixture = {
    authorizationUrl({ state, scopes }) {
      const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      url.searchParams.set('state', state);
      url.searchParams.set('scope', scopes.join(' '));
      return url.href;
    },
    async exchange({ code }) {
      if (code === 'oauth-fail') throw new Error('OAuth failed');
      const isOther = code === 'other-account';
      const accountEmail = isOther ? 'other-tools@example.test' : code === 'renamed-google' ? 'renamed@example.test' : email;
      const subject = isOther ? 'google-other' : 'google-ada';
      const scopes = forceMissingScope
        ? ['openid', 'email']
        : ['openid', 'https://www.googleapis.com/auth/userinfo.email',
          'https://www.googleapis.com/auth/drive.readonly',
          'https://www.googleapis.com/auth/documents',
          'https://www.googleapis.com/auth/drive.file',
          'https://www.googleapis.com/auth/gmail.modify',
          'https://www.googleapis.com/auth/spreadsheets'];
      const actualScopes = code === 'partial-drive-only'
        ? ['openid', 'https://www.googleapis.com/auth/userinfo.email', 'https://www.googleapis.com/auth/drive.readonly']
        : scopes;
      return {
        email: accountEmail,
        subject,
        accessToken: `ya29.token.${subject}.${code}`,
        refreshToken: omittedRefreshOnReauth ? undefined : `1//refresh.${subject}.${code}`,
        expiresAt: new Date(Date.now() + expiresInMs).toISOString(),
        scopes: actualScopes,
      };
    },
    async refresh({ refreshToken }) {
      if (forceRevoked) throw new GoogleToolsRevokedError();
      return {
        accessToken: `ya29.refreshed.${refreshToken}`,
        refreshToken: `${refreshToken}.rotated`,
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        ...(forceRefreshNarrowScopes ? { scopes: ['openid', 'email'] } : {}),
      };
    },
  };
  return {
    fixture,
    setMissingScope(v) { forceMissingScope = v; },
    setRevoked(v) { forceRevoked = v; },
    setRefreshNarrowScopes(v) { forceRefreshNarrowScopes = v; },
    setExpiresInMs(v) { expiresInMs = v; },
    setOmittedRefreshOnReauth(v) { omittedRefreshOnReauth = v; },
  };
}

const loginBroker = createGoogleBroker(gaiaOrigin, googleIdentityFixture(), authCheck);

async function brokerLoginCallback(space, start, code) {
  const url = (await start.json()).url;
  const authorize = await loginBroker(new Request(url));
  const target = new URL(authorize.headers.get('location'));
  const proof = await space.request(target.pathname + target.search, undefined, cookies(start));
  const google = await loginBroker(new Request(proof.headers.get('location'), { headers: { cookie: cookies(authorize) } }));
  const state = new URL(google.headers.get('location')).searchParams.get('state');
  const callback = await loginBroker(new Request(`${gaiaOrigin}/api/google/callback?code=${code}&state=${state}`, {
    headers: { cookie: cookies(authorize) },
  }));
  const result = new URL(callback.headers.get('location'));
  return result.pathname + result.search;
}

async function brokerToolsCallback(toolsBroker, space, start, sessionCookie, code, cancel = false) {
  const url = (await start.json()).url;
  const authorize = await toolsBroker(new Request(url));
  assert.equal(authorize.status, 302);
  const target = new URL(authorize.headers.get('location'));
  const proof = await space.request(target.pathname + target.search, undefined, mergeCookies(sessionCookie, cookies(start)));
  assert.equal(proof.status, 302);
  const google = await toolsBroker(new Request(proof.headers.get('location'), { headers: { cookie: cookies(authorize) } }));
  assert.equal(google.status, 302);
  const state = new URL(google.headers.get('location')).searchParams.get('state');
  const qs = cancel ? `error=access_denied&state=${state}` : `code=${code}&state=${state}`;
  const callback = await toolsBroker(new Request(`${gaiaOrigin}/api/google-tools/callback?${qs}`, {
    headers: { cookie: cookies(authorize) },
  }));
  assert.equal(callback.status, 302);
  const result = new URL(callback.headers.get('location'));
  return result.pathname + result.search;
}

const cookies = (response) => response.headers.getSetCookie().map((cookie) => cookie.split(';', 1)[0]).join('; ');
const mergeCookies = (...cookieHeaders) => {
  const map = new Map();
  for (const header of cookieHeaders) {
    for (const part of header.split(';').map((s) => s.trim()).filter(Boolean)) {
      const idx = part.indexOf('=');
      if (idx > 0) map.set(part.slice(0, idx), part.slice(idx + 1));
    }
  }
  return Array.from(map.entries()).map(([k, v]) => `${k}=${v}`).join('; ');
};

async function tenant(t, origin, toolsFixture) {
  assert.ok(process.env.TEST_DATABASE_URL, 'Set TEST_DATABASE_URL to a disposable PostgreSQL server/role with CREATEDB');
  const admin = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL });
  const name = `gaia_tools_test_${randomUUID().replaceAll('-', '')}`;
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

  const toolsBroker = createGoogleToolsBroker(gaiaOrigin, toolsFixture.fixture, authCheck);
  const loginClient = googleLoginBroker(gaiaOrigin, origin, provisionSecret, (u, init) => loginBroker(new Request(u, init)));
  const toolsClient = googleToolsBrokerClient(gaiaOrigin, origin, provisionSecret, (u, init) => toolsBroker(new Request(u, init)));
  const app = tenantApp(db, origin, secret, provisionSecret, loginClient, undefined, { googleToolsBroker: toolsClient });

  const request = (path, body, cookie, authorization, method) => app.request(`${origin}${path}`, {
    method: method ?? (body === undefined ? 'GET' : 'POST'),
    headers: {
      origin,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(cookie ? { cookie } : {}),
      ...(authorization ? { authorization } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

  const provision = await request('/api/provision', branding, undefined, `Bearer ${provisionSecret}`);
  assert.equal(provision.status, 200);
  const { invitationUrl } = await provision.json();
  const token = new URLSearchParams(new URL(invitationUrl).hash.slice(1)).get('token');
  return { db, app, request, token, origin, toolsBroker };
}

test('provider capabilities default off, update with optimistic concurrency, and require bearer auth', async (t) => {
  const toolsFixture = createToolsIdentityFixture();
  const alpine = await tenant(t, 'https://alpine-cap.test', toolsFixture);
  const auth = `Bearer ${provisionSecret}`;

  assert.equal((await alpine.request('/api/google-tools/capabilities')).status, 401);
  const initial = await alpine.request('/api/google-tools/capabilities', undefined, undefined, auth);
  assert.equal(initial.status, 200);
  assert.deepEqual(await initial.json(), {
    capabilities: { drive_read: false, docs: false, gmail: false, sheets: false },
    revision: 0,
  });

  const updated = await alpine.request('/api/google-tools/capabilities', {
    capability: 'drive_read', enabled: true, revision: 0,
  }, undefined, auth, 'PUT');
  assert.equal(updated.status, 200);
  assert.deepEqual(await updated.json(), {
    capabilities: { drive_read: true, docs: false, gmail: false, sheets: false },
    revision: 1,
    aborted: 0,
  });

  // Stale revision returns 409.
  const stale = await alpine.request('/api/google-tools/capabilities', {
    capability: 'docs', enabled: true, revision: 0,
  }, undefined, auth, 'PUT');
  assert.equal(stale.status, 409);
});

test('Google-login user must connect the same Google subject, while password-login user can connect another account, isolated per user and instance', async (t) => {
  const toolsFixture = createToolsIdentityFixture();
  const alpine = await tenant(t, 'https://alpine-tools.test', toolsFixture);
  const leman = await tenant(t, 'https://leman-tools.test', toolsFixture);
  const auth = `Bearer ${provisionSecret}`;

  // Enable Google login on alpine and drive_read on both spaces.
  assert.equal((await alpine.request('/api/auth/google/setting', { google: true, revision: 0 }, undefined, auth)).status, 200);
  assert.equal((await alpine.request('/api/google-tools/capabilities', { capability: 'drive_read', enabled: true, revision: 0 }, undefined, auth, 'PUT')).status, 200);
  assert.equal((await leman.request('/api/google-tools/capabilities', { capability: 'drive_read', enabled: true, revision: 0 }, undefined, auth, 'PUT')).status, 200);

  // Unauthenticated settings read -> 401.
  assert.equal((await alpine.request('/api/settings/google-tools')).status, 401);

  // Sign in admin on alpine via Google login (`google-ada`).
  const loginStart = await alpine.request('/api/auth/google/start', { token: alpine.token });
  const loginCb = await brokerLoginCallback(alpine, loginStart, 'valid');
  const loginRes = await alpine.request(loginCb, undefined, cookies(loginStart));
  const alpineSession = cookies(loginRes);

  // Invite second member on alpine (password login).
  const inviteRes = await alpine.request('/api/admin/invitations', { email: 'colleague@example.test', role: 'member', designer: false }, alpineSession);
  assert.equal(inviteRes.status, 201);
  const colleagueToken = new URLSearchParams(new URL((await inviteRes.json()).invitationUrl).hash.slice(1)).get('token');
  assert.equal((await alpine.request('/api/invitations/accept', { token: colleagueToken, password })).status, 204);
  const colleagueLogin = await alpine.request('/api/auth/sign-in/email', { email: 'colleague@example.test', password });
  const colleagueSession = cookies(colleagueLogin);

  // Sign in admin on leman via password.
  assert.equal((await leman.request('/api/invitations/accept', { token: leman.token, password })).status, 204);
  const lemanLogin = await leman.request('/api/auth/sign-in/email', { email, password });
  const lemanSession = cookies(lemanLogin);

  // Initial settings view for alpine admin.
  const initialView = await (await alpine.request('/api/settings/google-tools', undefined, alpineSession)).json();
  assert.deepEqual(initialView, {
    capabilities: ['drive_read'],
    status: 'disconnected',
    accountEmail: null,
    loginEmail: email,
  });

  // Wrong Google account for Google-login user -> rejected, nothing stored.
  const wrongStart = await alpine.request('/api/google-tools/start', {}, alpineSession);
  assert.equal(wrongStart.status, 200);
  const wrongCb = await brokerToolsCallback(alpine.toolsBroker, alpine, wrongStart, alpineSession, 'other-account');
  const wrongRes = await alpine.request(wrongCb, undefined, mergeCookies(alpineSession, cookies(wrongStart)));
  assert.equal(wrongRes.headers.get('location'), `${alpine.origin}/reglages?google_tools=wrong_account`);
  const afterWrong = await (await alpine.request('/api/settings/google-tools', undefined, alpineSession)).json();
  assert.equal(afterWrong.status, 'disconnected');
  assert.equal(afterWrong.accountEmail, null);

  // Cancelled OAuth -> failed, Gaia session intact.
  const cancelStart = await alpine.request('/api/google-tools/start', {}, alpineSession);
  const cancelCb = await brokerToolsCallback(alpine.toolsBroker, alpine, cancelStart, alpineSession, 'ignored', true);
  const cancelRes = await alpine.request(cancelCb, undefined, mergeCookies(alpineSession, cookies(cancelStart)));
  assert.equal(cancelRes.headers.get('location'), `${alpine.origin}/reglages?google_tools=failed`);
  assert.equal((await alpine.request('/api/me', undefined, alpineSession)).status, 200);

  // Same Google account (`google-ada`, even if Google email renamed) succeeds for Google-login user.
  const okStart = await alpine.request('/api/google-tools/start', {}, alpineSession);
  const okCb = await brokerToolsCallback(alpine.toolsBroker, alpine, okStart, alpineSession, 'renamed-google');
  const okRes = await alpine.request(okCb, undefined, mergeCookies(alpineSession, cookies(okStart)));
  assert.equal(okRes.headers.get('location'), `${alpine.origin}/reglages?google_tools=connected`);

  const connectedView = await (await alpine.request('/api/settings/google-tools', undefined, alpineSession)).json();
  assert.deepEqual(connectedView, {
    capabilities: ['drive_read'],
    status: 'connected',
    accountEmail: 'renamed@example.test',
    loginEmail: email,
  });

  // Tokens are encrypted at rest in PostgreSQL.
  const rows = await alpine.db.selectFrom('gaia_google_tools_connection').selectAll().execute();
  assert.equal(rows.length, 1);
  assert.equal(Buffer.from(rows[0].tokens_ciphertext).toString('utf8').includes('ya29.token'), false);
  assert.equal(Buffer.from(rows[0].tokens_ciphertext).toString('utf8').includes('1//refresh'), false);

  // Password-login colleague on same space is still disconnected (per-user isolation) and can connect another Google account.
  const colleagueBefore = await (await alpine.request('/api/settings/google-tools', undefined, colleagueSession)).json();
  assert.equal(colleagueBefore.status, 'disconnected');

  const colleagueStart = await alpine.request('/api/google-tools/start', {}, colleagueSession);
  const colleagueCb = await brokerToolsCallback(alpine.toolsBroker, alpine, colleagueStart, colleagueSession, 'other-account');
  const colleagueRes = await alpine.request(colleagueCb, undefined, mergeCookies(colleagueSession, cookies(colleagueStart)));
  assert.equal(colleagueRes.headers.get('location'), `${alpine.origin}/reglages?google_tools=connected`);
  const colleagueAfter = await (await alpine.request('/api/settings/google-tools', undefined, colleagueSession)).json();
  assert.equal(colleagueAfter.status, 'connected');
  assert.equal(colleagueAfter.accountEmail, 'other-tools@example.test');

  // Other instance (leman) stays completely isolated.
  const lemanView = await (await leman.request('/api/settings/google-tools', undefined, lemanSession)).json();
  assert.equal(lemanView.status, 'disconnected');
  const lemanStart = await leman.request('/api/google-tools/start', {}, lemanSession);
  const lemanCb = await brokerToolsCallback(leman.toolsBroker, leman, lemanStart, lemanSession, 'other-account');
  await leman.request(lemanCb, undefined, mergeCookies(lemanSession, cookies(lemanStart)));

  // Local disconnect on alpine clears only alpine admin's tokens, preserves Gaia session, leaves leman intact.
  const disconnected = await alpine.request('/api/settings/google-tools', undefined, alpineSession, undefined, 'DELETE');
  assert.equal(disconnected.status, 200);
  assert.equal((await disconnected.json()).status, 'disconnected');
  assert.equal((await alpine.request('/api/me', undefined, alpineSession)).status, 200);
  assert.equal((await (await alpine.request('/api/settings/google-tools', undefined, colleagueSession)).json()).status, 'connected');
  assert.equal((await (await leman.request('/api/settings/google-tools', undefined, lemanSession)).json()).status, 'connected');
});

test('scope changes require reauthorization, disabling a capability aborts in-flight work without erasing tokens, and local disconnect aborts work', async (t) => {
  const toolsFixture = createToolsIdentityFixture();
  const alpine = await tenant(t, 'https://alpine-lifecycle.test', toolsFixture);
  const auth = `Bearer ${provisionSecret}`;

  assert.equal((await alpine.request('/api/invitations/accept', { token: alpine.token, password })).status, 204);
  const loginRes = await alpine.request('/api/auth/sign-in/email', { email, password });
  const session = cookies(loginRes);
  const userId = (await alpine.db.selectFrom('user').select('id').where('email', '=', email).executeTakeFirst()).id;

  // Enable drive_read only.
  assert.equal((await alpine.request('/api/google-tools/capabilities', { capability: 'drive_read', enabled: true, revision: 0 }, undefined, auth, 'PUT')).status, 200);

  // Connect with only drive_read scope.
  const s1 = await alpine.request('/api/google-tools/start', {}, session);
  const cb1 = await brokerToolsCallback(alpine.toolsBroker, alpine, s1, session, 'partial-drive-only');
  await alpine.request(cb1, undefined, mergeCookies(session, cookies(s1)));

  // Enable gmail -> user status becomes reauthorize_required; acquireAccessToken for gmail fails with reauthorize_required, while drive_read still works!
  assert.equal((await alpine.request('/api/google-tools/capabilities', { capability: 'gmail', enabled: true, revision: 1 }, undefined, auth, 'PUT')).status, 200);
  const viewAfterExpand = await (await alpine.request('/api/settings/google-tools', undefined, session)).json();
  assert.equal(viewAfterExpand.status, 'reauthorize_required');

  const gmailDenied = await alpine.app.googleTools.acquireAccessToken(userId, 'gmail');
  assert.equal(gmailDenied.ok, false);
  assert.equal(gmailDenied.reason, 'reauthorize_required');

  // Reauthorize (even if Google omits refresh_token on re-consent, existing refresh token is preserved!).
  toolsFixture.setOmittedRefreshOnReauth(true);
  const s2 = await alpine.request('/api/google-tools/start', {}, session);
  const cb2 = await brokerToolsCallback(alpine.toolsBroker, alpine, s2, session, 'valid');
  const cb2Res = await alpine.request(cb2, undefined, mergeCookies(session, cookies(s2)));
  assert.equal(cb2Res.headers.get('location'), `${alpine.origin}/reglages?google_tools=reauthorized`);
  toolsFixture.setOmittedRefreshOnReauth(false);

  const viewReauthorized = await (await alpine.request('/api/settings/google-tools', undefined, session)).json();
  assert.equal(viewReauthorized.status, 'connected');

  // Acquire an operation signal for gmail, then disable gmail -> in-flight signal aborts immediately, tokens stay intact for drive_read!
  const op = await alpine.app.googleTools.acquireAccessToken(userId, 'gmail');
  assert.equal(op.ok, true);
  assert.equal(op.signal.aborted, false);

  const disableGmail = await alpine.request('/api/google-tools/capabilities', { capability: 'gmail', enabled: false, revision: 2 }, undefined, auth, 'PUT');
  assert.equal(disableGmail.status, 200);
  assert.equal((await disableGmail.json()).aborted, 1);
  assert.equal(op.signal.aborted, true);

  // New gmail work is blocked; drive_read still works; re-enabling gmail does not un-abort the stopped signal.
  assert.deepEqual(await alpine.app.googleTools.acquireAccessToken(userId, 'gmail'), { ok: false, reason: 'capability_disabled' });
  const driveOp = await alpine.app.googleTools.acquireAccessToken(userId, 'drive_read');
  assert.equal(driveOp.ok, true);

  assert.equal((await alpine.request('/api/google-tools/capabilities', { capability: 'gmail', enabled: true, revision: 3 }, undefined, auth, 'PUT')).status, 200);
  assert.equal(op.signal.aborted, true);

  // Disabling ALL capabilities hides actions ('disabled') without erasing stored connection.
  assert.equal((await alpine.request('/api/google-tools/capabilities', { capability: 'drive_read', enabled: false, revision: 4 }, undefined, auth, 'PUT')).status, 200);
  assert.equal((await alpine.request('/api/google-tools/capabilities', { capability: 'gmail', enabled: false, revision: 5 }, undefined, auth, 'PUT')).status, 200);
  const allOffView = await (await alpine.request('/api/settings/google-tools', undefined, session)).json();
  assert.equal(allOffView.status, 'disabled');
  assert.deepEqual(allOffView.capabilities, []);

  // Re-enabling drive_read restores connected status, and expired token triggers refresh; revoked refresh triggers reauthorize_required.
  assert.equal((await alpine.request('/api/google-tools/capabilities', { capability: 'drive_read', enabled: true, revision: 6 }, undefined, auth, 'PUT')).status, 200);
  await alpine.db.updateTable('gaia_google_tools_connection')
    .set({ expires_at: new Date(Date.now() - 60_000) })
    .where('user_id', '=', userId).execute();
  const refreshedOp = await alpine.app.googleTools.acquireAccessToken(userId, 'drive_read');
  assert.equal(refreshedOp.ok, true);
  assert.match(refreshedOp.accessToken, /^ya29\.refreshed\./);

  // Refresh returning narrowed scopes missing the requested capability rejects immediately and marks needs_reauth.
  await alpine.db.updateTable('gaia_google_tools_connection')
    .set({ expires_at: new Date(Date.now() - 60_000) })
    .where('user_id', '=', userId).execute();
  toolsFixture.setRefreshNarrowScopes(true);
  const narrowedOp = await alpine.app.googleTools.acquireAccessToken(userId, 'drive_read');
  assert.deepEqual(narrowedOp, { ok: false, reason: 'reauthorize_required' });
  assert.equal((await (await alpine.request('/api/settings/google-tools', undefined, session)).json()).status, 'reauthorize_required');
  toolsFixture.setRefreshNarrowScopes(false);
  const sNarrowReauth = await alpine.request('/api/google-tools/start', {}, session);
  const cbNarrowReauth = await brokerToolsCallback(alpine.toolsBroker, alpine, sNarrowReauth, session, 'valid');
  await alpine.request(cbNarrowReauth, undefined, mergeCookies(session, cookies(sNarrowReauth)));

  // Revocation marks needs_reauth.
  await alpine.db.updateTable('gaia_google_tools_connection')
    .set({ expires_at: new Date(Date.now() - 60_000) })
    .where('user_id', '=', userId).execute();
  toolsFixture.setRevoked(true);
  const revokedOp = await alpine.app.googleTools.acquireAccessToken(userId, 'drive_read');
  assert.deepEqual(revokedOp, { ok: false, reason: 'reauthorize_required' });
  assert.equal((await (await alpine.request('/api/settings/google-tools', undefined, session)).json()).status, 'reauthorize_required');

  // Local disconnect aborts active operation signals immediately.
  toolsFixture.setRevoked(false);
  const activeOp = await alpine.app.googleTools.acquireAccessToken(userId, 'drive_read');
  assert.equal(activeOp.ok, false); // still needs reauth until reauthorized
  const s3 = await alpine.request('/api/google-tools/start', {}, session);
  const cb3 = await brokerToolsCallback(alpine.toolsBroker, alpine, s3, session, 'valid');
  await alpine.request(cb3, undefined, mergeCookies(session, cookies(s3)));
  const running = await alpine.app.googleTools.acquireAccessToken(userId, 'drive_read');
  assert.equal(running.ok, true);
  assert.equal(running.signal.aborted, false);
  await alpine.request('/api/settings/google-tools', undefined, session, undefined, 'DELETE');
  assert.equal(running.signal.aborted, true);
});
