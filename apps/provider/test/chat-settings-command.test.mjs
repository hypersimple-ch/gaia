// The conversational settings of the chat assignments of an espace (ticket #213), through the route the
// console serves: only the authenticated fournisseur pushes descriptions, the default chat model and the
// fallback order by route id, and the applied state is confirmed against what was pushed.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { POST as saveChat } from '../app/api/workspaces/[slug]/assignments/chat/route.ts';
import { initializeProvider } from '../lib/runtime.ts';

test('only an authenticated supplier pushes the chat settings, confirmed against the applied state', { timeout: 20_000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'gaia-chat-settings-'));
  const command = join(directory, 'fixture.mjs');
  const slug = 'alpes';
  const tenantOrigin = 'https://alpes.localhost';
  const providerOrigin = 'http://127.0.0.1:3202';
  const provisionSecret = 'alpes-provision-secret';
  const credentials = { email: 'supplier@example.test', password: 'fictive-password-long-enough' };
  t.after(() => rm(directory, { recursive: true, force: true }));
  Object.assign(process.env, { NODE_ENV: 'test', GAIA_PROVIDER_ORIGIN: providerOrigin, GAIA_PROVIDER_EMAIL: credentials.email, GAIA_PROVIDER_PASSWORD: credentials.password,
    GAIA_PROVIDER_STATE_DIR: directory, GAIA_PROVIDER_STATE_KEY: '07'.repeat(32), GAIA_TENANT_ORIGIN_SUFFIX: 'localhost', GAIA_PROVISION_COMMAND: command });
  await writeFile(command, `#!/usr/bin/env node\nconsole.log(${JSON.stringify(JSON.stringify({ origin: tenantOrigin, provisionSecret }))});\n`, { mode: 0o700 });

  const pushed = [];
  let applied = { descriptions: { 'route-good': 'Rédaction soignée' }, defaultRouteId: 'route-good', fallbackOrder: ['route-fast'] };
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url === `${tenantOrigin}/api/provision`) return Response.json({ invitationUrl: `${tenantOrigin}/invitation#token=fiction`, expiresAt: new Date(Date.now() + 60_000).toISOString() });
    assert.equal(String(url), `${tenantOrigin}/api/inference/chat-catalogue`);
    assert.equal(options.headers.authorization, `Bearer ${provisionSecret}`);
    const body = JSON.parse(options.body);
    pushed.push(body);
    // The instance answers the applied state; a mismatch must never be confirmed.
    if (body.fallbackOrder?.includes('route-inconnue')) return Response.json({ ...applied, fallbackOrder: [] });
    applied = body;
    return Response.json(body);
  });

  const runtime = initializeProvider();
  runtime.workspaces.create(new URLSearchParams({ slug, name: 'Alpes', logoUrl: '', color: '#315c49', email: 'admin@example.test' }));
  for (let n = 0; n < 100 && runtime.workspaces.list()[0].status !== 'ready'; n++) await delay(30);
  assert.equal(runtime.workspaces.list()[0].status, 'ready');
  const { cookie: setCookie } = runtime.access.signIn(new URLSearchParams(credentials));
  const cookie = setCookie.split(';')[0];
  const { session: { csrf } } = runtime.access.sessionFor(cookie);
  const submit = (settings, headers = { cookie, origin: providerOrigin }) => saveChat(
    new Request(`${providerOrigin}/api/workspaces/${slug}/assignments/chat`, { method: 'POST', headers, body: new URLSearchParams({ csrf, settings: JSON.stringify(settings) }) }),
    { params: Promise.resolve({ slug }) });

  // Nobody but the supplier, with a valid form, pushes the settings.
  const settings = { descriptions: { 'route-good': 'Rédaction soignée', 'route-fast': 'Réponses rapides' }, defaultRouteId: 'route-fast', fallbackOrder: ['route-good'] };
  assert.equal((await submit(settings, { origin: providerOrigin })).status, 401);
  assert.equal((await submit(settings, { cookie, origin: 'https://untrusted.example.test' })).status, 403);
  assert.equal(pushed.length, 0);

  // Malformed settings are refused before anything is pushed.
  assert.equal((await submit({ descriptions: { 'route-good': 'x'.repeat(301) } })).status, 400);
  assert.equal((await submit({ fallbackOrder: ['route-good', 'route-good'] })).status, 400);
  assert.equal((await submit({ defaultRouteId: 'pas un id' })).status, 400);
  assert.equal(pushed.length, 0);

  const saved = await submit(settings);
  assert.equal(saved.status, 200);
  assert.deepEqual(await saved.json(), settings);
  assert.deepEqual(pushed.at(-1), settings);

  // An applied state that differs from what was pushed is never confirmed.
  const unconfirmed = await submit({ descriptions: {}, fallbackOrder: ['route-inconnue'] });
  assert.equal(unconfirmed.status, 400);
  assert.match((await unconfirmed.json()).error, /non confirmés/);
});
