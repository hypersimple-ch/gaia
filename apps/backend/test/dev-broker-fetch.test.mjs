import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { googleBrokerFetch } from '../dist/google-broker-client.js';
import { googleLoginBroker } from '../dist/google-login.js';
import { googleToolsBrokerClient } from '../dist/google-tools.js';
import { createGoogleBroker } from '../../provider/src/google-broker.ts';
import { createGoogleToolsBroker } from '../../provider/src/google-tools-broker.ts';
import { startLocalGoogleBroker } from '../../provider/src/local-google-broker.ts';

const provisionSecret = 'dev-broker-fetch-provision-secret';
const opaque = (char) => char.repeat(43);

test('googleBrokerFetch passes through when transport is omitted and rejects invalid transports', async () => {
  const sentinel = async () => new Response('ok');
  const localOrigin = 'http://console.wt-abc123.localhost:11782';
  assert.equal(googleBrokerFetch(localOrigin, undefined, sentinel), sentinel);

  assert.throws(() => googleBrokerFetch('https://gaia.test', 'unix:/tmp/x.sock'), /only allowed for local HTTP/);
  assert.throws(() => googleBrokerFetch('https://gaia.test', 'http://host.docker.internal:3100'), /only allowed for local HTTP/);

  for (const invalid of [
    'http://evil.test:3100',
    'unix:relative.sock',
    'https://host.docker.internal:3100',
    'http://host.docker.internal:3100/path',
    'not-a-url',
  ]) {
    assert.throws(() => googleBrokerFetch(localOrigin, invalid), /must be a unix:\/... socket path/);
  }
});

test('googleBrokerFetch rewrites only brokerOrigin requests for host.docker.internal transport', async () => {
  const seen = [];
  const localOrigin = 'http://console.wt-abc123.localhost:11782';
  const wrapped = googleBrokerFetch(localOrigin, 'http://host.docker.internal:11782', async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    seen.push({ url, method: init?.method ?? (input instanceof Request ? input.method : 'GET') });
    return new Response(null, { status: 204 });
  });

  await wrapped(`${localOrigin}/api/google/start?foo=bar`, { method: 'POST' });
  await wrapped(new URL(`${localOrigin}/api/google-tools/redeem`), { method: 'POST' });
  await wrapped(new Request(`${localOrigin}/api/google-tools/refresh`, { method: 'POST', body: '{}' }));
  await wrapped('https://accounts.google.com/o/oauth2/v2/auth', { method: 'GET' });

  assert.deepEqual(seen, [
    { url: 'http://host.docker.internal:11782/api/google/start?foo=bar', method: 'POST' },
    { url: 'http://host.docker.internal:11782/api/google-tools/redeem', method: 'POST' },
    { url: 'http://host.docker.internal:11782/api/google-tools/refresh', method: 'POST' },
    { url: 'https://accounts.google.com/o/oauth2/v2/auth', method: 'GET' },
  ]);
});

test('googleLoginBroker and googleToolsBrokerClient work end-to-end through startLocalGoogleBroker', async (t) => {
  if (process.platform !== 'linux') return;

  const dir = mkdtempSync(join(tmpdir(), 'gaia-backend-broker-fetch-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const socketPath = join(dir, 'broker.sock');

  const providerOrigin = 'http://console.wt-abc123.localhost:11782';
  const tenantOrigin = 'https://societe-a.wt-abc123.localhost:14001';
  const allowedScopes = ['openid', 'email', 'https://www.googleapis.com/auth/drive.readonly'];
  const authenticate = async (origin, authorization) =>
    origin === tenantOrigin && authorization === `Bearer ${provisionSecret}`;

  const loginBroker = createGoogleBroker(providerOrigin, {
    authorizationUrl: ({ state }) => `https://accounts.google.com/o/oauth2/v2/auth?state=${state}`,
    identity: async () => ({ email: 'ada@example.test', subject: 'google-ada' }),
  }, authenticate);
  const toolsBroker = createGoogleToolsBroker(providerOrigin, {
    authorizationUrl: ({ state }) => `https://accounts.google.com/o/oauth2/v2/auth?state=${state}`,
    exchange: async () => ({
      email: 'ada@example.test',
      subject: 'google-ada',
      accessToken: 'access-1',
      refreshToken: 'refresh-1',
      scopes: allowedScopes,
    }),
    refresh: async () => ({ accessToken: 'access-2' }),
  }, authenticate);

  const local = await startLocalGoogleBroker(
    providerOrigin,
    () => ({ googleBroker: loginBroker, googleToolsBroker: toolsBroker }),
    { socketPath },
  );
  assert.ok(local);
  t.after(() => local.close());

  const unixFetch = googleBrokerFetch(providerOrigin, `unix:${socketPath}`);
  const login = googleLoginBroker(providerOrigin, tenantOrigin, provisionSecret, unixFetch);
  const tools = googleToolsBrokerClient(providerOrigin, tenantOrigin, provisionSecret, unixFetch);

  const proof = opaque('p');
  const loginStart = await login.start(proof);
  assert.ok(loginStart.url.startsWith(`${providerOrigin}/api/google/authorize?state=`));
  const loginFirst = await loginBroker(new Request(loginStart.url));
  const loginBrowser = loginFirst.headers.get('set-cookie').split(';')[0];
  const loginChallenge = new URL(loginFirst.headers.get('location'));
  const loginSig = createHmac('sha256', createHash('sha256').update(proof).digest())
    .update(loginStart.state).update('\0').update(loginChallenge.searchParams.get('browser')).digest('base64url');
  await loginBroker(new Request(`${providerOrigin}/api/google/authorize?state=${loginStart.state}&signature=${loginSig}`, {
    headers: { cookie: loginBrowser },
  }));
  const loginCb = await loginBroker(new Request(`${providerOrigin}/api/google/callback?code=valid&state=${loginStart.state}`, {
    headers: { cookie: loginBrowser },
  }));
  const loginHandoff = new URL(loginCb.headers.get('location')).searchParams.get('handoff');
  assert.deepEqual(await login.redeem(proof, loginStart.state, loginHandoff), {
    email: 'ada@example.test',
    subject: 'google-ada',
  });

  const toolsStart = await tools.start(proof, allowedScopes);
  assert.ok(toolsStart.url.startsWith(`${providerOrigin}/api/google-tools/authorize?state=`));
  const toolsFirst = await toolsBroker(new Request(toolsStart.url));
  const toolsBrowser = toolsFirst.headers.get('set-cookie').split(';')[0];
  const toolsChallenge = new URL(toolsFirst.headers.get('location'));
  const toolsSig = createHmac('sha256', createHash('sha256').update(proof).digest())
    .update(toolsStart.state).update('\0').update(toolsChallenge.searchParams.get('browser')).digest('base64url');
  await toolsBroker(new Request(`${providerOrigin}/api/google-tools/authorize?state=${toolsStart.state}&signature=${toolsSig}`, {
    headers: { cookie: toolsBrowser },
  }));
  const toolsCb = await toolsBroker(new Request(`${providerOrigin}/api/google-tools/callback?code=valid&state=${toolsStart.state}`, {
    headers: { cookie: toolsBrowser },
  }));
  const toolsHandoff = new URL(toolsCb.headers.get('location')).searchParams.get('handoff');
  const redeemed = await tools.redeem(proof, toolsStart.state, toolsHandoff);
  assert.equal(redeemed.accessToken, 'access-1');
  assert.deepEqual(await tools.refresh('refresh-1'), { ok: true, data: { accessToken: 'access-2' } });

  // Also verify Request input passes through unixFetch cleanly.
  const reqRes = await unixFetch(new Request(`${providerOrigin}/api/google-tools/refresh`, {
    method: 'POST',
    headers: { authorization: `Bearer ${provisionSecret}`, 'content-type': 'application/json' },
    body: JSON.stringify({ origin: tenantOrigin, refreshToken: 'refresh-1' }),
  }));
  assert.equal(reqRes.status, 200);
  assert.deepEqual(await reqRes.json(), { accessToken: 'access-2' });

  // Unmatched origins bypass unix transport.
  const other = await googleBrokerFetch(providerOrigin, `unix:${socketPath}`, async (input) =>
    new Response(typeof input === 'string' ? input : input.url, { status: 200 }))('https://example.test/ping');
  assert.equal(await other.text(), 'https://example.test/ping');
});
