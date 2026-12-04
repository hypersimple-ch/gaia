import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { POST } from '../app/api/workspaces/[slug]/catalogue/route.ts';
import { initializeProvider } from '../lib/runtime.ts';

test('only an authenticated supplier with a valid form and explicit approval can submit a catalogue change', { timeout: 10_000 }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'gaia-catalogue-command-'));
  const command = join(directory, 'fixture.mjs');
  const slug = 'fiction';
  const tenantOrigin = 'https://fiction.localhost';
  const providerOrigin = 'http://127.0.0.1:3197';
  const provisionSecret = 'fiction-provision-secret';
  const credentials = { email: 'supplier@example.test', password: 'fictive-password-long-enough' };
  t.after(() => rm(directory, { recursive: true, force: true }));
  Object.assign(process.env, { GAIA_PROVIDER_ORIGIN: providerOrigin, GAIA_PROVIDER_EMAIL: credentials.email, GAIA_PROVIDER_PASSWORD: credentials.password,
    GAIA_PROVIDER_STATE_DIR: directory, GAIA_PROVIDER_STATE_KEY: '01'.repeat(32), GAIA_TENANT_ORIGIN_SUFFIX: 'localhost', GAIA_PROVISION_COMMAND: command });
  await writeFile(command, `#!/usr/bin/env node\nconsole.log(${JSON.stringify(JSON.stringify({ origin: tenantOrigin, provisionSecret }))});\n`, { mode: 0o700 });
  let approved;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.headers.authorization, `Bearer ${provisionSecret}`);
    if (url === `${tenantOrigin}/api/provision`) return Response.json({ invitationUrl: `${tenantOrigin}/invitation#token=fiction`, expiresAt: new Date(Date.now() + 60_000).toISOString() });
    assert.equal(url, `${tenantOrigin}/api/models/catalogue`);
    assert.equal(options.method, 'PUT');
    approved = JSON.parse(options.body);
    return Response.json({ revision: 'new-revision' });
  });
  const runtime = initializeProvider();
  runtime.workspaces.create(new URLSearchParams({ slug, name: 'Fiction', logoUrl: '', color: '#315c49', email: 'admin@example.test' }));
  for (let n = 0; n < 100 && runtime.workspaces.list()[0].status !== 'ready'; n++) await delay(30);
  assert.equal(runtime.workspaces.list()[0].status, 'ready');
  const { cookie: setCookie } = runtime.access.signIn(new URLSearchParams(credentials));
  const cookie = setCookie.split(';')[0];
  const { session: { csrf } } = runtime.access.sessionFor(cookie);
  const body = new URLSearchParams({ csrf, approve: 'yes', revision: 'existing-revision', defaultName: '', models: '[]', actor: 'spoof@example.test' });
  const submit = (body, headers = { cookie, origin: providerOrigin }) => POST(new Request(`${providerOrigin}/api/workspaces/${slug}/catalogue`, { method: 'POST', headers, body }), { params: Promise.resolve({ slug }) });
  assert.equal((await submit(body, { origin: providerOrigin })).status, 401);
  assert.equal((await submit(body, { cookie, origin: 'https://untrusted.example.test' })).status, 403);
  assert.equal((await submit(new URLSearchParams({ ...Object.fromEntries(body), csrf: 'wrong' }))).status, 403);
  assert.equal((await submit(new URLSearchParams({ ...Object.fromEntries(body), approve: 'no' }))).status, 400);
  assert.equal(approved, undefined);
  assert.equal((await submit(body)).status, 204);
  assert.equal(approved.actor, credentials.email, 'the authenticated supplier, not a user-supplied actor, approves the change');
  assert.equal(approved.approve, true);
});
