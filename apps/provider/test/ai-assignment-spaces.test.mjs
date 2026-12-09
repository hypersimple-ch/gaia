// The espaces concerned by each inference connection and each pre-registered model (ticket #215): the
// console tracks the assignments it pushes and reads across spaces, and names the spaces that use a
// connection or a model. No real key, no paid inference: fictitious instances answer over the administration
// channel.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { openWorkspaces } from '../src/workspaces.ts';

const secret = 'test-provider-bearer';
const spaces = [
  { slug: 'alpes', name: 'Atelier des Alpes', origin: 'https://alpes.localhost' },
  { slug: 'jura', name: 'Bureau du Jura', origin: 'https://jura.localhost' },
];

// A console inventory holding the two spaces of the recette, each deployed and ready.
async function consoleState(t) {
  const directory = await mkdtemp(join(tmpdir(), 'gaia-assignment-spaces-'));
  const command = join(directory, 'inspect.mjs');
  const env = {
    GAIA_PROVIDER_STATE_DIR: directory, GAIA_PROVIDER_STATE_KEY: '08'.repeat(32),
    GAIA_PROVISION_COMMAND: command, GAIA_TENANT_ORIGIN_SUFFIX: 'localhost',
  };
  const previous = Object.fromEntries(Object.keys(env).map((name) => [name, process.env[name]]));
  t.after(async () => {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await rm(directory, { recursive: true, force: true });
  });
  Object.assign(process.env, env);
  await writeFile(command, `#!/usr/bin/env node\nconst slug = process.argv[3];\nconsole.log(JSON.stringify({ origin: 'https://' + slug + '.localhost', provisionSecret: ${JSON.stringify(secret)} }));\n`, { mode: 0o700 });
  const database = new DatabaseSync(join(directory, 'provider.sqlite'));
  database.exec(`CREATE TABLE workspace (slug TEXT PRIMARY KEY, name TEXT NOT NULL, origin TEXT, status TEXT NOT NULL, handoff_until INTEGER) STRICT;
    CREATE TABLE operational_state (slug TEXT PRIMARY KEY REFERENCES workspace(slug), payload BLOB NOT NULL) STRICT;
    CREATE TABLE branding_intent (slug TEXT PRIMARY KEY REFERENCES workspace(slug), requested TEXT NOT NULL) STRICT;`);
  for (const space of spaces) {
    database.prepare("INSERT INTO workspace (slug, name, origin, status) VALUES (?, ?, ?, 'ready')").run(space.slug, space.name, space.origin);
  }
  database.close();
  return openWorkspaces();
}

const assignment = (id, connectionId, model, name) => ({ id, connectionId, model, usage: 'chat', name, inputCreditsPerMillion: 500, outputCreditsPerMillion: 1500 });

test('the spaces concerned by a connection or a model follow the assignments pushed and read across spaces', { timeout: 15_000 }, async (t) => {
  const store = await consoleState(t);
  const routes = {
    alpes: [assignment('route-good', 'conn-a1', 'beta-v3', 'Good')],
    jura: [assignment('route-fast', 'conn-b1', 'flash-v4', 'Fast'), assignment('route-alpha', 'conn-a1', 'alpha-v2', 'Alpha')],
  };
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const target = spaces.find((space) => String(url).startsWith(space.origin));
    assert.ok(target, `unexpected fetch ${url}`);
    assert.equal(options.headers.authorization, `Bearer ${secret}`);
    const path = String(url).slice(target.origin.length);
    if (path === '/api/inference/routes') return Response.json({ routes: routes[target.slug] });
    const pushed = /^\/api\/inference\/routes\/(.+)$/.exec(path);
    if (pushed) {
      const body = JSON.parse(options.body);
      const applied = { id: pushed[1], ...body };
      routes[target.slug] = [...routes[target.slug].filter((route) => route.id !== applied.id), applied];
      return Response.json(applied);
    }
    throw new Error(`unexpected fetch ${url}`);
  });

  // Nothing is tracked before any push or read: no space is concerned yet.
  assert.deepEqual(store.spacesUsing({ connectionId: 'conn-a1' }), []);

  // Reading the assignments of each space records what it holds.
  await store.readInferenceRoutes('alpes');
  await store.readInferenceRoutes('jura');
  assert.deepEqual(store.spacesUsing({ connectionId: 'conn-a1' }), [
    { slug: 'alpes', name: 'Atelier des Alpes' }, { slug: 'jura', name: 'Bureau du Jura' },
  ]);
  assert.deepEqual(store.spacesUsing({ connectionId: 'conn-a1', model: 'alpha-v2' }), [{ slug: 'jura', name: 'Bureau du Jura' }]);
  assert.deepEqual(store.spacesUsing({ connectionId: 'conn-a1', model: 'beta-v3' }), [{ slug: 'alpes', name: 'Atelier des Alpes' }]);
  assert.deepEqual(store.spacesUsing({ connectionId: 'conn-b1' }), [{ slug: 'jura', name: 'Bureau du Jura' }]);
  assert.deepEqual(store.spacesUsing({ connectionId: 'conn-a2' }), []);

  // A push to another space is tracked at once, without a read.
  await store.pushInferenceRoute('alpes', 'route-memo', { connectionId: 'conn-a2', model: 'memo-v1', usage: 'chat', name: 'Memo', inputCreditsPerMillion: 100, outputCreditsPerMillion: 200 });
  assert.deepEqual(store.spacesUsing({ connectionId: 'conn-a2', model: 'memo-v1' }), [{ slug: 'alpes', name: 'Atelier des Alpes' }]);

  // A read reconciles the mirror with the instance: an assignment the instance no longer holds frees its
  // model and connection for the spaces that only used it there.
  routes.jura = routes.jura.filter((route) => route.id !== 'route-alpha');
  await store.readInferenceRoutes('jura');
  assert.deepEqual(store.spacesUsing({ connectionId: 'conn-a1', model: 'alpha-v2' }), []);
  assert.deepEqual(store.spacesUsing({ connectionId: 'conn-a1' }), [{ slug: 'alpes', name: 'Atelier des Alpes' }]);

  // The whole tracked state, as the registry screens show it.
  assert.deepEqual(store.inferenceAssignments(), [
    { slug: 'alpes', name: 'Atelier des Alpes', connectionId: 'conn-a1', model: 'beta-v3', usage: 'chat' },
    { slug: 'alpes', name: 'Atelier des Alpes', connectionId: 'conn-a2', model: 'memo-v1', usage: 'chat' },
    { slug: 'jura', name: 'Bureau du Jura', connectionId: 'conn-b1', model: 'flash-v4', usage: 'chat' },
  ]);
});
