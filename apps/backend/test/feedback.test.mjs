// Avis d’utilisateur (ticket #224): the espace keeps whether it collects them, off by default, read and
// changed over the administration channel only (#238). A member or an administrateur d’entreprise sends
// one from the application; only the administration channel reads them back (#239). Every avis
// here is fictitious.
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
const administrator = 'ada@example.test';
const member = 'louis@example.test';
const password = 'Avis-fiction-2026';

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
  let firstInvitation;
  if (provisioned) {
    const provision = await request('/api/provision', { headers: { authorization }, body: {
      name: 'Alpine', logoUrl: '/gaia.svg', color: '#315c49', email: administrator,
    } });
    assert.equal(provision.status, 200);
    firstInvitation = (await provision.json()).invitationUrl;
  }
  if (before) {
    await before(db);
    request = await reload();
  }
  // A person accepts their invitation and signs in: their session cookie.
  async function signIn(email, invitationUrl) {
    const token = new URLSearchParams(new URL(invitationUrl).hash.slice(1)).get('token');
    assert.equal((await request('/api/invitations/accept', { headers: { origin }, body: { token, password } })).status, 204);
    const session = await request('/api/auth/sign-in/email', { headers: { origin }, body: { email, password } });
    assert.equal(session.status, 200);
    return session.headers.getSetCookie().map(value => value.split(';', 1)[0]).join('; ');
  }
  return {
    db, origin,
    // The espace restarted: what answers from then on.
    async reload() { request = await reload(); return request; },
    get request() { return request; },
    // The first administrateur d’entreprise, then a member they invite, each signed in.
    async people() {
      const admin = await signIn(administrator, firstInvitation);
      const invitation = await request('/api/admin/invitations', { headers: { origin, cookie: admin }, body: { email: member, role: 'member', designer: false } });
      assert.equal(invitation.status, 201);
      return { admin, member: await signIn(member, (await invitation.json()).invitationUrl) };
    },
  };
}

const read = async (request) => (await request(setting, { headers: { authorization } })).json();
const change = (request, enabled, headers = { authorization }) => request(setting, { method: 'PUT', headers, body: { enabled } });
// What a signed-in person sends from the application, and what the administration channel reads back.
const send = (space, cookie, body, origin = space.origin) => space.request('/api/feedback', { headers: { origin, ...(cookie && { cookie }) }, body });
const received = async (space) => (await (await space.request('/api/feedback/provider', { headers: { authorization } })).json()).feedback;
const me = async (space, cookie) => (await space.request('/api/me', { headers: { cookie } })).json();

test('an espace collects no avis d’utilisateur by default; only the administration channel reads and changes the setting, kept after a reload and isolated per espace', async t => {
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

test('an espace installed before the avis d’utilisateur existed migrates without a manual step, and collects none', async t => {
  // The schema as the previous release left it: no trace of the avis d’utilisateur.
  const existing = await tenant(t, 'https://existing.test', {
    async before(db) {
      await sql`alter table gaia_workspace drop column feedback_enabled`.execute(db);
      await sql`drop table gaia_feedback`.execute(db);
      await sql`delete from gaia_schema_feature_migration where name in ('user-feedback', 'user-feedback-messages')`.execute(db);
    },
  });
  assert.deepEqual(await read(existing.request), { enabled: false });
  const enabled = await change(existing.request, true);
  assert.equal(enabled.status, 200);
  assert.deepEqual(await enabled.json(), { enabled: true });
  const { admin } = await existing.people();
  assert.equal((await send(existing, admin, { message: 'Tout marche bien chez nous.', page: 'chat' })).status, 204);
  assert.deepEqual((await received(existing)).map(({ message }) => message), ['Tout marche bien chez nous.']);
});

test('the member view says whether the espace collects avis d’utilisateur', async t => {
  const space = await tenant(t, 'https://alpine.test');
  const people = await space.people();

  assert.equal((await me(space, people.member)).feedbackEnabled, false);
  assert.equal((await change(space.request, true)).status, 200);
  assert.deepEqual(await me(space, people.member), { email: member, role: 'member', designer: false, feedbackEnabled: true });
  assert.equal((await me(space, people.admin)).feedbackEnabled, true);
});

test('a member and an administrateur d’entreprise send an avis d’utilisateur from a page of the application; the administration channel alone reads them, newest first', async t => {
  const space = await tenant(t, 'https://alpine.test');
  const other = await tenant(t, 'https://leman.test');
  const people = await space.people();
  const first = { message: 'Le bouton « Copier » ne répond pas sur mon téléphone.', page: 'chat' };

  // Off: nothing is recorded, and the refusal says why.
  const off = await send(space, people.member, first);
  assert.equal(off.status, 409);
  assert.deepEqual(await off.json(), { error: 'feedback_disabled' });
  assert.equal((await change(space.request, true)).status, 200);

  // Refused: no session, another origin, and every malformed request.
  assert.equal((await send(space, undefined, first)).status, 401);
  assert.equal((await send(space, people.member, first, 'https://ailleurs.test')).status, 403);
  for (const body of [
    { message: '', page: 'chat' },
    { message: ' \n\t ', page: 'chat' },
    { message: 'a'.repeat(4001), page: 'chat' },
    // A character the database cannot store is a malformed request, not a failure of the espace.
    { message: 'Une idée.\u0000', page: 'chat' },
    { message: 'Une idée.', page: 'inconnue' },
    { message: 'Une idée.', page: 'https://alpine.test/?thread=42' },
    { message: 'Une idée.' },
    { page: 'chat' },
    { message: 'Une idée.', page: 'chat', email: 'quelqu-un-d-autre@example.test' },
    '{',
  ]) {
    assert.equal((await send(space, people.member, body)).status, 400, JSON.stringify(body).slice(0, 80));
  }
  assert.deepEqual(await received(space), []);

  // Accepted for a member and for an administrateur d’entreprise, the message trimmed, at most 4 000 characters.
  assert.equal((await send(space, people.member, { ...first, message: `\n  ${first.message}  \n` })).status, 204);
  const second = { message: `Deux remarques :\n1. le journal est utile ;\n2. l’année manque.`, page: 'administration-journal' };
  assert.equal((await send(space, people.admin, second)).status, 204);
  assert.equal((await send(space, people.admin, { message: 'é'.repeat(4000), page: 'administration-credits' })).status, 204);
  assert.equal((await send(space, people.admin, { message: 'Une idée pour les invitations.', page: 'administration-utilisateurs' })).status, 204);
  assert.equal((await send(space, people.member, { message: 'Réglages clairs.', page: 'reglages' })).status, 204);

  const list = await received(space);
  assert.deepEqual(list.map(({ email, page }) => [email, page]), [
    [member, 'reglages'],
    [administrator, 'administration-utilisateurs'], [administrator, 'administration-credits'],
    [administrator, 'administration-journal'], [member, 'chat'],
  ]);
  assert.deepEqual([list[3].message, list[4].message], [second.message, first.message]);
  for (const entry of list) {
    assert.deepEqual(Object.keys(entry).sort(), ['createdAt', 'email', 'id', 'message', 'page']);
    assert.match(entry.id, /^[0-9a-f-]{36}$/);
    assert.ok(Math.abs(Date.parse(entry.createdAt) - Date.now()) < 60_000, entry.createdAt);
  }
  assert.equal(new Set(list.map(({ id }) => id)).size, list.length);

  // Nobody reads the avis but the administration channel: not the sender, not the administrateur d’entreprise.
  assert.equal((await space.request('/api/feedback/provider')).status, 401);
  assert.equal((await space.request('/api/feedback/provider', { headers: { authorization: 'Bearer wrong' } })).status, 401);
  for (const [cookie, paths] of [[people.member, ['/api/feedback', '/api/feedback/me']], [people.admin, ['/api/feedback', '/api/feedback/me', '/api/admin/feedback']]]) {
    assert.equal((await space.request('/api/feedback/provider', { headers: { cookie } })).status, 401);
    for (const path of paths) {
      assert.equal((await space.request(path, { headers: { cookie, origin: space.origin } })).status, 404, path);
    }
  }

  // Turned off, the espace refuses a new avis and keeps what it received, after a restart too; another
  // espace holds none of it.
  assert.equal((await change(space.request, false)).status, 200);
  assert.equal((await send(space, people.member, first)).status, 409);
  await space.reload();
  assert.deepEqual((await received(space)).map(({ id }) => id), list.map(({ id }) => id));
  assert.deepEqual(await received(other), []);
});
