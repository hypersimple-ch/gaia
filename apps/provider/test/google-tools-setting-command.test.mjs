import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { POST as saveSetting } from '../app/api/workspaces/[slug]/google-tools/route.ts';
import { initializeProvider } from '../lib/runtime.ts';

test('only an authenticated supplier toggles Google tools capabilities, blocking activation when unconfigured while allowing deactivation', { timeout: 20_000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'gaia-google-tools-setting-'));
  const command = join(directory, 'fixture.mjs');
  const slug = 'alpes';
  const tenantOrigin = 'https://alpes.localhost';
  const providerOrigin = 'http://127.0.0.1:3204';
  const provisionSecret = 'alpes-provision-secret';
  const credentials = { email: 'supplier@example.test', password: 'fictive-password-long-enough' };
  t.after(() => rm(directory, { recursive: true, force: true }));
  Object.assign(process.env, {
    NODE_ENV: 'test',
    GAIA_PROVIDER_ORIGIN: providerOrigin,
    GAIA_PROVIDER_EMAIL: credentials.email,
    GAIA_PROVIDER_PASSWORD: credentials.password,
    GAIA_PROVIDER_STATE_DIR: directory,
    GAIA_PROVIDER_STATE_KEY: '08'.repeat(32),
    GAIA_TENANT_ORIGIN_SUFFIX: 'localhost',
    GAIA_PROVISION_COMMAND: command,
  });
  delete process.env.GOOGLE_TOOLS_CLIENT_ID;
  delete process.env.GOOGLE_TOOLS_CLIENT_SECRET;
  await writeFile(command, `#!/usr/bin/env node\nconsole.log(${JSON.stringify(JSON.stringify({ origin: tenantOrigin, provisionSecret }))});\n`, { mode: 0o700 });

  const pushed = [];
  const state = { drive_read: true, docs: false, gmail: false, sheets: false };
  let revision = 1;
  let espace = 'applies';
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url === `${tenantOrigin}/api/provision`) {
      return Response.json({ invitationUrl: `${tenantOrigin}/invitation#token=fiction`, expiresAt: new Date(Date.now() + 60_000).toISOString() });
    }
    assert.equal(String(url), `${tenantOrigin}/api/google-tools/capabilities`);
    assert.equal(options.headers.authorization, `Bearer ${provisionSecret}`);
    if (espace === 'unreachable') return new Response(null, { status: 503 });
    if (options.method === 'PUT') {
      const body = JSON.parse(options.body);
      pushed.push(body);
      if (espace === 'applies') {
        state[body.capability] = body.enabled;
        revision += 1;
      }
    }
    return espace === 'malformed'
      ? Response.json({ capabilities: 'invalid' })
      : Response.json({ capabilities: { ...state }, revision });
  });

  const runtime = initializeProvider();
  runtime.workspaces.create(new URLSearchParams({ slug, name: 'Alpes', logoUrl: '', color: '#315c49', email: 'admin@example.test' }));
  for (let n = 0; n < 100 && runtime.workspaces.list()[0].status !== 'ready'; n++) await delay(30);
  assert.equal(runtime.workspaces.list()[0].status, 'ready');
  const { cookie: setCookie } = runtime.access.signIn(new URLSearchParams(credentials));
  const cookie = setCookie.split(';')[0];
  const { session: { csrf } } = runtime.access.sessionFor(cookie);
  const submit = (fields, headers = { cookie, origin: providerOrigin }) => saveSetting(
    new Request(`${providerOrigin}/api/workspaces/${slug}/google-tools`, {
      method: 'POST',
      headers,
      body: new URLSearchParams(fields),
    }),
    { params: Promise.resolve({ slug }) },
  );

  // Reading initial state from tenant.
  assert.deepEqual(await runtime.workspaces.readGoogleToolsCapabilities(slug), {
    capabilities: { drive_read: true, docs: false, gmail: false, sheets: false },
    revision: 1,
  });

  // Auth, CSRF, origin, and input guards.
  assert.equal((await submit({ csrf, capability: 'docs', enabled: 'true', revision: '1' }, { origin: providerOrigin })).status, 401);
  assert.equal((await submit({ capability: 'docs', enabled: 'true', revision: '1' })).status, 403);
  assert.equal((await submit({ csrf, capability: 'docs', enabled: 'true', revision: '1' }, { cookie, origin: 'https://evil.test' })).status, 403);
  assert.equal((await submit({ csrf, capability: 'gmail_send', enabled: 'true', revision: '1' })).status, 400);
  assert.equal((await submit({ csrf, capability: 'docs', enabled: 'maybe', revision: '1' })).status, 400);
  assert.equal(pushed.length, 0);

  // When tools client is NOT configured, activation is blocked (503) without pushing,
  // while deactivation of an already active capability is ALLOWED!
  assert.equal((await submit({ csrf, capability: 'docs', enabled: 'true', revision: '1' })).status, 503);
  assert.equal(pushed.length, 0);
  const deactivated = await submit({ csrf, capability: 'drive_read', enabled: 'false', revision: '1' });
  assert.equal(deactivated.status, 200);
  assert.deepEqual(await deactivated.json(), {
    capabilities: { drive_read: false, docs: false, gmail: false, sheets: false },
    revision: 2,
  });

  // Simulate configured broker on runtime and test activation + failure modes.
  runtime.googleToolsBroker = async () => new Response(null, { status: 200 });
  const activated = await submit({ csrf, capability: 'gmail', enabled: 'true', revision: '2' });
  assert.equal(activated.status, 200);
  assert.deepEqual(await activated.json(), {
    capabilities: { drive_read: false, docs: false, gmail: true, sheets: false },
    revision: 3,
  });
  assert.deepEqual(pushed.at(-1), { capability: 'gmail', enabled: true, revision: 2 });

  espace = 'ignores';
  assert.equal((await submit({ csrf, capability: 'sheets', enabled: 'true', revision: '3' })).status, 400);
  espace = 'malformed';
  assert.equal((await submit({ csrf, capability: 'sheets', enabled: 'true', revision: '3' })).status, 400);
  espace = 'unreachable';
  assert.equal((await submit({ csrf, capability: 'sheets', enabled: 'true', revision: '3' })).status, 400);
  await assert.rejects(runtime.workspaces.readGoogleToolsCapabilities(slug));
});
