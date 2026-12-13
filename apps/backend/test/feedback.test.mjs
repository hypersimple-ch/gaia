// Avis d’utilisateur (ticket #224): the espace keeps whether it collects them, off by default, read and
// changed over the administration channel only (#238). Every feedback message here is fictitious.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import { tenantApp } from '../dist/app.js';
import { migrate } from '../dist/migrate.js';

const secret = 'feedback-regression-auth-secret-shared-deliberately';
const provisionSecret = 'feedback-regression-provision-secret';
const authorization = `Bearer ${provisionSecret}`;
const setting = '/api/feedback/setting';

async function tenant(t, origin, { provisioned = true, before } = {}) {
  assert.ok(process.env.TEST_DATABASE_URL, 'Set TEST_DATABASE_URL to a disposable PostgreSQL server/role with CREATEDB');
  const admin = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL });
  const name = `gaia_test_${randomUUID().replaceAll('-', '')}`;
  await admin.query(`CREATE DATABASE ${name}`);
  const url = new URL(process.env.TEST_DATABASE_URL);
  url.pathname = `/${name}`;
  const db = new Kysely({ dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString: url.href }) }) });
  t.after(async () => {
    await db.destroy();
    await admin.query(`DROP DATABASE ${name}`);
    await admin.end();
  });
  // The espace as a process serves it once it has started: migrated, then answering over HTTP.
  async function reload() {
    await migrate(db, origin, secret);
    const app = tenantApp(db, origin, secret, provisionSecret);
    return (path, { headers = {}, body, method = body === undefined ? 'GET' : 'POST' } = {}) => app.request(`${origin}${path}`, {
      method,
      headers: { ...headers, ...(body !== undefined && { 'content-type': 'application/json' }) },
      ...(body !== undefined && { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    });
  }
  let request = await reload();
  if (provisioned) {
    assert.equal((await request('/api/provision', { headers: { authorization }, body: {
      name: 'Alpine', logoUrl: '/gaia.svg', color: '#315c49', email: 'ada@example.test',
    } })).status, 200);
  }
  if (before) {
    await before(db);
    request = await reload();
  }
  return { db, reload, request };
}

const read = async (request) => (await request(setting, { headers: { authorization } })).json();
const change = (request, enabled, headers = { authorization }) => request(setting, { method: 'PUT', headers, body: { enabled } });

test('an espace collects no feedback by default; only the administration channel reads and changes the setting, kept after a reload and isolated per espace', async t => {
  const alpine = await tenant(t, 'https://alpine.test');
  const leman = await tenant(t, 'https://leman.test');

  assert.equal((await alpine.request(setting)).status, 401);
  assert.equal((await alpine.request(setting, { headers: { authorization: 'Bearer wrong' } })).status, 401);
  assert.deepEqual(await read(alpine.request), { enabled: false });

  assert.equal((await change(alpine.request, true, {})).status, 401);
  assert.equal((await change(alpine.request, true, { authorization: 'Bearer wrong' })).status, 401);
  assert.equal((await change(alpine.request, 'true')).status, 400);
  assert.equal((await alpine.request(setting, { method: 'PUT', headers: { authorization }, body: { enabled: true, extra: 1 } })).status, 400);
  assert.deepEqual(await read(alpine.request), { enabled: false });

  // A change answers the applied state, and asking twice changes nothing more.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const enabled = await change(alpine.request, true);
    assert.equal(enabled.status, 200);
    assert.deepEqual(await enabled.json(), { enabled: true });
  }
  assert.deepEqual(await read(await alpine.reload()), { enabled: true });
  assert.deepEqual(await read(await leman.reload()), { enabled: false });

  const disabled = await change(alpine.request, false);
  assert.equal(disabled.status, 200);
  assert.deepEqual(await disabled.json(), { enabled: false });
  assert.deepEqual(await read(await alpine.reload()), { enabled: false });
});

test('an espace installed before feedback existed migrates without a manual step, and collects none', async t => {
  // The schema as the previous release left it: no trace of the feedback feature.
  const existing = await tenant(t, 'https://existing.test', {
    async before(db) {
      await sql`alter table gaia_workspace drop column feedback_enabled`.execute(db);
      await sql`delete from gaia_schema_feature_migration where name = 'user-feedback'`.execute(db);
    },
  });
  assert.deepEqual(await read(existing.request), { enabled: false });
  const enabled = await change(existing.request, true);
  assert.equal(enabled.status, 200);
  assert.deepEqual(await enabled.json(), { enabled: true });
});
