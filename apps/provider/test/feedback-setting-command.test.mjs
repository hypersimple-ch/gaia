// « Recueillir les avis » of an espace (ticket #238), through the route the console serves: only the
// authenticated fournisseur pushes the requested state, and only the state the espace applied is confirmed.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { POST as saveSetting } from '../app/api/workspaces/[slug]/feedback/route.ts';
import { initializeProvider } from '../lib/runtime.ts';

test('only an authenticated supplier switches the collection of feedback, confirmed against the state the espace applied', { timeout: 20_000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'gaia-feedback-setting-'));
  const command = join(directory, 'fixture.mjs');
  const slug = 'alpes';
  const tenantOrigin = 'https://alpes.localhost';
  const providerOrigin = 'http://127.0.0.1:3203';
  const provisionSecret = 'alpes-provision-secret';
  const credentials = { email: 'supplier@example.test', password: 'fictive-password-long-enough' };
  t.after(() => rm(directory, { recursive: true, force: true }));
  Object.assign(process.env, { NODE_ENV: 'test', GAIA_PROVIDER_ORIGIN: providerOrigin, GAIA_PROVIDER_EMAIL: credentials.email, GAIA_PROVIDER_PASSWORD: credentials.password,
    GAIA_PROVIDER_STATE_DIR: directory, GAIA_PROVIDER_STATE_KEY: '07'.repeat(32), GAIA_TENANT_ORIGIN_SUFFIX: 'localhost', GAIA_PROVISION_COMMAND: command });
  await writeFile(command, `#!/usr/bin/env node\nconsole.log(${JSON.stringify(JSON.stringify({ origin: tenantOrigin, provisionSecret }))});\n`, { mode: 0o700 });

  const pushed = [];
  let enabled = false;
  let espace = 'applies';
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url === `${tenantOrigin}/api/provision`) return Response.json({ invitationUrl: `${tenantOrigin}/invitation#token=fiction`, expiresAt: new Date(Date.now() + 60_000).toISOString() });
    assert.equal(String(url), `${tenantOrigin}/api/feedback/setting`);
    assert.equal(options.headers.authorization, `Bearer ${provisionSecret}`);
    if (espace === 'unreachable') return new Response(null, { status: 503 });
    if (options.method === 'PUT') {
      const body = JSON.parse(options.body);
      pushed.push(body);
      // The espace answers the state it applied, which may not be the one asked for.
      if (espace === 'applies') enabled = body.enabled;
    }
    return espace === 'malformed' ? Response.json({ enabled: 'yes' }) : Response.json({ enabled });
  });

  const runtime = initializeProvider();
  runtime.workspaces.create(new URLSearchParams({ slug, name: 'Alpes', logoUrl: '', color: '#315c49', email: 'admin@example.test' }));
  for (let n = 0; n < 100 && runtime.workspaces.list()[0].status !== 'ready'; n++) await delay(30);
  assert.equal(runtime.workspaces.list()[0].status, 'ready');
  const { cookie: setCookie } = runtime.access.signIn(new URLSearchParams(credentials));
  const cookie = setCookie.split(';')[0];
  const { session: { csrf } } = runtime.access.sessionFor(cookie);
  const submit = (fields, headers = { cookie, origin: providerOrigin }) => saveSetting(
    new Request(`${providerOrigin}/api/workspaces/${slug}/feedback`, { method: 'POST', headers, body: new URLSearchParams(fields) }),
    { params: Promise.resolve({ slug }) });

  // The state is read in the espace itself.
  assert.deepEqual(await runtime.workspaces.readFeedbackSetting(slug), { enabled: false });

  // Nobody but the supplier, from the console, with the token of the session, pushes anything.
  assert.equal((await submit({ csrf, enabled: 'true' }, { origin: providerOrigin })).status, 401);
  assert.equal((await submit({ enabled: 'true' })).status, 403);
  assert.equal((await submit({ csrf, enabled: 'true' }, { cookie, origin: 'https://untrusted.example.test' })).status, 403);
  assert.equal((await submit({ csrf, enabled: 'oui' })).status, 400);
  assert.equal(pushed.length, 0);

  const on = await submit({ csrf, enabled: 'true' });
  assert.equal(on.status, 200);
  assert.deepEqual(await on.json(), { enabled: true });
  assert.deepEqual(pushed, [{ enabled: true }]);
  assert.deepEqual(await runtime.workspaces.readFeedbackSetting(slug), { enabled: true });

  // A state the espace did not apply, or an answer that is not a setting, is never confirmed.
  espace = 'ignores';
  assert.equal((await submit({ csrf, enabled: 'false' })).status, 400);
  assert.deepEqual(pushed.at(-1), { enabled: false });
  espace = 'malformed';
  assert.equal((await submit({ csrf, enabled: 'false' })).status, 400);
  await assert.rejects(runtime.workspaces.readFeedbackSetting(slug));
  espace = 'unreachable';
  assert.equal((await submit({ csrf, enabled: 'false' })).status, 400);
  await assert.rejects(runtime.workspaces.readFeedbackSetting(slug));

  espace = 'applies';
  const off = await submit({ csrf, enabled: 'false' });
  assert.equal(off.status, 200);
  assert.deepEqual(await off.json(), { enabled: false });
});
