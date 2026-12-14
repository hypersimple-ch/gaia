import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { test } from 'node:test';
import { createGoogleToolsBroker, GoogleToolsRevokedError } from '../src/google-tools-broker.ts';

const provider = 'https://gaia.test';
const alpine = 'https://alpine.test';
const leman = 'https://leman.test';
const proof = 'a'.repeat(43);
const allowedScopes = ['openid', 'email', 'https://www.googleapis.com/auth/drive.readonly'];
const authenticate = async (origin, authorization) => authorization === `Bearer ${origin}` && [alpine, leman].includes(origin);

function createFixtureGoogle() {
  const seen = { authUrls: [], refreshed: [] };
  let nextRevoked = false;
  const google = {
    authorizationUrl({ state, nonce, challenge, scopes, loginHint }) {
      const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      url.searchParams.set('state', state);
      url.searchParams.set('nonce', nonce);
      url.searchParams.set('code_challenge', challenge);
      url.searchParams.set('scope', scopes.join(' '));
      if (loginHint) url.searchParams.set('login_hint', loginHint);
      seen.authUrls.push(url.href);
      return url.href;
    },
    async exchange({ code }) {
      if (code === 'exchange_fail') throw new Error('Token exchange failed');
      return {
        email: 'ada@example.test',
        subject: 'google-ada',
        accessToken: 'ya29.access',
        refreshToken: '1//refresh',
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        scopes: allowedScopes,
      };
    },
    async refresh({ refreshToken }) {
      seen.refreshed.push(refreshToken);
      if (nextRevoked) throw new GoogleToolsRevokedError('invalid_grant');
      return {
        accessToken: 'ya29.refreshed',
        refreshToken: '1//refresh-next',
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        scopes: allowedScopes,
      };
    },
  };
  return {
    google,
    seen,
    setRevoked(revoked) { nextRevoked = revoked; },
  };
}

function harness(now = Date.now) {
  const fixture = createFixtureGoogle();
  const broker = createGoogleToolsBroker(provider, fixture.google, authenticate, now);
  const get = (path, cookie) => broker(new Request(`${provider}${path}`, { headers: cookie ? { cookie } : {} }));
  const post = (path, origin, payload, authorization = `Bearer ${origin}`) => broker(new Request(`${provider}${path}`, {
    method: 'POST',
    headers: { authorization, 'content-type': 'application/json' },
    body: JSON.stringify({ origin, ...payload }),
  }));
  return { get, post, ...fixture };
}

async function authorizeBrowser(get, entry) {
  const first = await get(entry.pathname + entry.search);
  assert.equal(first.status, 302);
  const browser = first.headers.get('set-cookie').split(';')[0];
  const challenge = new URL(first.headers.get('location'));
  assert.equal(challenge.origin, alpine);
  assert.equal(challenge.pathname, '/api/google-tools/authorize');
  const state = challenge.searchParams.get('state');
  const signature = createHmac('sha256', createHash('sha256').update(proof).digest())
    .update(state).update('\0').update(challenge.searchParams.get('browser')).digest('base64url');
  const authorized = await get(`/api/google-tools/authorize?state=${state}&signature=${signature}`, browser);
  assert.equal(authorized.status, 302);
  assert.equal(new URL(authorized.headers.get('location')).origin, 'https://accounts.google.com');
  return { state, browser, googleUrl: new URL(authorized.headers.get('location')) };
}

test('tools broker rejects unauthenticated spaces and disallowed scopes', async () => {
  const { post } = harness();
  assert.equal((await post('/api/google-tools/start', 'https://unknown.test', { proof, scopes: allowedScopes })).status, 401);
  assert.equal((await post('/api/google-tools/start', alpine, { proof, scopes: ['openid', 'email'] })).status, 400);
  assert.equal((await post('/api/google-tools/start', alpine, {
    proof,
    scopes: ['openid', 'email', 'https://www.googleapis.com/auth/gmail.send'],
  })).status, 400);
  assert.equal((await post('/api/google-tools/start', alpine, {
    proof,
    scopes: ['openid', 'email', 'https://www.googleapis.com/auth/drive'],
  })).status, 400);
});

test('shared tools callback returns one-use handoff redeemable only by initiating space and browser', async () => {
  const { get, post } = harness();
  const start = await post('/api/google-tools/start', alpine, {
    proof,
    scopes: allowedScopes,
    loginHint: 'ada@example.test',
  });
  assert.equal(start.status, 200);
  const entry = new URL((await start.json()).url);
  assert.equal(entry.origin, provider);
  assert.equal(entry.pathname, '/api/google-tools/authorize');

  const { state, browser, googleUrl } = await authorizeBrowser(get, entry);
  assert.equal(googleUrl.searchParams.get('login_hint'), 'ada@example.test');
  assert.equal((await get(`/api/google-tools/callback?code=valid&state=${state}`)).status, 400);

  const callback = await get(`/api/google-tools/callback?code=valid&state=${state}`, browser);
  assert.equal(callback.status, 302);
  const target = new URL(callback.headers.get('location'));
  assert.equal(target.origin, alpine);
  assert.equal(target.pathname, '/api/google-tools/callback');
  const handoff = target.searchParams.get('handoff');
  assert.ok(handoff);

  assert.equal((await post('/api/google-tools/redeem', leman, { proof, handoff, state })).status, 400);
  assert.equal((await post('/api/google-tools/redeem', alpine, { proof: 'b'.repeat(43), handoff, state })).status, 400);
  const exchange = await post('/api/google-tools/redeem', alpine, { proof, handoff, state });
  assert.equal(exchange.status, 200);
  const redeemed = await exchange.json();
  assert.equal(redeemed.email, 'ada@example.test');
  assert.equal(redeemed.subject, 'google-ada');
  assert.equal(redeemed.accessToken, 'ya29.access');
  assert.equal(redeemed.refreshToken, '1//refresh');
  assert.deepEqual(redeemed.scopes, allowedScopes);

  // One-use handoff and one-use callback cannot be replayed.
  assert.equal((await post('/api/google-tools/redeem', alpine, { proof, handoff, state })).status, 400);
  assert.equal((await get(`/api/google-tools/callback?code=valid&state=${state}`, browser)).status, 400);
});

test('expired tools attempts and handoffs are rejected', async () => {
  let time = 1_000_000;
  const { get, post } = harness(() => time);
  async function start() {
    const response = await post('/api/google-tools/start', alpine, { proof, scopes: allowedScopes });
    const entry = new URL((await response.json()).url);
    return authorizeBrowser(get, entry);
  }
  const old = await start();
  time += 600_001;
  assert.equal((await get(`/api/google-tools/callback?code=valid&state=${old.state}`, old.browser)).status, 400);

  const current = await start();
  const returned = await get(`/api/google-tools/callback?code=valid&state=${current.state}`, current.browser);
  const handoff = new URL(returned.headers.get('location')).searchParams.get('handoff');
  time += 60_001;
  assert.equal((await post('/api/google-tools/redeem', alpine, { proof, state: current.state, handoff })).status, 400);
});

test('refresh endpoint authenticates space, returns fresh tokens without storing them, and reports revocation as 401', async () => {
  const { post, seen, setRevoked } = harness();
  assert.equal((await post('/api/google-tools/refresh', 'https://unknown.test', { refreshToken: '1//refresh' })).status, 401);
  assert.equal((await post('/api/google-tools/refresh', alpine, { refreshToken: '' })).status, 400);

  const ok = await post('/api/google-tools/refresh', alpine, { refreshToken: '1//refresh' });
  assert.equal(ok.status, 200);
  assert.deepEqual(seen.refreshed, ['1//refresh']);
  assert.equal((await ok.json()).accessToken, 'ya29.refreshed');

  setRevoked(true);
  const revoked = await post('/api/google-tools/refresh', alpine, { refreshToken: '1//refresh' });
  assert.equal(revoked.status, 401);
  assert.deepEqual(await revoked.json(), { error: 'revoked' });
});
