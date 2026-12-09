// The interfaces of the common registry of AI services (ticket #209), through the routes the console serves:
// only the authenticated fournisseur, with a valid form, declares a service or records a connection. No read
// of the registry ever answers a key.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { POST as declare } from '../app/api/ai-services/route.ts';
import { POST as register } from '../app/api/ai-services/[serviceId]/connections/route.ts';
import { initializeProvider } from '../lib/runtime.ts';

const key = 'cle-de-test-A-1-0123456789';

test('only an authenticated supplier with a valid form declares a service and records its connections', { timeout: 10_000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'gaia-ai-service-command-'));
  const command = join(directory, 'fixture.mjs');
  const providerOrigin = 'http://127.0.0.1:3198';
  const credentials = { email: 'supplier@example.test', password: 'fictive-password-long-enough' };
  t.after(() => rm(directory, { recursive: true, force: true }));
  Object.assign(process.env, { NODE_ENV: 'test', GAIA_PROVIDER_ORIGIN: providerOrigin, GAIA_PROVIDER_EMAIL: credentials.email, GAIA_PROVIDER_PASSWORD: credentials.password,
    GAIA_PROVIDER_STATE_DIR: directory, GAIA_PROVIDER_STATE_KEY: '03'.repeat(32), GAIA_TENANT_ORIGIN_SUFFIX: 'localhost', GAIA_PROVISION_COMMAND: command });
  await writeFile(command, `#!/usr/bin/env node\nconsole.log(${JSON.stringify(JSON.stringify({ origin: 'https://fiction.localhost', provisionSecret: 'fiction-provision-secret' }))});\n`, { mode: 0o700 });
  const runtime = initializeProvider();
  const { cookie: setCookie } = runtime.access.signIn(new URLSearchParams(credentials));
  const cookie = setCookie.split(';')[0];
  const { session: { csrf } } = runtime.access.sessionFor(cookie);
  const service = (body, headers = { cookie, origin: providerOrigin }) => declare(new Request(`${providerOrigin}/api/ai-services`, { method: 'POST', headers, body }), {});
  const connection = (serviceId, body, headers = { cookie, origin: providerOrigin }) => register(new Request(`${providerOrigin}/api/ai-services/${serviceId}/connections`, { method: 'POST', headers, body }), { params: Promise.resolve({ serviceId }) });

  const declaration = new URLSearchParams({ csrf, label: 'Service A', endpoint: 'https://service-a.example.test/v1' });
  assert.equal((await service(declaration, { origin: providerOrigin })).status, 401);
  assert.equal((await service(declaration, { cookie, origin: 'https://untrusted.example.test' })).status, 403);
  assert.equal((await service(new URLSearchParams({ ...Object.fromEntries(declaration), csrf: 'wrong' }))).status, 403);
  assert.equal(runtime.aiServices.services().length, 0, 'nothing is declared without the supplier');

  const refused = await service(new URLSearchParams({ ...Object.fromEntries(declaration), endpoint: 'http://service-a.example.test/v1' }));
  assert.equal(refused.status, 422);
  assert.deepEqual(await refused.json(), { error: 'L’endpoint d’un service IA doit être en HTTPS.', field: 'endpoint' });

  const declared = await service(declaration);
  assert.equal(declared.status, 201);
  const created = await declared.json();
  assert.deepEqual(Object.keys(created).sort(), ['endpoint', 'id', 'label']);
  assert.equal(created.endpoint, 'https://service-a.example.test/v1');

  // A connection: its key is written, and nothing of it comes back.
  const registration = new URLSearchParams({ csrf, label: 'clé 1', key });
  assert.equal((await connection(created.id, registration, { origin: providerOrigin })).status, 401);
  assert.equal((await connection('inconnu', registration)).status, 422);
  const registered = await connection(created.id, registration);
  assert.equal(registered.status, 201);
  const connectionCreated = await registered.json();
  assert.deepEqual(Object.keys(connectionCreated).sort(), ['createdAt', 'id', 'label', 'serviceId']);
  assert.ok(!JSON.stringify(connectionCreated).includes(key));

  assert.equal((await connection(created.id, new URLSearchParams({ csrf, label: 'clé 1', key }))).status, 422, 'a name is used once per service');
  assert.deepEqual(runtime.aiServices.connections(created.id).map(({ label }) => label), ['clé 1']);

  // The endpoint of a declared service cannot be changed through the interfaces.
  const changed = await service(new URLSearchParams({ csrf, id: created.id, label: 'Service A', endpoint: 'https://autre.example.test/v1' }));
  assert.equal(changed.status, 422);
  assert.equal(runtime.aiServices.services()[0].endpoint, 'https://service-a.example.test/v1');
});
