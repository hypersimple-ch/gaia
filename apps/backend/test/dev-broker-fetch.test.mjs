import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { devBrokerFetch } from '../dist/google-broker-client.js';
import { googleLoginBroker } from '../dist/google-login.js';
import { googleToolsBrokerClient } from '../dist/google-tools.js';
import { startDevBrokerRelay } from '../../../infra/dev-all.mjs';

const provisionSecret = 'dev-broker-fetch-provision-secret';
const opaque = (char) => char.repeat(43);

test('devBrokerFetch passes through when relayOrigin is omitted and rejects invalid relay origins', async () => {
  const sentinel = async () => new Response('ok');
  assert.equal(devBrokerFetch('http://console.wt-abc123.localhost:11782', undefined, sentinel), sentinel);

  for (const invalid of ['https://relay.example.test', 'not-a-url', 'http://127.0.0.1:4000/path']) {
    assert.throws(() => devBrokerFetch('http://console.wt-abc123.localhost:11782', invalid), /exact HTTP origin/);
  }
});

test('devBrokerFetch rewrites only brokerOrigin requests and preserves other origins', async () => {
  const seen = [];
  const wrapped = devBrokerFetch('http://console.wt-abc123.localhost:11782', 'http://10.178.0.1:45678', async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    seen.push({ url, method: init?.method ?? (input instanceof Request ? input.method : 'GET') });
    return new Response(null, { status: 204 });
  });

  await wrapped('http://console.wt-abc123.localhost:11782/api/google/start?foo=bar', { method: 'POST' });
  await wrapped(new URL('http://console.wt-abc123.localhost:11782/api/google-tools/redeem'), { method: 'POST' });
  await wrapped(new Request('http://console.wt-abc123.localhost:11782/api/google-tools/refresh', { method: 'POST', body: '{}' }));
  await wrapped('https://accounts.google.com/o/oauth2/v2/auth', { method: 'GET' });

  assert.deepEqual(seen, [
    { url: 'http://10.178.0.1:45678/api/google/start?foo=bar', method: 'POST' },
    { url: 'http://10.178.0.1:45678/api/google-tools/redeem', method: 'POST' },
    { url: 'http://10.178.0.1:45678/api/google-tools/refresh', method: 'POST' },
    { url: 'https://accounts.google.com/o/oauth2/v2/auth', method: 'GET' },
  ]);
});

test('googleLoginBroker and googleToolsBrokerClient work end-to-end through startDevBrokerRelay', async (t) => {
  const requests = [];
  const state = opaque('s');
  let providerOrigin = '';

  const provider = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    requests.push({ url: req.url, host: req.headers.host, authorization: req.headers.authorization, body });

    if (req.url === '/api/google/start') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ url: `${providerOrigin}/api/google/authorize?state=${state}`, state }));
      return;
    }
    if (req.url === '/api/google/redeem') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ email: 'ada@example.test', subject: 'google-ada' }));
      return;
    }
    if (req.url === '/api/google-tools/start') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ url: `${providerOrigin}/api/google-tools/authorize?state=${state}`, state }));
      return;
    }
    if (req.url === '/api/google-tools/redeem') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        email: 'ada@example.test',
        subject: 'google-ada',
        accessToken: 'access-1',
        refreshToken: 'refresh-1',
        scopes: ['openid', 'email'],
      }));
      return;
    }
    if (req.url === '/api/google-tools/refresh') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ accessToken: 'access-2' }));
      return;
    }
    res.writeHead(404).end();
  });
  provider.listen(0, '127.0.0.1');
  await once(provider, 'listening');
  t.after(async () => {
    provider.closeAllConnections();
    await new Promise((done) => provider.close(done));
  });

  const providerPort = provider.address().port;
  providerOrigin = `http://console.wt-abc123.localhost:${providerPort}`;
  const relay = await startDevBrokerRelay(providerOrigin, { bridgeHost: '127.0.0.1' });
  assert.ok(relay);
  t.after(() => relay.close());

  const tenantOrigin = 'https://societe-a.wt-abc123.localhost:14001';
  const relayFetch = devBrokerFetch(providerOrigin, relay.origin);
  const login = googleLoginBroker(providerOrigin, tenantOrigin, provisionSecret, relayFetch);
  const tools = googleToolsBrokerClient(providerOrigin, tenantOrigin, provisionSecret, relayFetch);

  const proof = opaque('p');
  const handoff = opaque('h');
  const loginStart = await login.start(proof);
  assert.equal(loginStart.url, `${providerOrigin}/api/google/authorize?state=${state}`);
  assert.deepEqual(await login.redeem(proof, state, handoff), { email: 'ada@example.test', subject: 'google-ada' });

  const toolsStart = await tools.start(proof, ['openid', 'email']);
  assert.equal(toolsStart.url, `${providerOrigin}/api/google-tools/authorize?state=${state}`);
  const redeemed = await tools.redeem(proof, state, handoff);
  assert.equal(redeemed.accessToken, 'access-1');
  assert.deepEqual(await tools.refresh('refresh-1'), { ok: true, data: { accessToken: 'access-2' } });

  assert.equal(requests.length, 5);
  for (const request of requests) {
    assert.equal(request.host, `console.wt-abc123.localhost:${providerPort}`);
    assert.equal(request.authorization, `Bearer ${provisionSecret}`);
    assert.equal(request.body.origin, tenantOrigin);
  }
});
