import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { test } from 'node:test';
import { createGoogleBroker } from '../src/google-broker.ts';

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
