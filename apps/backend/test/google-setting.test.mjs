import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import { tenantApp } from '../dist/app.js';
import { migrate } from '../dist/migrate.js';

const secret = 'regression-only-auth-secret-shared-deliberately';
const provisionSecret = 'regression-only-provision-secret';
const authorization = `Bearer ${provisionSecret}`;
const provider = {};
const path = '/api/auth/google/setting';
const methods = '/api/auth/methods';

async function tenant(t, origin) {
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
  async function reload(adapter = provider) {
    await migrate(db, origin, secret);
    const app = tenantApp(db, origin, secret, provisionSecret, adapter);
    return (path, headers = {}, body) => app.request(`${origin}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { ...headers, ...(body && { 'content-type': 'application/json' }) },
      ...(body && { body: JSON.stringify(body) }),
    });
  }
  const request = await reload();
  assert.equal((await request('/api/provision', { authorization }, {
    name: 'Alpine', logoUrl: '/gaia.svg', color: '#315c49', email: 'ada@example.test',
  })).status, 200);
  return { db, reload, request };
}

test('new spaces default to disabled and the provider read and public methods report the same isolated persistent setting', async t => {
  const alpine = await tenant(t, 'https://alpine.test');
  const leman = await tenant(t, 'https://leman.test');
  assert.equal((await alpine.request(path)).status, 401);
  assert.equal((await alpine.request(path, { authorization: 'Bearer wrong' })).status, 401);
  assert.deepEqual(await (await alpine.request(path, { authorization })).json(), { google: false, revision: 0 });
  assert.deepEqual(await (await alpine.request(methods)).json(), { google: false });

  assert.equal((await alpine.request(path, {}, { google: true, revision: 0 })).status, 401);
  assert.equal((await alpine.request(path, { authorization }, { google: 'true', revision: 0 })).status, 400);
  const enable = await alpine.request(path, { authorization }, { google: true, revision: 0 });
  assert.equal(enable.status, 200);
  assert.deepEqual(await enable.json(), { google: true, revision: 1 });
  const alpineReload = await alpine.reload();
  const lemanReload = await leman.reload();
  assert.deepEqual(await (await alpineReload(path, { authorization })).json(), { google: true, revision: 1 });
  assert.deepEqual(await (await alpineReload(methods)).json(), { google: true });
  assert.deepEqual(await (await lemanReload(path, { authorization })).json(), { google: false, revision: 0 });
  assert.deepEqual(await (await lemanReload(methods)).json(), { google: false });
  assert.equal((await alpineReload(path, { authorization }, { google: false, revision: 0 })).status, 409);
  const disable = await alpineReload(path, { authorization }, { google: false, revision: 1 });
  assert.equal(disable.status, 200);
  assert.deepEqual(await disable.json(), { google: false, revision: 2 });
  assert.deepEqual(await (await alpineReload(methods)).json(), { google: false });

  const unavailable = await alpine.reload(null);
  assert.equal((await unavailable(path, { authorization })).status, 503);
  assert.equal((await unavailable(path, { authorization }, { google: true, revision: 2 })).status, 503);
  assert.deepEqual(await (await unavailable(methods)).json(), { google: false });
});
