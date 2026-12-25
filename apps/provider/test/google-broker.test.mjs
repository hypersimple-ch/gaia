import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, createHmac } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createGoogleBroker } from '../src/google-broker.ts';
import { createGoogleToolsBroker, GoogleToolsRevokedError } from '../src/google-tools-broker.ts';
import { startLocalGoogleBroker } from '../src/local-google-broker.ts';

const provider = 'https://gaia.test';
const alpine = 'https://alpine.test';
const leman = 'https://leman.test';
const proof = 'a'.repeat(43);
const google = {
  authorizationUrl: ({ state }) => `https://accounts.google.com/auth?state=${state}`,
  identity: async () => ({ email: 'ada@example.test', subject: 'google-ada' }),
};
const authenticate = async (origin, authorization) => authorization === `Bearer ${origin}` && [alpine, leman].includes(origin);
function harness(now = Date.now) {
  const broker = createGoogleBroker(provider, google, authenticate, now);
  const get = (path, cookie) => broker(new Request(`${provider}${path}`, { headers: cookie ? { cookie } : {} }));
  const post = (path, origin, payload, authorization = `Bearer ${origin}`) => broker(new Request(`${provider}${path}`, {
    method: 'POST', headers: { authorization, 'content-type': 'application/json' }, body: JSON.stringify({ origin, ...payload }),
  }));
  return { get, post };
}

async function authorizeBrowser(get, entry) {
  const first = await get(entry.pathname + entry.search);
  const browser = first.headers.get('set-cookie').split(';')[0];
  const challenge = new URL(first.headers.get('location'));
  const state = challenge.searchParams.get('state');
  const signature = createHmac('sha256', createHash('sha256').update(proof).digest())
    .update(state).update('\0').update(challenge.searchParams.get('browser')).digest('base64url');
  const authorized = await get(`/api/google/authorize?state=${state}&signature=${signature}`, browser);
  assert.equal(new URL(authorized.headers.get('location')).origin, 'https://accounts.google.com');
  return { state, browser };
}

test('shared callback returns a one-use handoff only redeemable by the initiating space and browser', async () => {
  const { get, post } = harness();
  assert.equal((await post('/api/google/start', 'https://unknown.test', { proof })).status, 401);
  const start = await post('/api/google/start', alpine, { proof });
  assert.equal(start.status, 200);
  const entry = new URL((await start.json()).url);
  assert.equal(entry.origin, provider);
  const { state, browser } = await authorizeBrowser(get, entry);
  assert.equal((await get(`/api/google/callback?code=valid&state=${state}`)).status, 400);
  const callback = await get(`/api/google/callback?code=valid&state=${state}`, browser);
  const target = new URL(callback.headers.get('location'));
  assert.equal(target.origin, alpine);
  const handoff = target.searchParams.get('handoff');
  assert.ok(handoff);
  assert.equal((await post('/api/google/redeem', leman, { proof, handoff, state })).status, 400);
  assert.equal((await post('/api/google/redeem', alpine, { proof: 'b'.repeat(43), handoff, state })).status, 400);
  const exchange = await post('/api/google/redeem', alpine, { proof, handoff, state });
  assert.deepEqual(await exchange.json(), { email: 'ada@example.test', subject: 'google-ada' });
  assert.equal((await post('/api/google/redeem', alpine, { proof, handoff, state })).status, 400);
  assert.equal((await get(`/api/google/callback?code=valid&state=${state}`, browser)).status, 400);
});

test('expired Google attempts and expired handoffs cannot be exchanged', async () => {
  let time = 1_000_000;
  const { get, post } = harness(() => time);
  async function start() {
    const response = await post('/api/google/start', alpine, { proof });
    const entry = new URL((await response.json()).url);
    return authorizeBrowser(get, entry);
  }
  const old = await start();
  time += 600_001;
  assert.equal((await get(`/api/google/callback?code=valid&state=${old.state}`, old.browser)).status, 400);
  const current = await start();
  const returned = await get(`/api/google/callback?code=valid&state=${current.state}`, current.browser);
  const handoff = new URL(returned.headers.get('location')).searchParams.get('handoff');
  time += 60_001;
  assert.equal((await post('/api/google/redeem', alpine, { proof, state: current.state, handoff })).status, 400);
});

function unixRequest(socketPath, method, path, { headers = {}, body = '' } = {}) {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ socketPath, method, path, headers }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

test('local Unix socket broker exposes only login and tools POST endpoints for local HTTP origins', async (t) => {
  const localProvider = 'http://localhost:3100';
  const allowedScopes = ['openid', 'email', 'https://www.googleapis.com/auth/drive.readonly'];
  assert.equal(await startLocalGoogleBroker('https://console.example.test', () => ({}), { platform: 'linux' }), null);
  assert.equal(await startLocalGoogleBroker(localProvider, () => ({}), { platform: 'darwin' }), null);
  if (process.platform !== 'linux') return;

  const dir = mkdtempSync(join(tmpdir(), 'gaia-local-broker-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const socketPath = join(dir, 'broker.sock');

  // Leave a stale Unix socket behind (as after SIGKILL) to verify safe replacement.
  const stale = spawn(process.execPath, [
    '-e',
    `require('node:net').createServer().listen(${JSON.stringify(socketPath)}, () => process.stdout.write('ready\\n'))`,
  ], { stdio: ['ignore', 'pipe', 'inherit'] });
  await once(stale.stdout, 'data');
  stale.kill('SIGKILL');
  await once(stale, 'exit');
  assert.equal(existsSync(socketPath), true);

  let activeLoginBroker;
  let activeToolsBroker;
  const local = await startLocalGoogleBroker(
    localProvider,
    () => ({ googleBroker: activeLoginBroker, googleToolsBroker: activeToolsBroker }),
    { socketPath },
  );
  assert.ok(local);
  t.after(() => local.close());
  assert.equal(local.socketPath, socketPath);
  assert.equal(statSync(socketPath).mode & 0o777, 0o660);

  // Each broker independently returns 503 when not configured.
  assert.equal((await unixRequest(socketPath, 'POST', '/api/google/start', {
    headers: { authorization: `Bearer ${alpine}`, 'content-type': 'application/json' },
    body: JSON.stringify({ origin: alpine, proof }),
  })).status, 503);
  assert.equal((await unixRequest(socketPath, 'POST', '/api/google-tools/start', {
    headers: { authorization: `Bearer ${alpine}`, 'content-type': 'application/json' },
    body: JSON.stringify({ origin: alpine, proof, scopes: allowedScopes }),
  })).status, 503);

  const loginBroker = createGoogleBroker(localProvider, google, authenticate);
  activeLoginBroker = loginBroker;

  // Login works while tools broker is still unconfigured (503).
  assert.equal((await unixRequest(socketPath, 'POST', '/api/google-tools/refresh', {
    headers: { authorization: `Bearer ${alpine}`, 'content-type': 'application/json' },
    body: JSON.stringify({ origin: alpine, refreshToken: '1//refresh' }),
  })).status, 503);

  const start = await unixRequest(socketPath, 'POST', '/api/google/start', {
    headers: { authorization: `Bearer ${alpine}`, 'content-type': 'application/json' },
    body: JSON.stringify({ origin: alpine, proof }),
  });
  assert.equal(start.status, 200);
  const entry = new URL(JSON.parse(start.text).url);
  assert.equal(entry.origin, localProvider);
  assert.equal(entry.pathname, '/api/google/authorize');

  const getLogin = (path, cookie) => loginBroker(new Request(`${localProvider}${path}`, { headers: cookie ? { cookie } : {} }));
  const { state, browser } = await authorizeBrowser(getLogin, entry);
  const callback = await getLogin(`/api/google/callback?code=valid&state=${state}`, browser);
  const handoff = new URL(callback.headers.get('location')).searchParams.get('handoff');

  const redeem = await unixRequest(socketPath, 'POST', '/api/google/redeem', {
    headers: { authorization: `Bearer ${alpine}`, 'content-type': 'application/json' },
    body: JSON.stringify({ origin: alpine, proof, handoff, state }),
  });
  assert.equal(redeem.status, 200);
  assert.deepEqual(JSON.parse(redeem.text), { email: 'ada@example.test', subject: 'google-ada' });

  // Tools broker flow over Unix socket: start, redeem, and refresh (plus revoked 401).
  let nextRevoked = false;
  const toolsBroker = createGoogleToolsBroker(localProvider, {
    authorizationUrl: ({ state: toolsState }) => `https://accounts.google.com/o/oauth2/v2/auth?state=${toolsState}`,
    exchange: async () => ({
      email: 'ada@example.test',
      subject: 'google-ada',
      accessToken: 'ya29.access',
      refreshToken: '1//refresh',
      scopes: allowedScopes,
    }),
    refresh: async () => {
      if (nextRevoked) throw new GoogleToolsRevokedError('invalid_grant');
      return { accessToken: 'ya29.refreshed', scopes: allowedScopes };
    },
  }, authenticate);
  activeToolsBroker = toolsBroker;

  const toolsStart = await unixRequest(socketPath, 'POST', '/api/google-tools/start', {
    headers: { authorization: `Bearer ${alpine}`, 'content-type': 'application/json' },
    body: JSON.stringify({ origin: alpine, proof, scopes: allowedScopes }),
  });
  assert.equal(toolsStart.status, 200);
  const toolsEntry = new URL(JSON.parse(toolsStart.text).url);
  assert.equal(toolsEntry.origin, localProvider);
  assert.equal(toolsEntry.pathname, '/api/google-tools/authorize');

  const getTools = (path, cookie) => toolsBroker(new Request(`${localProvider}${path}`, { headers: cookie ? { cookie } : {} }));
  const first = await getTools(toolsEntry.pathname + toolsEntry.search);
  const toolsBrowser = first.headers.get('set-cookie').split(';')[0];
  const toolsChallenge = new URL(first.headers.get('location'));
  const toolsState = toolsChallenge.searchParams.get('state');
  const toolsSig = createHmac('sha256', createHash('sha256').update(proof).digest())
    .update(toolsState).update('\0').update(toolsChallenge.searchParams.get('browser')).digest('base64url');
  const toolsAuth = await getTools(`/api/google-tools/authorize?state=${toolsState}&signature=${toolsSig}`, toolsBrowser);
  assert.equal(new URL(toolsAuth.headers.get('location')).origin, 'https://accounts.google.com');
  const toolsCallback = await getTools(`/api/google-tools/callback?code=valid&state=${toolsState}`, toolsBrowser);
  const toolsHandoff = new URL(toolsCallback.headers.get('location')).searchParams.get('handoff');

  const toolsRedeem = await unixRequest(socketPath, 'POST', '/api/google-tools/redeem', {
    headers: { authorization: `Bearer ${alpine}`, 'content-type': 'application/json' },
    body: JSON.stringify({ origin: alpine, proof, handoff: toolsHandoff, state: toolsState }),
  });
  assert.equal(toolsRedeem.status, 200);
  assert.equal(JSON.parse(toolsRedeem.text).accessToken, 'ya29.access');

  const toolsRefresh = await unixRequest(socketPath, 'POST', '/api/google-tools/refresh', {
    headers: { authorization: `Bearer ${alpine}`, 'content-type': 'application/json' },
    body: JSON.stringify({ origin: alpine, refreshToken: '1//refresh' }),
  });
  assert.equal(toolsRefresh.status, 200);
  assert.equal(JSON.parse(toolsRefresh.text).accessToken, 'ya29.refreshed');

  nextRevoked = true;
  const revoked = await unixRequest(socketPath, 'POST', '/api/google-tools/refresh', {
    headers: { authorization: `Bearer ${alpine}`, 'content-type': 'application/json' },
    body: JSON.stringify({ origin: alpine, refreshToken: '1//refresh' }),
  });
  assert.equal(revoked.status, 401);
  assert.deepEqual(JSON.parse(revoked.text), { error: 'revoked' });

  for (const [method, path] of [
    ['GET', `/api/google/authorize?state=${state}`],
    ['GET', `/api/google/callback?code=valid&state=${state}`],
    ['GET', `/api/google-tools/authorize?state=${toolsState}`],
    ['GET', `/api/google-tools/callback?code=valid&state=${toolsState}`],
    ['GET', '/connexion'],
    ['POST', '/connexion'],
    ['POST', '/api/google/start?extra=1'],
    ['POST', '/api/google/../connexion'],
  ]) {
    assert.equal((await unixRequest(socketPath, method, path)).status, 404, `${method} ${path} should return 404`);
  }
  assert.equal((await unixRequest(socketPath, 'GET', '/api/google/start')).status, 405);
  assert.equal((await unixRequest(socketPath, 'GET', '/api/google-tools/refresh')).status, 405);
  assert.equal((await unixRequest(socketPath, 'POST', '/api/google/start', {
    headers: { authorization: `Bearer ${alpine}`, 'content-type': 'application/json' },
    body: 'x'.repeat(4097),
  })).status, 413);

  await local.close();
  assert.equal(existsSync(socketPath), false);
});
