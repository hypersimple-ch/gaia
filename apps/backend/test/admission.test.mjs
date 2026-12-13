import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import * as administration from '../../../scripts/check-design/administration.mjs';
import { bodyOf } from '../../../scripts/check-design/answers.mjs';
import * as connexion from '../../../scripts/check-design/connexion.mjs';

const { Pool } = pg;
const databaseUrl = process.env.TEST_DATABASE_URL;
const provisionSecret = 'regression-only-provisioning-secret';
const authSecret = 'regression-only-auth-secret-shared-deliberately';
const email = 'ada@example.test';
const alpinePassword = 'Alpine-passphrase-one';
const racingPassword = 'Racing-passphrase-two';
const lemanPassword = 'Le7!mQ2z';

async function launchTenant(cleanup, admin, host, { developmentInference = false } = {}) {
  const databaseName = `gaia_test_${randomUUID().replaceAll('-', '')}`;
  await admin.query(`CREATE DATABASE ${databaseName}`);
  const connection = new URL(databaseUrl);
  connection.pathname = `/${databaseName}`;
  const origin = host.startsWith('http://') ? host : `https://${host}`;
  const child = spawn(process.execPath, [fileURLToPath(new URL('../dist/server.js', import.meta.url))], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      PORT: '0',
      NODE_ENV: developmentInference ? 'development' : 'test',
      PUBLIC_ORIGIN: origin,
      DATABASE_URL: connection.href,
      BETTER_AUTH_SECRET: authSecret,
      PROVISION_SECRET: provisionSecret,
    },
  });
  const closed = new Promise((resolve) => child.once('close', resolve));
  cleanup.push(async () => {
    child.kill('SIGTERM');
    await closed;
    await admin.query(`DROP DATABASE ${databaseName} WITH (FORCE)`);
  });

  const port = await new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    child.once('error', reject);
    child.once('close', (code) => reject(new Error(`Backend exited before listening (${code}): ${stderr || stdout}`)));
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
      const match = /^Gaia backend listening on port (\d+)$/m.exec(stdout);
      if (match) resolve(Number(match[1]));
    });
  });

  return {
    origin,
    port,
    async withAccounting(work) {
      // Arrange billable usage through the real server-internal seam until #33 exposes real inference.
      const { creditsStore } = await import('../dist/credits.js');
      const database = new Kysely({ dialect: new PostgresDialect({ pool: new Pool({ connectionString: connection.href }) }) });
      try {
        await work(creditsStore(database));
      } finally {
        await database.destroy();
      }
    },
    async prepare(sql, parameters) {
      const pool = new Pool({ connectionString: connection.href });
      try {
        await pool.query(sql, parameters);
      } finally {
        await pool.end();
      }
    },
    request(path, { body, cookie, authorization, requestOrigin = origin, method = body === undefined ? 'GET' : 'POST' } = {}) {
      return fetch(`http://127.0.0.1:${port}${path}`, {
        method,
        signal: AbortSignal.timeout(10_000),
        headers: {
          origin: requestOrigin,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          ...(cookie ? { cookie } : {}),
          ...(authorization ? { authorization } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    },
  };
}

const provision = (tenant, branding, address = email, authorization = `Bearer ${provisionSecret}`) =>
  tenant.request('/api/provision', { body: { ...branding, email: address }, authorization });
const reissue = (tenant, authorization = `Bearer ${provisionSecret}`, body) =>
  tenant.request('/api/invitations/first/reissue', { method: 'POST', authorization, body });
const updateBranding = (tenant, branding, authorization = `Bearer ${provisionSecret}`, cookie) =>
  tenant.request('/api/branding', { method: 'PATCH', body: branding, authorization, cookie });
const preview = (tenant, token) =>
  tenant.request('/api/invitations/preview', { body: { token } });
const accept = (tenant, token, password) =>
  tenant.request('/api/invitations/accept', { body: { token, password } });
const signIn = (tenant, password, address = email) =>
  tenant.request('/api/auth/sign-in/email', { body: { email: address, password } });

async function invitation(tenant, response) {
  assert.ok(response.ok, `Provisioning returned ${response.status}`);
  const { invitationUrl, expiresAt } = await response.json();
  const url = new URL(invitationUrl);
  assert.equal(url.origin, tenant.origin);
  assert.equal(url.pathname, '/invitation');
  assert.equal(url.search, '');
  const token = new URLSearchParams(url.hash.slice(1)).get('token');
  assert.ok(token, 'Invitation must carry the token in its fragment');
  assert.equal(new Date(expiresAt).toISOString(), expiresAt);
  return { token, expiresAt };
}

async function assertRejectedPreview(tenant, token) {
  const response = await preview(tenant, token);
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: 'invalid_invitation' });
}

async function sessionCookie(response) {
  assert.equal(response.status, 200, await response.clone().text());
  const cookies = response.headers.getSetCookie();
  assert.ok(cookies.some((cookie) => /HttpOnly/i.test(cookie)), 'Sign-in issues an HTTP-only session cookie');
  assert.ok(cookies.every((cookie) => !/;\s*Domain=/i.test(cookie)), 'Cookies are host-only');
  return cookies.map((cookie) => cookie.split(';', 1)[0]).join('; ');
}

async function assertAdmin(tenant, cookie) {
  const response = await tenant.request('/api/me', { cookie });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { email, role: 'admin', designer: false, feedbackEnabled: false });
}

function tenantFixture(t) {
  assert.ok(databaseUrl, 'Set TEST_DATABASE_URL to a disposable PostgreSQL server/role with CREATEDB');
  const admin = new Pool({ connectionString: databaseUrl });
  const tenantCleanup = [];
  // Close the administrative pool after all tenants have stopped and their databases were removed.
  t.after(async () => {
    try {
      const results = await Promise.allSettled(tenantCleanup.map((cleanup) => cleanup()));
      const failures = results.filter((result) => result.status === 'rejected');
      if (failures.length) throw new AggregateError(failures.map((result) => result.reason));
    } finally {
      await admin.end();
    }
  });
  return (host, options) => launchTenant(tenantCleanup, admin, host, options);
}

test('supplier admits one nominated admin once; same-address accounts and sessions stay in their own company', { timeout: 45_000 }, async (t) => {
  const launch = tenantFixture(t);
  const alpine = await launch('alpine.test');
  const leman = await launch('leman.test');
  const alpineBrand = { name: 'Alpine', logoUrl: '/gaia.svg', color: '#315c49' };
  const lemanBrand = { name: 'Léman', logoUrl: 'https://assets.example.test/leman.svg', color: '#226699' };

  assert.equal((await alpine.request('/api/me')).status, 401);
  assert.equal((await provision(alpine, alpineBrand, email, 'Bearer incorrect')).status, 401);
  assert.equal((await provision(alpine, { ...alpineBrand, logoUrl: '/team logo.svg' })).status, 400);
  const signUp = await alpine.request('/api/auth/sign-up/email', {
    body: { name: 'Uninvited', email, password: alpinePassword, role: 'admin' },
  });
  assert.ok([403, 404].includes(signUp.status), 'Public sign-up is disabled');

  const initialAlpine = await invitation(alpine, await provision(alpine, alpineBrand, '  ADA@EXAMPLE.TEST  '));
  const alpineToken = initialAlpine.token;
  assert.deepEqual(await invitation(alpine, await provision(alpine, alpineBrand)), initialAlpine);
  assert.equal((await provision(alpine, lemanBrand)).status, 409);
  const { token: lemanToken } = await invitation(leman, await provision(leman, lemanBrand));
  assert.deepEqual(await (await alpine.request('/api/branding')).json(), alpineBrand);
  assert.deepEqual(await (await leman.request('/api/branding')).json(), lemanBrand);
  assert.equal((await signIn(alpine, alpinePassword)).status, 401);
  const attemptedIdentityOverride = await alpine.request('/api/invitations/accept', {
    body: { token: alpineToken, password: alpinePassword, email: 'someone-else@example.test' },
  });
  assert.equal(attemptedIdentityOverride.status, 400);
  assert.equal((await accept(leman, alpineToken, alpinePassword)).status, 404);

  assert.equal((await reissue(alpine, 'Bearer incorrect')).status, 401);
  assert.equal((await reissue(alpine, `Bearer ${provisionSecret}`, { email: 'not-an-email' })).status, 400);
  const replacement = await reissue(alpine);
  const rotatedAlpine = await invitation(alpine, replacement.clone());
  const { email: nominatedEmail } = await replacement.json();
  assert.equal(nominatedEmail, email);
  const activeAlpineToken = rotatedAlpine.token;
  assert.notEqual(activeAlpineToken, alpineToken);
  assert.deepEqual(await invitation(alpine, await provision(alpine, alpineBrand)), rotatedAlpine);
  assert.equal((await accept(alpine, alpineToken, alpinePassword)).status, 404);
  await assertRejectedPreview(alpine, alpineToken);

  const pendingPreview = await preview(alpine, activeAlpineToken);
  assert.equal(pendingPreview.status, 200);
  assert.equal(pendingPreview.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await pendingPreview.json(), { email });

  const attempts = await Promise.all([alpinePassword, racingPassword].map((password) =>
    accept(alpine, activeAlpineToken, password)));
  assert.deepEqual(attempts.map((response) => response.status).sort(), [204, 404]);
  const winner = attempts[0].status === 204 ? alpinePassword : racingPassword;
  const loser = winner === alpinePassword ? racingPassword : alpinePassword;
  assert.equal(attempts.find((response) => response.status === 204).headers.get('set-cookie'), null);
  assert.equal((await signIn(alpine, loser)).status, 401);
  assert.equal((await accept(alpine, activeAlpineToken, loser)).status, 404);
  await assertRejectedPreview(alpine, activeAlpineToken);
  assert.equal((await provision(alpine, alpineBrand)).status, 409);
  assert.equal((await reissue(alpine)).status, 409);
  assert.equal((await accept(leman, lemanToken, lemanPassword.slice(0, -1))).status, 400);
  assert.equal((await accept(leman, lemanToken, lemanPassword)).status, 204);
  assert.equal((await signIn(alpine, lemanPassword)).status, 401);
  assert.equal((await signIn(leman, winner)).status, 401);

  const alpineCookie = await sessionCookie(await signIn(alpine, winner, 'ADA@EXAMPLE.TEST'));
  const lemanCookie = await sessionCookie(await signIn(leman, lemanPassword));
  await assertAdmin(alpine, alpineCookie);
  await assertAdmin(leman, lemanCookie);
  assert.equal((await alpine.request('/api/me', { cookie: lemanCookie })).status, 401);
  assert.equal((await leman.request('/api/me', { cookie: alpineCookie })).status, 401);
  const signOut = await alpine.request('/api/auth/sign-out', { body: {}, cookie: alpineCookie });
  assert.equal(signOut.status, 200);
  assert.equal((await alpine.request('/api/me', { cookie: alpineCookie })).status, 401);
  await assertAdmin(leman, lemanCookie);
});

test('supplier can correct the nominated address only before the first admin accepts', { timeout: 45_000 }, async (t) => {
  const tenant = await tenantFixture(t)('corrected.test');
  const typo = 'daa@example.test';
  const brand = { name: 'Alpine', logoUrl: '', color: '#315c49' };
  const initial = await invitation(tenant, await provision(tenant, brand, typo));

  assert.equal((await reissue(tenant, 'Bearer incorrect', { email })).status, 401);
  assert.equal((await reissue(tenant, undefined, { email, ...brand })).status, 400);
  assert.deepEqual(await invitation(tenant, await provision(tenant, brand, typo)), initial);

  const response = await reissue(tenant, undefined, { email: '  ADA@EXAMPLE.TEST  ' });
  const replacement = await invitation(tenant, response.clone());
  assert.equal((await response.json()).email, email);
  assert.notEqual(replacement.token, initial.token);
  assert.equal((await provision(tenant, brand, typo)).status, 409);
  assert.deepEqual(await invitation(tenant, await provision(tenant, brand, email)), replacement);
  assert.equal((await accept(tenant, initial.token, alpinePassword)).status, 404);

  assert.equal((await accept(tenant, replacement.token, alpinePassword)).status, 204);
  assert.equal((await reissue(tenant, undefined, { email: typo })).status, 409);
  assert.equal((await signIn(tenant, alpinePassword, typo)).status, 401);
  await assertAdmin(tenant, await sessionCookie(await signIn(tenant, alpinePassword)));
});

test('a workspace not yet provisioned shows Gaia in nuit', { timeout: 45_000 }, async (t) => {
  const tenant = await tenantFixture(t)('default-branding.test');
  assert.deepEqual(await (await tenant.request('/api/branding')).json(), { name: 'Gaia', logoUrl: '', color: '#263E6C' });
});

test('supplier can edit an existing workspace’s branding without replacing its invitation or session', { timeout: 45_000 }, async (t) => {
  const tenant = await tenantFixture(t)('branding.test');
  const original = { name: 'Alpine', logoUrl: '', color: '#315c49' };
  const pendingBrand = { name: 'Alpine Group', logoUrl: '/alpine.svg', color: '#226699' };
  const activeBrand = { name: 'Alpine SA', logoUrl: 'https://assets.example.test/alpine.svg', color: '#226688' };
  assert.equal((await updateBranding(tenant, original)).status, 409);
  const existing = await invitation(tenant, await provision(tenant, original));

  assert.equal((await updateBranding(tenant, pendingBrand, 'Bearer incorrect')).status, 401);
  assert.equal((await updateBranding(tenant, { ...pendingBrand, email: 'other@example.test' })).status, 400);
  assert.equal((await updateBranding(tenant, { ...pendingBrand, logoUrl: '//assets.example.test/unsafe.svg' })).status, 400);
  assert.equal((await updateBranding(tenant, { ...pendingBrand, radius: 48 })).status, 400);
  assert.deepEqual(await (await tenant.request('/api/branding')).json(), original);

  const pendingEdit = await updateBranding(tenant, { ...pendingBrand, name: '  Alpine Group  ' });
  assert.equal(pendingEdit.status, 200);
  assert.deepEqual(await pendingEdit.json(), pendingBrand);
  assert.deepEqual(await (await tenant.request('/api/branding')).json(), pendingBrand);
  assert.deepEqual(await invitation(tenant, await provision(tenant, pendingBrand)), existing);
  assert.equal((await accept(tenant, existing.token, alpinePassword)).status, 204);

  const cookie = await sessionCookie(await signIn(tenant, alpinePassword));
  assert.equal((await updateBranding(tenant, activeBrand, null, cookie)).status, 401);
  assert.deepEqual(await (await tenant.request('/api/branding')).json(), pendingBrand);

  const activeEdit = await updateBranding(tenant, activeBrand);
  assert.equal(activeEdit.status, 200);
  assert.deepEqual(await activeEdit.json(), activeBrand);
  assert.deepEqual(await (await tenant.request('/api/branding')).json(), activeBrand);
  await assertAdmin(tenant, cookie);
  assert.equal((await accept(tenant, existing.token, alpinePassword)).status, 404);
});

test('company invitations bind one normalized address, rotate links, and activate the latest independent rights once', { timeout: 45_000 }, async (t) => {
  const launch = tenantFixture(t);
  const tenant = await launch('invite.test');
  const other = await launch('other-invite.test');
  const brand = { name: 'Alpine', logoUrl: '', color: '#315c49' };
  const first = await invitation(tenant, await provision(tenant, brand));
  assert.equal((await accept(tenant, first.token, alpinePassword)).status, 204);
  const cookie = await sessionCookie(await signIn(tenant, alpinePassword));
  const address = 'teammate@example.test';
  const path = '/api/admin/invitations';
  const body = { email: address, role: 'admin', designer: false };

  assert.equal((await tenant.request(path, { body })).status, 401);
  assert.equal((await tenant.request(path, { cookie, body, requestOrigin: other.origin })).status, 403);
  const candidates = await Promise.all([
    tenant.request(path, { cookie, body }),
    tenant.request(path, { cookie, body: { ...body, email: '  TEAMMATE@EXAMPLE.TEST  ' } }),
  ]);
  assert.deepEqual(candidates.map(({ status }) => status).sort(), [201, 409]);
  assert.deepEqual(await candidates.find(({ status }) => status === 409).json(), { error: 'invitation_pending' });
  const initial = await invitation(tenant, candidates.find(({ status }) => status === 201));
  assert.deepEqual(await (await preview(tenant, initial.token)).json(), { email: address });
  assert.equal((await accept(other, initial.token, racingPassword)).status, 404);
  assert.equal((await signIn(tenant, racingPassword, address)).status, 401);

  const users = await (await tenant.request('/api/admin/users', { cookie })).json();
  assert.deepEqual(users.members.map(({ email, role, designer, budget }) => ({ email, role, designer, budget })), [
    { email, role: 'admin', designer: false, budget: 0 },
  ]);
  const [{ id, sentAt, expiresAt }] = users.invitations;
  assert.equal(expiresAt, initial.expiresAt);
  assert.equal(Date.parse(expiresAt) - Date.parse(sentAt), 14 * 24 * 60 * 60 * 1000);
  const changeRights = (body) => tenant.request(`${path}/${id}`, { cookie, method: 'PATCH', body });
  for (const body of [undefined, {}, { role: 'owner' }, { designer: 'true' },
    { role: 'member', designer: true, email: 'override@example.test' }]) {
    const rejected = await changeRights(body);
    assert.equal(rejected.status, 400);
    assert.deepEqual(await rejected.json(), { error: 'invalid_request' });
  }
  const resentResponse = await tenant.request(`${path}/${id}/resend`, { cookie, method: 'POST' });
  assert.equal(resentResponse.status, 200);
  const resent = await invitation(tenant, resentResponse);
  assert.notEqual(resent.token, initial.token);
  await assertRejectedPreview(tenant, initial.token);
  assert.equal((await accept(tenant, initial.token, racingPassword)).status, 404);
  const changes = await Promise.all([
    changeRights({ role: 'member' }),
    changeRights({ designer: true }),
  ]);
  assert.deepEqual(changes.map(({ status }) => status), [204, 204]);
  assert.equal((await changeRights({ designer: true })).status, 204);

  const attempts = await Promise.all([racingPassword, lemanPassword].map((password) =>
    accept(tenant, resent.token, password)));
  assert.deepEqual(attempts.map(({ status }) => status).sort(), [204, 404]);
  assert.equal(attempts.find(({ status }) => status === 204).headers.get('set-cookie'), null);
  const winner = attempts[0].status === 204 ? racingPassword : lemanPassword;
  const loser = winner === racingPassword ? lemanPassword : racingPassword;
  assert.equal((await signIn(tenant, loser, address)).status, 401);
  const memberCookie = await sessionCookie(await signIn(tenant, winner, address));
  assert.deepEqual(await (await tenant.request('/api/me', { cookie: memberCookie })).json(),
    { email: address, role: 'member', designer: true, feedbackEnabled: false });
  assert.equal((await tenant.request('/api/admin/users', { cookie: memberCookie })).status, 403);
  assert.equal((await tenant.request(path, { cookie: memberCookie, body })).status, 403);
  assert.equal((await tenant.request(`${path}/${id}/resend`, { cookie, method: 'POST' })).status, 404);
  const duplicate = await tenant.request(path, { cookie, body });
  assert.equal(duplicate.status, 409);
  assert.deepEqual(await duplicate.json(), { error: 'member_exists' });
  const active = await (await tenant.request('/api/admin/users', { cookie })).json();
  assert.deepEqual(active.members.filter((member) => member.email === address).map(({ role, designer, budget }) =>
    ({ role, designer, budget })), [{ role: 'member', designer: true, budget: 0 }]);
  assert.deepEqual(active.invitations, []);
  const { events } = await (await tenant.request('/api/admin/journal', { cookie })).json();
  assert.deepEqual(events.filter((event) => event.targetEmail === address).map(({ actorEmail, action }) =>
    [actorEmail, action]), [
    [address, 'invitation_accepted'],
    [email, 'invitation_rights_changed'],
    [email, 'invitation_rights_changed'],
    [email, 'invitation_resent'],
    [email, 'invitation_created'],
  ]);
});

test('administrator changes take effect on existing sessions without permitting concurrent removal of the last admin', { timeout: 45_000 }, async (t) => {
  const tenant = await tenantFixture(t)('admins.test');
  const brand = { name: 'Alpine', logoUrl: '', color: '#315c49' };
  const first = await invitation(tenant, await provision(tenant, brand));
  assert.equal((await accept(tenant, first.token, alpinePassword)).status, 204);
  const initialCookie = await sessionCookie(await signIn(tenant, alpinePassword));
  const newAddress = 'second-admin@example.test';
  const invited = await invitation(tenant, await tenant.request('/api/admin/invitations', {
    cookie: initialCookie, body: { email: newAddress, role: 'member', designer: true },
  }));
  assert.equal((await accept(tenant, invited.token, racingPassword)).status, 204);
  const newCookie = await sessionCookie(await signIn(tenant, racingPassword, newAddress));
  const { members } = await (await tenant.request('/api/admin/users', { cookie: initialCookie })).json();
  const initialId = members.find((member) => member.email === email).id;
  const newId = members.find((member) => member.email === newAddress).id;
  function change(cookie, id, body) {
    return tenant.request(`/api/admin/members/${id}`, { method: 'PATCH', cookie, body });
  }

  const last = await change(initialCookie, initialId, { role: 'member', designer: true });
  assert.equal(last.status, 409);
  assert.deepEqual(await last.json(), { error: 'last_admin' });
  assert.equal((await change(initialCookie, initialId, { role: 'admin', designer: true })).status, 204);
  const changes = await Promise.all([
    change(initialCookie, newId, { role: 'admin' }),
    change(initialCookie, newId, { designer: false }),
  ]);
  assert.deepEqual(changes.map(({ status }) => status), [204, 204]);
  assert.equal((await change(initialCookie, newId, { designer: false })).status, 204);
  assert.deepEqual(await (await tenant.request('/api/me', { cookie: newCookie })).json(),
    { email: newAddress, role: 'admin', designer: false, feedbackEnabled: false });

  const [initial, promoted] = await Promise.all([
    change(initialCookie, newId, { role: 'member', designer: true }),
    change(newCookie, initialId, { role: 'member' }),
  ]);
  assert.deepEqual([initial.status, promoted.status].sort(), [204, 403]);
  const [remainingCookie, demotedCookie] = initial.status === 204 ? [initialCookie, newCookie] : [newCookie, initialCookie];
  const remainingId = initial.status === 204 ? initialId : newId;
  const lastRoleOnly = await change(remainingCookie, remainingId, { role: 'member' });
  assert.equal(lastRoleOnly.status, 409);
  assert.deepEqual(await lastRoleOnly.json(), { error: 'last_admin' });
  assert.equal((await tenant.request('/api/admin/journal', { cookie: demotedCookie })).status, 403);
  const state = await (await tenant.request('/api/admin/users', { cookie: remainingCookie })).json();
  assert.deepEqual(state.members.map(({ role }) => role).sort(), ['admin', 'member']);
  assert.deepEqual(await (await tenant.request('/api/me', { cookie: demotedCookie })).json(), {
    email: initial.status === 204 ? newAddress : email, role: 'member', designer: true, feedbackEnabled: false,
  });
  const { events } = await (await tenant.request('/api/admin/journal', { cookie: remainingCookie })).json();
  assert.deepEqual(events.filter(({ action }) => action === 'member_rights_changed').map(({ actorEmail, targetEmail }) =>
    [actorEmail, targetEmail]), [
    initial.status === 204 ? [email, newAddress] : [newAddress, email],
    [email, newAddress],
    [email, newAddress],
    [email, email],
  ]);
});

test('expired and cancelled links cannot admit users, and the journal exposes only retained actions in the current company', { timeout: 45_000 }, async (t) => {
  const launch = tenantFixture(t);
  const brand = { name: 'Alpine', logoUrl: '', color: '#315c49' };
  const activate = async (host, password) => {
    const tenant = await launch(host);
    const first = await invitation(tenant, await provision(tenant, brand));
    assert.equal((await accept(tenant, first.token, password)).status, 204);
    return { tenant, cookie: await sessionCookie(await signIn(tenant, password)) };
  };
  const { tenant, cookie } = await activate('journal.test', alpinePassword);
  const other = await activate('other-journal.test', racingPassword);
  const path = '/api/admin/invitations';
  const typo = 'typo@example.test';
  const corrected = 'corrected@example.test';
  const create = (tenant, cookie, address) =>
    tenant.request(path, { cookie, body: { email: address, role: 'member', designer: false } });
  const initial = await invitation(tenant, await create(tenant, cookie, typo));
  const [expired] = (await (await tenant.request('/api/admin/users', { cookie })).json()).invitations;
  // Age data in the disposable tenant fixture; exercise all outcomes through public HTTP.
  await tenant.prepare("UPDATE gaia_invitation SET sent_at = clock_timestamp() - interval '337 hours', expires_at = clock_timestamp() - interval '1 hour' WHERE id = $1", [expired.id]);
  await tenant.prepare("UPDATE gaia_journal.gaia_admin_event SET occurred_at = clock_timestamp() - interval '2160 hours' WHERE action = 'invitation_created' AND target_email = $1", [typo]);
  await tenant.prepare("UPDATE gaia_journal.gaia_admin_event SET occurred_at = clock_timestamp() - interval '2159 hours' WHERE action = 'invitation_accepted' AND target_email = $1", [email]);
  await assertRejectedPreview(tenant, initial.token);
  assert.equal((await accept(tenant, initial.token, lemanPassword)).status, 404);

  const resent = await invitation(tenant, await tenant.request(`${path}/${expired.id}/resend`, { cookie, method: 'POST' }));
  assert.notEqual(resent.token, initial.token);
  assert.equal((await tenant.request(`${path}/${expired.id}`, { cookie, method: 'DELETE' })).status, 204);
  assert.equal((await tenant.request(`${path}/${expired.id}`, { cookie, method: 'DELETE' })).status, 404);
  await assertRejectedPreview(tenant, resent.token);
  assert.equal((await accept(tenant, resent.token, lemanPassword)).status, 404);
  assert.equal((await signIn(tenant, lemanPassword, typo)).status, 401);

  const replacement = await invitation(tenant, await create(tenant, cookie, corrected));
  const elsewhere = await invitation(other.tenant, await create(other.tenant, other.cookie, corrected));
  await assertRejectedPreview(tenant, elsewhere.token);
  await assertRejectedPreview(other.tenant, replacement.token);
  assert.deepEqual(await (await preview(tenant, replacement.token)).json(), { email: corrected });

  const journalPath = '/api/admin/journal';
  assert.equal((await tenant.request(journalPath, { cookie: other.cookie })).status, 401);
  assert.equal((await tenant.request(journalPath, {
    cookie, body: { action: 'impersonation_started', targetEmail: 'private@example.test' },
  })).status, 404);
  const response = await tenant.request(journalPath, { cookie });
  assert.equal(response.status, 200);
  const { events } = await response.json();
  for (const { id, occurredAt, reason, ...entry } of events) {
    assert.match(id, /^[0-9a-f-]{36}$/);
    assert.equal(new Date(occurredAt).toISOString(), occurredAt);
    assert.equal(reason, null);
    assert.deepEqual(Object.keys(entry).sort(), ['action', 'actorEmail', 'targetEmail']);
  }
  assert.deepEqual(events.map(({ actorEmail, action, targetEmail }) => [actorEmail, action, targetEmail]), [
    [email, 'invitation_created', corrected],
    [email, 'invitation_cancelled', typo],
    [email, 'invitation_resent', typo],
    [email, 'invitation_accepted', email],
  ]);
  const otherJournal = await (await other.tenant.request(journalPath, { cookie: other.cookie })).json();
  assert.deepEqual(otherJournal.events.map(({ action, targetEmail }) => [action, targetEmail]), [
    ['invitation_created', corrected], ['invitation_accepted', email],
  ]);
});

test('acceptance cannot claim a token that has concurrently been resent or cancelled', { timeout: 45_000 }, async (t) => {
  const tenant = await tenantFixture(t)('invitation-race.test');
  const first = await invitation(tenant, await provision(tenant, { name: 'Alpine', logoUrl: '', color: '#315c49' }));
  assert.equal((await accept(tenant, first.token, alpinePassword)).status, 204);
  const cookie = await sessionCookie(await signIn(tenant, alpinePassword));
  const path = '/api/admin/invitations';
  const invite = async (address) => {
    const created = await invitation(tenant, await tenant.request(path, {
      cookie, body: { email: address, role: 'member', designer: false },
    }));
    const { invitations } = await (await tenant.request('/api/admin/users', { cookie })).json();
    return { ...created, id: invitations.find(({ email }) => email === address).id };
  };

  const rotated = await invite('rotation-race@example.test');
  const [rotation, firstClaim] = await Promise.all([
    tenant.request(`${path}/${rotated.id}/resend`, { cookie, method: 'POST' }),
    accept(tenant, rotated.token, racingPassword),
  ]);
  if (rotation.status === 200) {
    assert.equal(firstClaim.status, 404);
    const latest = await invitation(tenant, rotation);
    assert.equal((await accept(tenant, latest.token, racingPassword)).status, 204);
  } else {
    assert.equal(rotation.status, 404);
    assert.equal(firstClaim.status, 204);
  }
  await assertRejectedPreview(tenant, rotated.token);

  const address = 'cancellation-race@example.test';
  const cancelled = await invite(address);
  const [deletion, secondClaim] = await Promise.all([
    tenant.request(`${path}/${cancelled.id}`, { cookie, method: 'DELETE' }),
    accept(tenant, cancelled.token, lemanPassword),
  ]);
  assert.deepEqual([deletion.status, secondClaim.status].sort(), [204, 404]);
  assert.equal((await signIn(tenant, lemanPassword, address)).status, deletion.status === 204 ? 401 : 200);
  await assertRejectedPreview(tenant, cancelled.token);
});

async function creditTeam(t, host, options) {
  const tenant = await tenantFixture(t)(host, options);
  const first = await invitation(tenant, await provision(tenant, { name: 'Alpine', logoUrl: '', color: '#315c49' }));
  assert.equal((await accept(tenant, first.token, alpinePassword)).status, 204);
  const cookie = await sessionCookie(await signIn(tenant, alpinePassword));
  const address = 'colleague@example.test';
  const second = await invitation(tenant, await tenant.request('/api/admin/invitations', {
    cookie, body: { email: address, role: 'member', designer: false },
  }));
  assert.equal((await accept(tenant, second.token, racingPassword)).status, 204);
  const memberCookie = await sessionCookie(await signIn(tenant, racingPassword, address));
  const { members } = await (await tenant.request('/api/admin/users', { cookie })).json();
  const adminId = members.find((member) => member.email === email).id;
  const memberId = members.find((member) => member.email === address).id;
  const startsOn = new Date().toISOString().slice(0, 10);
  const endsOn = new Date(Date.parse(startsOn) + 28 * 86_400_000).toISOString().slice(0, 10);
  return { tenant, cookie, memberCookie, adminId, memberId, initial: { startsOn, endsOn, envelope: 100 } };
}

test('the company envelope bounds concurrent and multi-member allocations through HTTP', { timeout: 45_000 }, async (t) => {
  const { tenant, cookie, memberCookie, adminId, memberId, initial } = await creditTeam(t, 'credits.test');
  const credits = () => tenant.request('/api/admin/credits', { cookie });
  const own = () => tenant.request('/api/credits/me', { cookie: memberCookie });
  const initialize = (body, authorization, requestCookie) =>
    tenant.request('/api/credits/initialize', { body, authorization, cookie: requestCookie });

  const bearer = `Bearer ${provisionSecret}`;
  assert.deepEqual(await (await credits()).json(), { cycle: null, alerts: [] });
  assert.deepEqual(await (await own()).json(), { percentUsed: null, alerts: [] });
  assert.equal((await initialize(initial, undefined, cookie)).status, 401);
  assert.equal((await initialize({ ...initial, envelope: -1 }, bearer)).status, 400);
  const initialized = await initialize(initial, bearer);
  assert.equal(initialized.status, 200);
  const { cycleId } = await initialized.json();
  assert.deepEqual(await (await initialize(initial, bearer)).json(), { cycleId });
  assert.equal((await initialize({ ...initial, envelope: 101 }, bearer)).status, 409);

  const allocation = (id, previousBudget, budget) => ({ memberId: id, previousBudget, budget });
  const allocate = (allocations, { reason = 'Répartition initiale', ...options } = {}) => tenant.request('/api/admin/credits/allocations', {
    method: 'PUT', cookie, body: { cycleId, allocations, reason }, ...options,
  });
  assert.equal((await tenant.request('/api/admin/credits', { cookie: memberCookie })).status, 403);
  assert.equal((await allocate([allocation(memberId, 0, 1)], { cookie: memberCookie })).status, 403);
  assert.equal((await allocate([allocation(memberId, 0, 1)], { requestOrigin: 'https://other.test' })).status, 403);
  const allocations = [allocation(memberId, 0, 1)];
  for (const reason of [undefined, '   ', 'a'.repeat(161)]) {
    assert.equal((await allocate(allocations, { body: { cycleId, allocations, reason } })).status, 400);
  }
  const contenders = await Promise.all([adminId, memberId].map((id) => allocate([allocation(id, 0, 70)])));
  assert.deepEqual(contenders.map(({ status }) => status).sort(), [200, 409]);
  assert.equal((await tenant.request('/api/credits/me')).status, 401);
  assert.deepEqual(await contenders.find(({ status }) => status === 409).json(), { error: 'envelope_exceeded' });
  const winner = contenders[0].status === 200 ? adminId : memberId;
  const loser = winner === adminId ? memberId : adminId;

  const before = await (await credits()).json();
  assert.equal(before.cycle.unallocated, 30);
  assert.equal((await allocate([allocation(winner, 70, 35), allocation(loser, 0, 66)])).status, 409);
  assert.deepEqual(await (await credits()).json(), before, 'a rejected batch changes neither budget');
  const updated = await allocate([allocation(loser, 0, 60), allocation(winner, 70, 40)],
    { reason: '  Rééquilibrage du budget  ' });
  assert.equal(updated.status, 200);
  const after = await updated.json();
  assert.equal(after.cycle.unallocated, 0);
  assert.equal(after.members.find(({ id }) => id === loser).budget, 60);
  assert.equal(after.members.find(({ id }) => id === winner).budget, 40);
  assert.deepEqual(await (await allocate([allocation(winner, 70, 35)])).json(), { error: 'allocation_changed' });
  assert.deepEqual(await (await own()).json(), { percentUsed: 0, alerts: [] });
  assert.equal((await tenant.request('/api/admin/journal', { cookie: memberCookie })).status, 403);
  const { events } = await (await tenant.request('/api/admin/journal', { cookie })).json();
  const budgetEvents = events.filter(({ action }) => action === 'member_budget_changed');
  assert.deepEqual(budgetEvents.map(({ actorEmail, targetEmail, reason }) => [actorEmail, targetEmail, reason]).sort(), [
    [email, email, 'Rééquilibrage du budget'],
    [email, 'colleague@example.test', 'Rééquilibrage du budget'],
    [email, winner === adminId ? email : 'colleague@example.test', 'Répartition initiale'],
  ].sort(), 'only committed budgets appear in the administrative journal, with the same reason for both changes');
  assert.ok(budgetEvents.every(({ occurredAt }) => new Date(occurredAt).toISOString() === occurredAt));
});

test('durable threshold notices are scoped and redistribution preserves charged usage', { timeout: 45_000 }, async (t) => {
  const { tenant, cookie, memberCookie, adminId, memberId, initial } = await creditTeam(t, 'credit-alerts.test');
  const initialized = await tenant.request('/api/credits/initialize', {
    body: initial, authorization: `Bearer ${provisionSecret}`,
  });
  assert.equal(initialized.status, 200);
  const { cycleId } = await initialized.json();
  const allocate = (allocations) => tenant.request('/api/admin/credits/allocations', {
    method: 'PUT', cookie, body: { cycleId, allocations, reason: 'Répartition des crédits' },
  });
  const admin = async () => (await tenant.request('/api/admin/credits', { cookie })).json();
  const own = async (userCookie = memberCookie) => (await tenant.request('/api/credits/me', { cookie: userCookie })).json();
  const acknowledge = (id, scope, userCookie) => tenant.request(`/api/credits/alerts/${id}/acknowledge`, {
    method: 'PUT', cookie: userCookie, body: { scope },
  });
  assert.equal((await allocate([{ memberId, previousBudget: 0, budget: 100 }])).status, 200);

  await tenant.withAccounting(async (accounting) => {
    const step = await accounting.startStep(memberId);
    await accounting.recordUsage(step, { id: randomUUID(), model: 'Modèle A', weightedMicrocredits: 79_000_000 });
  });
  assert.deepEqual(await own(), { percentUsed: 79, alerts: [] });
  const reduced = await allocate([{ memberId, previousBudget: 100, budget: 98 }]);
  assert.equal(reduced.status, 200);
  const individual = await own();
  assert.equal(individual.percentUsed, 80);
  assert.equal(individual.alerts.length, 1, 'a budget reduction crossing 80% produces one individual notice');
  assert.deepEqual(await own(cookie), { percentUsed: null, alerts: [] });
  assert.deepEqual((await admin()).alerts, [], 'individual usage does not trigger the company threshold');
  const [{ id: alertId }] = individual.alerts;
  assert.equal((await acknowledge(alertId, 'individual', cookie)).status, 404);
  assert.equal((await acknowledge(alertId, 'individual', memberCookie)).status, 204);
  assert.deepEqual(await own(), { percentUsed: 80, alerts: [] });

  assert.equal((await allocate([{ memberId, previousBudget: 98, budget: 100 }])).status, 200);
  assert.equal((await allocate([{ memberId, previousBudget: 100, budget: 98 }])).status, 200);
  assert.deepEqual(await own(), { percentUsed: 80, alerts: [] }, 'recrossing cannot resend a dismissed alert');
  assert.deepEqual(await (await allocate([
    { memberId, previousBudget: 98, budget: 78 }, { memberId: adminId, previousBudget: 0, budget: 22 },
  ])).json(), { error: 'budget_below_usage' });
  const redistributed = await allocate([
    { memberId, previousBudget: 98, budget: 90 }, { memberId: adminId, previousBudget: 0, budget: 10 },
  ]);
  assert.equal(redistributed.status, 200);
  const summary = await redistributed.json();
  assert.equal(summary.cycle.consumed, 79);
  assert.equal(summary.members.find(({ id }) => id === memberId).consumed, 79);
  assert.deepEqual(summary.byModel, [{ model: 'Modèle A', consumed: 79 }]);
});

test('HTTP shows capped, deduplicated usage and separates company notices from personal notices', { timeout: 45_000 }, async (t) => {
  const { tenant, cookie, memberCookie, adminId, memberId, initial } = await creditTeam(t, 'credit-settlement.test');
  const initialized = await tenant.request('/api/credits/initialize', {
    body: initial, authorization: `Bearer ${provisionSecret}`,
  });
  assert.equal(initialized.status, 200);
  const { cycleId } = await initialized.json();
  const allocated = await tenant.request('/api/admin/credits/allocations', {
    method: 'PUT', cookie, body: { cycleId, reason: 'Répartition initiale', allocations: [
      { memberId, previousBudget: 0, budget: 90 }, { memberId: adminId, previousBudget: 0, budget: 10 },
    ] },
  });
  assert.equal(allocated.status, 200);

  const admin = async (userCookie = cookie) =>
    (await tenant.request('/api/admin/credits', { cookie: userCookie })).json();
  const own = async (userCookie = memberCookie) =>
    (await tenant.request('/api/credits/me', { cookie: userCookie })).json();
  await tenant.withAccounting(async (accounting) => {
    const step = await accounting.startStep(memberId);
    await accounting.recordUsage(step, { id: randomUUID(), model: 'Modèle A', weightedMicrocredits: 79_000_000 });
    assert.deepEqual((await admin()).alerts, []);
    const personal = await own();
    assert.deepEqual(Object.keys(personal).sort(), ['alerts', 'percentUsed']);
    assert.equal(personal.percentUsed, 87);
    assert.deepEqual(Object.keys(personal.alerts[0]).sort(), ['endsOn', 'id', 'startsOn']);

    const crossing = { id: randomUUID(), model: 'Modèle B', weightedMicrocredits: 1_000_000 };
    await Promise.all([accounting.recordUsage(step, crossing), accounting.recordUsage(step, crossing)]);
    const atCompanyThreshold = await admin();
    assert.equal(atCompanyThreshold.cycle.consumed, 80);
    assert.equal(atCompanyThreshold.alerts.length, 1);
    assert.notEqual(atCompanyThreshold.alerts[0].id, personal.alerts[0].id);
    const alertPath = '/api/admin/credits/alert';
    assert.equal((await tenant.request(alertPath, { cookie: memberCookie })).status, 403);
    assert.deepEqual(await (await tenant.request(alertPath, { cookie })).json(), { alerts: atCompanyThreshold.alerts });
    assert.deepEqual((await own()).alerts, personal.alerts);
    assert.deepEqual(await own(cookie), { percentUsed: 0, alerts: [] });

    const [second, third] = await Promise.all([accounting.startStep(memberId), accounting.startStep(memberId)]);
    await Promise.all([second, third].map((pending) => accounting.recordUsage(pending, {
      id: randomUUID(), model: 'Modèle B', weightedMicrocredits: 8_000_000,
    })));
    const after = await admin();
    assert.equal(after.cycle.consumed, 90);
    assert.deepEqual(after.byModel, [{ model: 'Modèle A', consumed: 79 }, { model: 'Modèle B', consumed: 11 }]);
    assert.deepEqual(after.alerts, atCompanyThreshold.alerts, 'the original company notice remains readable');
    assert.deepEqual(await own(), { percentUsed: 100, alerts: personal.alerts });
  });
  const { alerts: [alert] } = await admin();
  const acknowledge = (userCookie) => tenant.request(`/api/credits/alerts/${alert.id}/acknowledge`, {
    method: 'PUT', cookie: userCookie, body: { scope: 'company' },
  });
  assert.equal((await acknowledge(memberCookie)).status, 404);
  assert.equal((await acknowledge(cookie)).status, 204);
  assert.deepEqual((await admin()).alerts, []);

  assert.equal((await tenant.request(`/api/admin/members/${memberId}`, {
    method: 'PATCH', cookie, body: { role: 'admin' },
  })).status, 204);
  assert.deepEqual((await admin(memberCookie)).alerts, [alert], 'one admin cannot dismiss the other’s notice');
  assert.equal((await acknowledge(memberCookie)).status, 204);
  assert.deepEqual((await admin(memberCookie)).alerts, []);
  assert.equal((await own()).alerts.length, 1, 'acknowledging the company notice does not acknowledge personal usage');
});

test('usage completed after expiry settles once against the authorizing budget, not the next cycle', { timeout: 45_000 }, async (t) => {
  const { tenant, cookie, memberCookie, memberId, initial } = await creditTeam(t, 'credit-expiry.test');
  const initialized = await tenant.request('/api/credits/initialize', {
    body: initial, authorization: `Bearer ${provisionSecret}`,
  });
  assert.equal(initialized.status, 200);
  const { cycleId } = await initialized.json();
  const allocated = await tenant.request('/api/admin/credits/allocations', {
    method: 'PUT', cookie, body: { cycleId, reason: 'Répartition initiale',
      allocations: [{ memberId, previousBudget: 0, budget: 90 }] },
  });
  assert.equal(allocated.status, 200);

  const nextId = randomUUID();
  await tenant.withAccounting(async (accounting) => {
    const step = await accounting.startStep(memberId);
    await accounting.recordUsage(step, { id: randomUUID(), model: 'Modèle A', weightedMicrocredits: 65_000_000 });
    await tenant.prepare(`UPDATE gaia_credit_cycle
      SET starts_on = $2::date - 28, ends_on = $2::date WHERE id = $1`, [cycleId, initial.startsOn]);
    await tenant.prepare(`INSERT INTO gaia_credit_cycle (id, starts_on, ends_on, envelope)
      VALUES ($1, $2, $3, 100)`, [nextId, initial.startsOn, initial.endsOn]);
    await tenant.prepare(`INSERT INTO gaia_credit_allocation (cycle_id, user_id, budget)
      VALUES ($1, $2, 100)`, [nextId, memberId]);

    const event = { id: randomUUID(), model: 'Modèle B', weightedMicrocredits: 50_000_000 };
    assert.deepEqual(await accounting.recordUsage(step, event), { charged: 25, exhausted: true });
    assert.deepEqual(await accounting.recordUsage(step, event), { charged: 25, exhausted: true });
  });

  const summary = await (await tenant.request('/api/admin/credits', { cookie })).json();
  assert.equal(summary.cycle.id, nextId);
  assert.equal(summary.cycle.consumed, 0);
  assert.deepEqual(summary.byModel, []);
  const own = await (await tenant.request('/api/credits/me', { cookie: memberCookie })).json();
  assert.equal(own.percentUsed, 0);

  // Cross the thresholds in the new cycle too, then expire it so both notices must remain actionable.
  await tenant.withAccounting(async (accounting) => {
    const step = await accounting.startStep(memberId);
    await accounting.recordUsage(step, { id: randomUUID(), model: 'Modèle A', weightedMicrocredits: 80_000_000 });
  });
  await tenant.prepare(`UPDATE gaia_credit_cycle SET starts_on = $2::date - 56, ends_on = $2::date - 28
    WHERE id = $1`, [cycleId, initial.startsOn]);
  await tenant.prepare(`UPDATE gaia_credit_cycle SET starts_on = $2::date - 28, ends_on = $2::date
    WHERE id = $1`, [nextId, initial.startsOn]);
  const pending = async (path, userCookie) => (await tenant.request(path, { cookie: userCookie })).json();
  const personal = () => pending('/api/credits/me', memberCookie);
  const company = () => pending('/api/admin/credits/alert', cookie);
  const acknowledge = (id, scope, userCookie) => tenant.request(`/api/credits/alerts/${id}/acknowledge`, {
    method: 'PUT', cookie: userCookie, body: { scope },
  });
  const expired = await personal();
  assert.equal(expired.percentUsed, null);
  assert.equal(expired.alerts?.length, 2, 'both unread individual alerts survive expiry');
  const companyAlerts = (await company()).alerts;
  assert.deepEqual(await pending('/api/admin/credits', cookie), { cycle: null, alerts: companyAlerts });
  const expectedEnds = [28, 0].map((days) =>
    new Date(Date.parse(initial.startsOn) - days * 86_400_000).toISOString().slice(0, 10));
  assert.deepEqual(expired.alerts.map(({ endsOn }) => endsOn), expectedEnds);
  assert.deepEqual(companyAlerts.map(({ endsOn }) => endsOn), expectedEnds);
  assert.equal((await acknowledge(expired.alerts[0].id, 'individual', cookie)).status, 404);
  assert.equal((await acknowledge(companyAlerts[0].id, 'company', memberCookie)).status, 404);
  assert.equal((await acknowledge(companyAlerts[0].id, 'individual', cookie)).status, 404);
  for (const [scope, alerts, read, recipient] of [
    ['individual', expired.alerts, personal, memberCookie], ['company', companyAlerts, company, cookie],
  ]) {
    assert.equal((await acknowledge(alerts[0].id, scope, recipient)).status, 204);
    assert.deepEqual((await read()).alerts, alerts.slice(1));
    assert.equal((await acknowledge(alerts[0].id, scope, recipient)).status, 204);
    assert.equal((await acknowledge(alerts[1].id, scope, recipient)).status, 204);
    assert.deepEqual((await read()).alerts, []);
  }
});

test('provider adjustments are authorized, preserve current budgets, and expose a bounded next cycle', { timeout: 45_000 }, async (t) => {
  const { tenant, cookie, memberCookie, adminId, memberId, initial } = await creditTeam(t, 'renewal.test');
  const authorization = `Bearer ${provisionSecret}`;
  const { cycleId } = await (await tenant.request('/api/credits/initialize', { body: initial, authorization })).json();
  const allocate = (allocations) => tenant.request('/api/admin/credits/allocations', {
    method: 'PUT', cookie, body: { cycleId, allocations, reason: 'Répartition' },
  });
  assert.equal((await allocate([
    { memberId: adminId, previousBudget: 0, budget: 40 },
    { memberId, previousBudget: 0, budget: 60 },
  ])).status, 200);
  const adjust = (kind, amount, expectedEnvelope, expectedNextEnvelope, bearer = authorization) => tenant.request('/api/credits/adjust', {
    authorization: bearer, cookie, body: { cycleId, kind, amount, expectedEnvelope, expectedNextEnvelope, reason: 'Contrat pilote', actor: 'gaia@example.test' },
  });
  assert.equal((await adjust('recurring', 80, 100, 100, 'Bearer invalid')).status, 401);
  assert.equal((await adjust('recurring', 80, 100, 100)).status, 200);
  const admin = async () => (await tenant.request('/api/admin/credits', { cookie })).json();
  const reduced = await admin();
  assert.equal(reduced.cycle.envelope, 100);
  assert.equal(reduced.next.envelope, 80);
  assert.equal(reduced.next.members.find(({ id }) => id === memberId).budget, 48);
  assert.equal((await adjust('supplement', 30, 100, 80)).status, 200);
  assert.equal((await adjust('supplement', 30, 100, 80)).status, 409);
  assert.equal((await admin()).cycle.envelope, 130);
  assert.equal((await admin()).next.envelope, 80);
  assert.equal((await adjust('recurring', 120, 130, 80)).status, 200);
  assert.equal((await admin()).cycle.envelope, 150);
  assert.equal((await admin()).next.envelope, 120);
  assert.deepEqual(await (await tenant.request('/api/credits/initialize', { body: initial, authorization })).json(), { cycleId });
  assert.equal((await tenant.request('/api/credits/provider', { cookie })).status, 401);
  const provider = await (await tenant.request('/api/credits/provider', { authorization })).json();
  assert.deepEqual(provider, {
    cycle: { id: cycleId, startsOn: initial.startsOn, endsOn: initial.endsOn, envelope: 150 },
    recurring: 120, supplement: 30,
    next: { startsOn: initial.endsOn, endsOn: (await admin()).next.endsOn, envelope: 120 },
  }, 'the provider receives envelope details, not private individual data');
  assert.deepEqual(await (await tenant.request('/api/me', { cookie: memberCookie })).json(), {
    email: 'colleague@example.test', role: 'member', designer: false, feedbackEnabled: false,
  });
  assert.equal((await tenant.request('/api/admin/credits', { cookie: memberCookie })).status, 403);
  const { events } = await (await tenant.request('/api/admin/journal', { cookie })).json();
  assert.equal(events.filter(({ action, actorEmail, reason }) =>
    action === 'credit_envelope_changed' && actorEmail === 'gaia@example.test' && reason === 'Contrat pilote').length, 3);
});

test('the next cycle applies its planned allocation without carrying credits, usage, or alert acknowledgements forward', { timeout: 45_000 }, async (t) => {
  const { tenant, cookie, memberCookie, adminId, memberId, initial } = await creditTeam(t, 'renewal-date.test');
  const authorization = `Bearer ${provisionSecret}`;
  const { cycleId } = await (await tenant.request('/api/credits/initialize', { body: initial, authorization })).json();
  const allocate = (path, allocations, actor = cookie) => tenant.request(`/api/admin/credits/${path}`, {
    method: 'PUT', cookie: actor, body: { cycleId, allocations, reason: 'Répartition' },
  });
  assert.equal((await allocate('allocations', [{ memberId, previousBudget: 0, budget: 100 }])).status, 200);
  assert.equal((await tenant.request('/api/credits/adjust', {
    authorization, body: { cycleId, kind: 'recurring', amount: 80, expectedEnvelope: 100, expectedNextEnvelope: 100,
      reason: 'Baisse prévue', actor: 'gaia@example.test' },
  })).status, 200);
  assert.equal((await tenant.request('/api/credits/adjust', {
    authorization, body: { cycleId, kind: 'supplement', amount: 30, expectedEnvelope: 100, expectedNextEnvelope: 80,
      reason: 'Achat hors application', actor: 'gaia@example.test' },
  })).status, 200);
  assert.equal((await allocate('allocations', [{ memberId, previousBudget: 100, budget: 130 }])).status, 200);
  const planned = [{ memberId, previousBudget: 80, budget: 55 }, { memberId: adminId, previousBudget: 0, budget: 25 }];
  assert.equal((await allocate('next-allocations', planned, memberCookie)).status, 403);
  assert.equal((await allocate('next-allocations', [{ memberId, previousBudget: 80, budget: 81 }])).status, 409);
  assert.equal((await allocate('next-allocations', planned)).status, 200);
  const admin = async () => (await tenant.request('/api/admin/credits', { cookie })).json();
  assert.equal((await admin()).members.find(({ id }) => id === memberId).budget, 130);
  await tenant.withAccounting(async (accounting) => {
    const step = await accounting.startStep(memberId);
    await accounting.recordUsage(step, { id: randomUUID(), model: 'Modèle A', weightedMicrocredits: 117_000_000 });
  });
  const own = async () => (await tenant.request('/api/credits/me', { cookie: memberCookie })).json();
  const oldAlert = (await own()).alerts[0];
  assert.equal((await tenant.request(`/api/credits/alerts/${oldAlert.id}/acknowledge`, {
    method: 'PUT', cookie: memberCookie, body: { scope: 'individual' },
  })).status, 204);
  const oldCompanyAlert = (await admin()).alerts[0];
  assert.equal((await tenant.request(`/api/credits/alerts/${oldCompanyAlert.id}/acknowledge`, {
    method: 'PUT', cookie, body: { scope: 'company' },
  })).status, 204);
  const { events } = await (await tenant.request('/api/admin/journal', { cookie })).json();
  const plannedEvents = events.filter(event => event.action === 'next_budget_changed');
  assert.equal(plannedEvents.length, 2);
  assert.ok(plannedEvents.every(event => event.actorEmail === email && event.reason === 'Répartition' &&
    new Date(event.occurredAt).toISOString() === event.occurredAt));
  // Arrange elapsed time without invoking a private renewal function or creating the new cycle.
  await tenant.prepare('UPDATE gaia_credit_cycle SET starts_on = $2::date - 28, ends_on = $2::date WHERE id = $1',
    [cycleId, initial.startsOn]);
  const renewed = await admin();
  assert.notEqual(renewed.cycle.id, cycleId);
  assert.equal(renewed.cycle.startsOn, initial.startsOn);
  assert.equal(renewed.cycle.envelope, 80);
  assert.equal(renewed.cycle.consumed, 0);
  assert.equal(renewed.supplement, 0);
  assert.equal(renewed.members.find(({ id }) => id === memberId).budget, 55);
  assert.equal(renewed.members.find(({ id }) => id === adminId).budget, 25);
  assert.deepEqual(await own(), { percentUsed: 0, alerts: [] });
  assert.deepEqual(renewed.alerts, []);
  await tenant.withAccounting(async (accounting) => {
    const step = await accounting.startStep(memberId);
    await accounting.recordUsage(step, { id: randomUUID(), model: 'Modèle A', weightedMicrocredits: 44_000_000 });
    const adminStep = await accounting.startStep(adminId);
    await accounting.recordUsage(adminStep, { id: randomUUID(), model: 'Modèle A', weightedMicrocredits: 20_000_000 });
  });
  const current = await own();
  assert.equal(current.percentUsed, 80);
  assert.equal(current.alerts.length, 1);
  assert.notEqual(current.alerts[0].id, oldAlert.id);
  const currentCompany = await admin();
  assert.equal(currentCompany.cycle.consumed, 64);
  assert.equal(currentCompany.alerts.length, 1);
  assert.notEqual(currentCompany.alerts[0].id, oldCompanyAlert.id);
});

// Asserts that an answer the rendered design check makes up has the shape of the espace's real answer: the
// same type, the same keys and values of the same shape, the items of a list as those of the real list. An
// empty list has the shape of any list: the check empties lists the espace fills.
function assertShape(made, real, where) {
  const kind = (value) => (value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value);
  assert.equal(kind(made), kind(real), `${where} : ${kind(made)} au lieu de ${kind(real)}`);
  if (kind(made) === 'array') {
    if (made.length) assert.ok(real.length, `${where} : la vraie liste est vide, rien à quoi comparer`);
    made.forEach((item, index) => assertShape(item, real[Math.min(index, real.length - 1)], `${where}[${index}]`));
  } else if (kind(made) === 'object') {
    assert.deepEqual(Object.keys(made).sort(), Object.keys(real).sort(), `${where} : clés`);
    for (const key of Object.keys(made)) assertShape(made[key], real[key], `${where}.${key}`);
  }
}

// A response of the espace as an answer: its status and its body.
const answerOf = async (response) => ({ status: response.status, body: await response.json() });

test('the administration and sign-in answers the rendered design check makes up have the status and the shape of the real ones', { timeout: 45_000 }, async (t) => {
  const { tenant, cookie, memberCookie, adminId, memberId, initial } = await creditTeam(t, 'design-check.test');
  const admin = (path, options) => tenant.request(path, { cookie, ...options }).then(answerOf);

  // What an espace answers before it is prepared as the check prepares it: no pending invitation, no credit
  // cycle; and what the administration answers someone who is not administrateur.
  const withoutInvitation = await admin('/api/admin/users');
  const withoutCycle = await admin('/api/admin/credits');
  const refused = await Promise.all(['users', 'credits', 'journal'].map((section) =>
    tenant.request(`/api/admin/${section}`, { cookie: memberCookie }).then(answerOf)));
  // What it answers once the session has lapsed: as to someone signed out; and to a wrong password.
  const signedOut = await Promise.all(['users', 'credits', 'journal'].map((section) =>
    tenant.request(`/api/admin/${section}`).then(answerOf)));
  const wrongPassword = await answerOf(await signIn(tenant, 'mot-de-passe-fictif'));

  // An espace prepared as the check prepares its own (scripts/check-design-screen.mjs: a pending invitation, a
  // credit cycle in which both have a budget), with other amounts and without the 80 % alerts, which the
  // made-up answers pass on as the espace gives them; then what the administration answers for it: the data
  // the made-up answers are made from.
  const invited = await admin('/api/admin/invitations', { body: { email: 'ada.design@example.test', role: 'member', designer: true } });
  const { cycleId } = await (await tenant.request('/api/credits/initialize', { body: initial, authorization: `Bearer ${provisionSecret}` })).json();
  const budgets = (path, allocations) => admin(`/api/admin/credits/${path}`, { method: 'PUT', body: { cycleId, reason: 'Vérification du design', allocations } });
  assert.equal((await budgets('allocations', [{ memberId: adminId, previousBudget: 0, budget: 40 }, { memberId, previousBudget: 0, budget: 10 }])).status, 200);
  const espace = {
    invitation: { url: invited.body.invitationUrl, expiresAt: invited.body.expiresAt },
    donnees: { users: (await admin('/api/admin/users')).body, credits: (await admin('/api/admin/credits')).body, journal: (await admin('/api/admin/journal')).body },
  };

  // What the espace answers to the actions the check shows succeeding: an invitation created, budgets saved.
  const created = await admin('/api/admin/invitations', { body: { email: 'nouvelle.personne@example.test', role: 'member', designer: false } });
  const saved = await budgets('allocations', [{ memberId: adminId, previousBudget: 40, budget: 30 }]);
  const planned = (await admin('/api/admin/credits')).body.next.members.find(({ id }) => id === adminId).budget;
  const savedNext = await budgets('next-allocations', [{ memberId: adminId, previousBudget: planned, budget: planned - 1 }]);

  const compare = (name, answer, real) => {
    assert.equal(answer.status, real.status, `${name} : statut`);
    assertShape(bodyOf(answer, espace), real.body, name);
  };
  compare('aucune invitation', administration.noInvitation, withoutInvitation);
  compare('aucun cycle de crédits', administration.noCycle, withoutCycle);
  compare('journal vide', administration.noEvent, await admin('/api/admin/journal'));
  for (const real of refused) compare('accès retiré', administration.forbidden, real);
  for (const real of signedOut) compare('session expirée', administration.sessionExpired, real);
  compare('mot de passe incorrect', connexion.wrongPassword, wrongPassword);
  compare('invitation créée', administration.invitationCreated, created);
  compare('budgets enregistrés', administration.budgetsSaved, saved);
  compare('budgets du prochain cycle enregistrés', administration.budgetsSaved, savedNext);
});

test('month-end renewals catch up to the original calendar anchor after idle cycles', { timeout: 45_000 }, async (t) => {
  const { tenant, cookie, memberId, initial } = await creditTeam(t, 'month-end.test');
  const authorization = `Bearer ${provisionSecret}`;
  const { cycleId } = await (await tenant.request('/api/credits/initialize', { body: initial, authorization })).json();
  assert.equal((await tenant.request('/api/admin/credits/allocations', {
    method: 'PUT', cookie, body: { cycleId, allocations: [{ memberId, previousBudget: 0, budget: 70 }], reason: 'Budget récurrent' },
  })).status, 200);
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const dateOnly = (value) => value.toISOString().slice(0, 10);
  const nextMonthEnd = new Date(Date.UTC(year, month + 1, 0));
  const shift = dateOnly(nextMonthEnd) === initial.startsOn ? 1 : 0;
  const expectedStart = dateOnly(new Date(Date.UTC(year, month + shift, 0)));
  const expectedEnd = dateOnly(new Date(Date.UTC(year, month + shift + 1, 0)));
  // Arrange a long idle interval starting on a January 31, independent of the actual current month.
  await tenant.prepare('UPDATE gaia_credit_cycle SET starts_on = $2::date, ends_on = $3::date WHERE id = $1',
    [cycleId, `${year - 1}-01-01`, `${year - 1}-01-31`]);
  await tenant.prepare('UPDATE gaia_credit_renewal SET renewal_day = 31 WHERE cycle_id = $1', [cycleId]);
  const summaries = await Promise.all([1, 2].map(async () => (await tenant.request('/api/admin/credits', { cookie })).json()));
  const [current, concurrent] = summaries;
  assert.equal(current.cycle.id, concurrent.cycle.id);
  assert.equal(current.cycle.startsOn, expectedStart);
  assert.equal(current.cycle.endsOn, expectedEnd);
  assert.equal(current.members.find(({ id }) => id === memberId).budget, 70);
  assert.equal(current.cycle.envelope, 100);
});

test('private chat history is visible only to its owner, including against a company administrator', { timeout: 45_000 }, async (t) => {
  await syntheticInference(t, async (_input, res, chunk) => {
    chunk([{ index: 0, delta: { role: 'assistant', content: 'Réponse privée.' }, finish_reason: null }]);
    chunk([{ index: 0, delta: {}, finish_reason: 'stop' }]);
    chunk([], { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 });
    res.end('data: [DONE]\n\n');
  });
  const { tenant, cookie, memberCookie, memberId, initial } = await creditTeam(t, 'private-chat.test');
  assert.equal((await tenant.request('/api/chat/threads')).status, 401);
  assert.equal((await tenant.request('/api/chat/threads', { cookie: memberCookie, body: { message: 'Données fictives' } })).status, 409);
  const { cycleId } = await (await tenant.request('/api/credits/initialize', { body: initial, authorization: `Bearer ${provisionSecret}` })).json();
  assert.equal((await tenant.request('/api/admin/credits/allocations', { method: 'PUT', cookie, body: { cycleId, reason: 'Budget fictif', allocations: [{ memberId, previousBudget: 0, budget: 100 }] } })).status, 200);
  const created = await tenant.request('/api/chat/threads', { cookie: memberCookie, body: { message: 'Données fictives' } });
  assert.equal(created.status, 202, await created.clone().text());
  const { id } = await created.json();
  assert.equal((await tenant.request(`/api/chat/threads/${id}`, { cookie })).status, 404);
  const other = await (await tenant.request('/api/chat/threads', { cookie })).json();
  assert.equal(other.some((thread) => thread.id === id), false);
  const own = await readUntil(tenant, `/api/chat/threads/${id}`, memberCookie, result => result.status !== 'running');
  assert.equal(own.status, 'complete');
  assert.ok(own.messages.some((message) => message.role === 'user' && message.text === 'Données fictives'));
});


async function syntheticInference(t, behavior) {
  const inference = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const input = JSON.parse(body);
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const chunk = (choices, usage) => res.write(`data: ${JSON.stringify({ id: 'synthetic', object: 'chat.completion.chunk', created: 1, model: 'deepseek/deepseek-v4.1-flash-20260910', choices, ...(usage ? { usage } : {}) })}\n\n`);
    await behavior(input, res, chunk);
  });
  await new Promise(resolve => inference.listen(0, '127.0.0.1', resolve));
  process.env.GAIA_TEST_INFERENCE_URL = `http://127.0.0.1:${inference.address().port}/v1`;
  t.after(() => { delete process.env.GAIA_TEST_INFERENCE_URL; inference.close(); });
}

async function readUntil(tenant, path, cookie, predicate) {
  for (let i = 0; i < 100; i++) {
    const result = await (await tenant.request(path, { cookie })).json();
    if (predicate(result)) return result;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.fail('Expected chat transition was not observed');
}

test('private chat delivers a persisted result and caps charged inference at the individual limit', { timeout: 60_000 }, async (t) => {
  await syntheticInference(t, async (_input, res, chunk) => {
    chunk([{ index: 0, delta: { role: 'assistant', content: 'Traduction fictive : bonjour.' }, finish_reason: null }]);
    chunk([{ index: 0, delta: {}, finish_reason: 'stop' }]);
    chunk([], { prompt_tokens: 15, completion_tokens: 10, total_tokens: 25 });
    res.end('data: [DONE]\n\n');
  });
  const { tenant, cookie, memberCookie, memberId, initial } = await creditTeam(t, 'chat-usage.test');
  const { cycleId } = await (await tenant.request('/api/credits/initialize', { body: initial, authorization: `Bearer ${provisionSecret}` })).json();
  assert.equal((await tenant.request('/api/admin/credits/allocations', { method: 'PUT', cookie, body: { cycleId, reason: 'Budget fictif', allocations: [{ memberId, previousBudget: 0, budget: 20 }] } })).status, 200);
  const created = await tenant.request('/api/chat/threads', { cookie: memberCookie, body: { message: 'Traduis hello' } });
  assert.equal(created.status, 202, await created.clone().text());
  const { id } = await created.json();
  const path = `/api/chat/threads/${id}`;
  let result;
  for (let i = 0; i < 100; i++) {
    result = await (await tenant.request(path, { cookie: memberCookie })).json();
    if (result.status !== 'running') break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.equal(result.status, 'limited', JSON.stringify(result));
  assert.ok(result.messages.some(message => message.role === 'assistant' && message.text === 'Traduction fictive : bonjour.'));
  assert.equal((await (await tenant.request('/api/credits/me', { cookie: memberCookie })).json()).percentUsed, 100);
  assert.equal((await tenant.request(`/api/agent-controller/gaia-chat/sessions/${id}/messages`, { cookie: memberCookie, body: { message: 'Un autre texte' } })).status, 409);
});


test('recipe: translate synthetic greeting using the approved OpenRouter development route', { timeout: 90_000, skip: process.env.GAIA_REAL_DEV_RECIPE !== 'yes' }, async (t) => {
  const key = process.env.GAIA_DEV_OPENROUTER_KEY;
  assert.ok(key, 'The dedicated development credential is required');
  const headers = { authorization: `Bearer ${key}` };
  const budgetResponse = await fetch('https://openrouter.ai/api/v1/key', { headers, signal: AbortSignal.timeout(10_000) });
  assert.equal(budgetResponse.status, 200);
  const { data: budget } = await budgetResponse.json();
  assert.equal(budget.limit, 20);
  assert.equal(budget.limit_reset, 'daily');
  assert.ok(budget.limit_remaining > 0);
  const routeResponse = await fetch('https://openrouter.ai/api/v1/models/deepseek/deepseek-v4.1-flash-20260910/endpoints', { headers, signal: AbortSignal.timeout(10_000) });
  assert.equal(routeResponse.status, 200);
  const { data: route } = await routeResponse.json();
  const endpoint = route.endpoints.find(item => item.tag === 'deepinfra/fp8');
  assert.ok(endpoint && Number(endpoint.pricing.prompt) <= 0.000001 && Number(endpoint.pricing.completion) <= 0.000002);
  const { tenant, cookie, memberCookie, memberId, initial } = await creditTeam(t, 'chat-real-dev.test', { developmentInference: true });
  const { cycleId } = await (await tenant.request('/api/credits/initialize', { body: initial, authorization: `Bearer ${provisionSecret}` })).json();
  assert.equal((await tenant.request('/api/admin/credits/allocations', { method: 'PUT', cookie, body: { cycleId, reason: 'Budget fictif', allocations: [{ memberId, previousBudget: 0, budget: 100 }] } })).status, 200);
  const created = await tenant.request('/api/chat/threads', { cookie: memberCookie, body: { message: 'Traduis uniquement en français : Hello, fictional team.' } });
  assert.equal(created.status, 202, await created.clone().text());
  const { id } = await created.json();
  const path = `/api/chat/threads/${id}`;
  let result;
  for (let i = 0; i < 300; i++) {
    result = await (await tenant.request(path, { cookie: memberCookie })).json();
    if (result.status !== 'running') break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(['complete', 'limited'].includes(result.status), JSON.stringify(result));
  const answer = result.messages.find(message => message.role === 'assistant');
  assert.match(answer?.text ?? '', /bonjour|salut/i);
  const summary = await (await tenant.request('/api/admin/credits', { cookie })).json();
  assert.ok(summary.cycle.consumed > 0 && summary.cycle.consumed <= 100);
  console.log('Synthetic real route receipt:', JSON.stringify({ answer: answer.text, status: result.status, consumed: summary.cycle.consumed, byModel: summary.byModel }));
});


test('stopping one chat preserves its partial response and charges reported usage without a second inference', { timeout: 45_000 }, async t => {
  let calls = 0;
  await syntheticInference(t, async (_input, res, chunk) => {
    calls++;
    chunk([{ index: 0, delta: { role: 'assistant', content: 'Début de réponse.' }, finish_reason: null }]);
    chunk([], { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 });
    const timer = setTimeout(() => { chunk([{ index: 0, delta: {}, finish_reason: 'stop' }]); res.end('data: [DONE]\n\n'); }, 15_000);
    res.once('close', () => clearTimeout(timer));
  });
  const { tenant, cookie, memberCookie, memberId, initial } = await creditTeam(t, 'chat-stop.test');
  const { cycleId } = await (await tenant.request('/api/credits/initialize', { body: initial, authorization: `Bearer ${provisionSecret}` })).json();
  assert.equal((await tenant.request('/api/admin/credits/allocations', { method: 'PUT', cookie, body: { cycleId, reason: 'Budget fictif', allocations: [{ memberId, previousBudget: 0, budget: 100 }] } })).status, 200);
  const created = await tenant.request('/api/chat/threads', { cookie: memberCookie, body: { message: 'Rédige une phrase fictive' } });
  assert.equal(created.status, 202, await created.clone().text());
  const { id } = await created.json();
  const path = `/api/chat/threads/${id}`;
  const command = `/api/agent-controller/gaia-chat/sessions/${id}`;
  await readUntil(tenant, path, memberCookie, result => result.status === 'running' && result.messages.some(message => message.text === 'Début de réponse.'));
  assert.equal((await tenant.request(`${command}/abort`, { cookie, method: 'POST' })).status, 404);
  assert.equal((await tenant.request(`${command}/abort`, { cookie: memberCookie, method: 'POST' })).status, 204);
  const result = await readUntil(tenant, path, memberCookie, result => result.status !== 'running');
  assert.equal(result.status, 'stopped', JSON.stringify(result));
  assert.ok(result.messages.some(message => message.role === 'assistant' && message.text === 'Début de réponse.'));
  assert.equal((await (await tenant.request('/api/credits/me', { cookie: memberCookie })).json()).percentUsed, 11);
  assert.equal(calls, 1);
});


test('web recipe: a private chat submits free text, streams, stops and copies its result', { timeout: 120_000, skip: process.env.GAIA_CHAT_WEB_RECIPE !== 'yes' }, async t => {
  await syntheticInference(t, async (_input, res, chunk) => {
    chunk([{ index: 0, delta: { role: 'assistant', content: 'Résumé fictif.' }, finish_reason: null }]);
    chunk([], { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 });
    const timer = setTimeout(() => { chunk([{ index: 0, delta: {}, finish_reason: 'stop' }]); res.end('data: [DONE]\n\n'); }, 15_000);
    res.once('close', () => clearTimeout(timer));
  });
  const portProbe = createServer();
  await new Promise(resolve => portProbe.listen(0, '127.0.0.1', resolve));
  const webPort = portProbe.address().port;
  await new Promise(resolve => portProbe.close(resolve));
  const origin = `http://localhost:${webPort}`;
  const { tenant, cookie, memberCookie, memberId, initial } = await creditTeam(t, origin);
  const { cycleId } = await (await tenant.request('/api/credits/initialize', { body: initial, authorization: `Bearer ${provisionSecret}` })).json();
  assert.equal((await tenant.request('/api/admin/credits/allocations', { method: 'PUT', cookie, body: { cycleId, reason: 'Budget fictif', allocations: [{ memberId, previousBudget: 0, budget: 100 }] } })).status, 200);
  const web = spawn('pnpm', ['--filter', '@gaia/web', 'dev', '--port', String(webPort)], { cwd: fileURLToPath(new URL('../../../', import.meta.url)), env: { ...process.env, NODE_ENV: 'development', BACKEND_URL: `http://127.0.0.1:${tenant.port}` }, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let logs = '';
  web.stdout.on('data', chunk => { logs += chunk; }); web.stderr.on('data', chunk => { logs += chunk; });
  t.after(() => { try { process.kill(-web.pid, 'SIGTERM'); } catch {} });
  for (let i = 0; i < 300; i++) {
    if ((await fetch(origin).catch(() => undefined))?.ok) break;
    if (web.exitCode !== null) assert.fail(logs);
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
  await context.addCookies(memberCookie.split('; ').map(pair => ({ name: pair.slice(0, pair.indexOf('=')), value: pair.slice(pair.indexOf('=') + 1), url: origin })));
  const page = await context.newPage();
  page.on('pageerror', error => console.error('browser error:', error.message));
  page.on('requestfailed', request => console.error('browser request failed:', request.url(), request.failure()));
  await page.goto(origin);
  page.setDefaultTimeout(12_000);
  await page.getByRole('textbox', { name: 'Votre message' }).fill('Résume une transcription fictive');
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await page.getByText('Résumé fictif.', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Arrêter' }).click();
  await page.getByText('Génération arrêtée.').waitFor();
  await page.getByRole('button', { name: 'Copier' }).click();
  await page.getByText('Copié', { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'Résumé fictif.');
  await page.reload();
  await page.getByRole('navigation', { name: 'Historique privé' }).getByRole('button').first().click();
  await page.getByText('Résumé fictif.', { exact: true }).waitFor();
});

test('simultaneous private chats cannot exceed their budget and the first settlement stops the other call', { timeout: 45_000 }, async t => {
  let calls = 0;
  await syntheticInference(t, async (input, res, chunk) => {
    calls++;
    const slow = JSON.stringify(input.messages).includes('lente');
    chunk([{ index: 0, delta: { role: 'assistant', content: slow ? 'Réponse partielle.' : 'Réponse rapide.' }, finish_reason: null }]);
    chunk([], { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18 });
    const finish = () => { chunk([{ index: 0, delta: {}, finish_reason: 'stop' }]); res.end('data: [DONE]\n\n'); };
    if (!slow) return finish();
    const timer = setTimeout(finish, 15_000);
    res.once('close', () => clearTimeout(timer));
  });
  const { tenant, cookie, memberCookie, memberId, initial } = await creditTeam(t, 'chat-concurrent.test');
  const { cycleId } = await (await tenant.request('/api/credits/initialize', { body: initial, authorization: `Bearer ${provisionSecret}` })).json();
  assert.equal((await tenant.request('/api/admin/credits/allocations', { method: 'PUT', cookie, body: { cycleId, reason: 'Budget fictif', allocations: [{ memberId, previousBudget: 0, budget: 20 }] } })).status, 200);
  const createAndSend = async (message) => {
    const res = await tenant.request('/api/chat/threads', { cookie: memberCookie, body: { message } });
    assert.equal(res.status, 202, await res.clone().text());
    return (await res.json()).id;
  };
  const send = (id, message) => tenant.request(`/api/agent-controller/gaia-chat/sessions/${id}/messages`, { cookie: memberCookie, body: { message } });
  const slow = await createAndSend('Une réponse lente');
  await readUntil(tenant, `/api/chat/threads/${slow}`, memberCookie, result => result.status === 'running' && result.messages.some(message => message.text === 'Réponse partielle.'));
  const fast = await createAndSend('Une réponse rapide');
  const first = await readUntil(tenant, `/api/chat/threads/${fast}`, memberCookie, result => result.status !== 'running');
  const other = await readUntil(tenant, `/api/chat/threads/${slow}`, memberCookie, result => result.status !== 'running');
  assert.equal(first.status, 'limited');
  assert.equal(other.status, 'limited');
  assert.ok(other.messages.some(message => message.text === 'Réponse partielle.'));
  const summary = await (await tenant.request('/api/admin/credits', { cookie })).json();
  assert.equal(summary.cycle.consumed, 20);
  assert.equal((await send(slow, 'Nouvelle demande')).status, 409);
  assert.equal(calls, 2);
});

test('an incomplete technical failure does not debit the member', { timeout: 45_000 }, async t => {
  let calls = 0;
  await syntheticInference(t, async (_input, res, chunk) => {
    calls++;
    chunk([{ index: 0, delta: { role: 'assistant', content: 'Fragment fictif.' }, finish_reason: null }]);
    chunk([], { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 });
    setTimeout(() => res.destroy(), 100);
  });
  const { tenant, cookie, memberCookie, memberId, initial } = await creditTeam(t, 'chat-failure.test');
  const { cycleId } = await (await tenant.request('/api/credits/initialize', { body: initial, authorization: `Bearer ${provisionSecret}` })).json();
  assert.equal((await tenant.request('/api/admin/credits/allocations', { method: 'PUT', cookie, body: { cycleId, reason: 'Budget fictif', allocations: [{ memberId, previousBudget: 0, budget: 100 }] } })).status, 200);
  const created = await tenant.request('/api/chat/threads', { cookie: memberCookie, body: { message: 'Une demande fictive' } });
  assert.equal(created.status, 202, await created.clone().text());
  const { id } = await created.json();
  const result = await readUntil(tenant, `/api/chat/threads/${id}`, memberCookie, result => result.status !== 'running');
  assert.equal(result.status, 'error', JSON.stringify(result));
  assert.equal((await (await tenant.request('/api/credits/me', { cookie: memberCookie })).json()).percentUsed, 0);
  assert.equal(calls, 1);
});

test('POST /api/chat/threads validates input, enforces pre-admission without creating empty threads, and creates atomically on 202', { timeout: 60_000 }, async (t) => {
  await syntheticInference(t, async (_input, res, chunk) => {
    chunk([{ index: 0, delta: { role: 'assistant', content: 'Réponse atomique.' }, finish_reason: null }]);
    chunk([{ index: 0, delta: {}, finish_reason: 'stop' }]);
    chunk([], { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 });
    res.end('data: [DONE]\n\n');
  });
  const { tenant, cookie, memberCookie, memberId, initial } = await creditTeam(t, 'chat-atomic-create.test');
  const { cycleId } = await (await tenant.request('/api/credits/initialize', { body: initial, authorization: `Bearer ${provisionSecret}` })).json();
  const validId = '11111111-1111-4111-8111-111111111111';
  for (const body of [
    {},
    { message: '   \n\t  ' },
    { message: 'Bonjour', editId: validId },
    { message: 'Bonjour', regenerateId: validId },
    { message: 'Bonjour', variantId: validId },
    { editId: validId },
  ]) {
    const res = await tenant.request('/api/chat/threads', { cookie: memberCookie, body });
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.deepEqual(await res.json(), { error: 'invalid_request' });
  }
  const missingBody = await tenant.request('/api/chat/threads', { method: 'POST', cookie: memberCookie });
  assert.equal(missingBody.status, 400);
  assert.deepEqual(await missingBody.json(), { error: 'invalid_request' });
  assert.deepEqual(await (await tenant.request('/api/chat/threads', { cookie: memberCookie })).json(), []);
  const limited = await tenant.request('/api/chat/threads', { cookie: memberCookie, body: { message: 'Sans budget' } });
  assert.equal(limited.status, 409);
  assert.deepEqual(await limited.json(), { error: 'limited' });
  assert.deepEqual(await (await tenant.request('/api/chat/threads', { cookie: memberCookie })).json(), []);

  assert.equal((await tenant.request('/api/admin/credits/allocations', { method: 'PUT', cookie, body: { cycleId, reason: 'Budget fictif', allocations: [{ memberId, previousBudget: 0, budget: 100 }] } })).status, 200);
  const created = await tenant.request('/api/chat/threads', { cookie: memberCookie, body: { message: '  Bonjour   Gaia  ', requestId: validId } });
  assert.equal(created.status, 202, await created.clone().text());
  const payload = await created.json();
  assert.equal(payload.status, 'running');
  assert.match(payload.id, /^[0-9a-f-]{36}$/i);

  const settled = await readUntil(tenant, `/api/chat/threads/${payload.id}`, memberCookie, result => result.status !== 'running');
  assert.equal(settled.status, 'complete');
  assert.equal(settled.title, 'Bonjour Gaia');
  assert.ok(settled.messages.some(m => m.text === 'Réponse atomique.'));

  const list = await (await tenant.request('/api/chat/threads', { cookie: memberCookie })).json();
  assert.deepEqual(list.map(item => ({ id: item.id, title: item.title })), [{ id: payload.id, title: 'Bonjour Gaia' }]);
  assert.equal((await tenant.request(`/api/chat/threads/${payload.id}`, { cookie })).status, 404);
  assert.deepEqual(await (await tenant.request('/api/chat/threads', { cookie })).json(), []);
});

test('POST /api/chat/threads deduplicates concurrent and replayed requestId per user, isolates across users, and releases on deletion', { timeout: 60_000 }, async (t) => {
  let inferenceCalls = 0;
  await syntheticInference(t, async (_input, res, chunk) => {
    inferenceCalls++;
    chunk([{ index: 0, delta: { role: 'assistant', content: `Réponse ${inferenceCalls}.` }, finish_reason: null }]);
    chunk([{ index: 0, delta: {}, finish_reason: 'stop' }]);
    chunk([], { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 });
    res.end('data: [DONE]\n\n');
  });
  const { tenant, cookie, memberCookie, memberId, initial } = await creditTeam(t, 'chat-idempotence.test');
  const { cycleId } = await (await tenant.request('/api/credits/initialize', { body: initial, authorization: `Bearer ${provisionSecret}` })).json();
  const adminId = (await (await tenant.request('/api/admin/users', { cookie })).json()).members.find(m => m.role === 'admin').id;
  assert.equal((await tenant.request('/api/admin/credits/allocations', {
    method: 'PUT', cookie,
    body: { cycleId, reason: 'Budgets fictifs', allocations: [{ memberId, previousBudget: 0, budget: 50 }, { memberId: adminId, previousBudget: 0, budget: 50 }] },
  })).status, 200);

  const sharedRequestId = randomUUID();
  const [first, second] = await Promise.all([
    tenant.request('/api/chat/threads', { cookie: memberCookie, body: { message: 'Bonjour concurrent', requestId: sharedRequestId } }),
    tenant.request('/api/chat/threads', { cookie: memberCookie, body: { message: 'Bonjour concurrent', requestId: sharedRequestId } }),
  ]);
  assert.equal(first.status, 202, await first.clone().text());
  assert.equal(second.status, 202, await second.clone().text());
  const firstBody = await first.json();
  const secondBody = await second.json();
  assert.equal(firstBody.status, 'running');
  assert.equal(secondBody.status, 'running');
  assert.equal(firstBody.id, secondBody.id);

  await readUntil(tenant, `/api/chat/threads/${firstBody.id}`, memberCookie, result => result.status !== 'running');
  assert.equal(inferenceCalls, 1);

  const replayed = await tenant.request('/api/chat/threads', { cookie: memberCookie, body: { message: 'Bonjour concurrent', requestId: sharedRequestId } });
  assert.equal(replayed.status, 202);
  assert.deepEqual(await replayed.json(), { id: firstBody.id, status: 'running' });
  assert.equal(inferenceCalls, 1);
  assert.equal((await (await tenant.request('/api/chat/threads', { cookie: memberCookie })).json()).length, 1);

  const otherUser = await tenant.request('/api/chat/threads', { cookie, body: { message: 'Autre utilisateur', requestId: sharedRequestId } });
  assert.equal(otherUser.status, 202, await otherUser.clone().text());
  const otherBody = await otherUser.json();
  assert.notEqual(otherBody.id, firstBody.id);
  await readUntil(tenant, `/api/chat/threads/${otherBody.id}`, cookie, result => result.status !== 'running');
  assert.equal(inferenceCalls, 2);
  assert.equal((await tenant.request(`/api/chat/threads/${otherBody.id}`, { cookie: memberCookie })).status, 404);
  assert.equal((await tenant.request(`/api/chat/threads/${firstBody.id}`, { cookie })).status, 404);

  assert.equal((await tenant.request(`/api/chat/threads/${firstBody.id}`, { method: 'DELETE', cookie: memberCookie })).status, 204);
  const retried = await tenant.request('/api/chat/threads', { cookie: memberCookie, body: { message: 'Après suppression', requestId: sharedRequestId } });
  assert.equal(retried.status, 202);
  const retriedBody = await retried.json();
  assert.notEqual(retriedBody.id, firstBody.id);
  await readUntil(tenant, `/api/chat/threads/${retriedBody.id}`, memberCookie, result => result.status !== 'running');
  assert.equal(inferenceCalls, 3);
});

test('web recipe: Nouvelle conversation opens /?new=1 lazily and first send is atomic across refusals and success', { timeout: 120_000, skip: process.env.GAIA_CHAT_WEB_RECIPE !== 'yes' }, async t => {
  await syntheticInference(t, async (_input, res, chunk) => {
    chunk([{ index: 0, delta: { role: 'assistant', content: 'Réponse atomique web.' }, finish_reason: null }]);
    chunk([{ index: 0, delta: {}, finish_reason: 'stop' }]);
    chunk([], { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 });
    res.end('data: [DONE]\n\n');
  });
  const portProbe = createServer();
  await new Promise(resolve => portProbe.listen(0, '127.0.0.1', resolve));
  const webPort = portProbe.address().port;
  await new Promise(resolve => portProbe.close(resolve));
  const origin = `http://localhost:${webPort}`;
  const { tenant, cookie, memberCookie, memberId, initial } = await creditTeam(t, origin);
  const { cycleId } = await (await tenant.request('/api/credits/initialize', { body: initial, authorization: `Bearer ${provisionSecret}` })).json();
  const web = spawn('pnpm', ['--filter', '@gaia/web', 'dev', '--port', String(webPort)], { cwd: fileURLToPath(new URL('../../../', import.meta.url)), env: { ...process.env, NODE_ENV: 'development', BACKEND_URL: `http://127.0.0.1:${tenant.port}` }, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let logs = '';
  web.stdout.on('data', chunk => { logs += chunk; }); web.stderr.on('data', chunk => { logs += chunk; });
  t.after(() => { try { process.kill(-web.pid, 'SIGTERM'); } catch {} });
  for (let i = 0; i < 300; i++) {
    if ((await fetch(origin).catch(() => undefined))?.ok) break;
    if (web.exitCode !== null) assert.fail(logs);
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const context = await browser.newContext();
  await context.addCookies(cookie.split('; ').map(pair => ({ name: pair.slice(0, pair.indexOf('=')), value: pair.slice(pair.indexOf('=') + 1), url: origin })));
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  let threadCreates = 0;
  let sessionMessages = 0;
  const createRequestIds = [];
  page.on('request', req => {
    if (req.method() === 'POST' && new URL(req.url()).pathname === '/api/chat/threads') {
      threadCreates++;
      const payload = req.postDataJSON();
      if (payload?.requestId) createRequestIds.push(payload.requestId);
    }
    if (req.method() === 'POST' && /^\/api\/agent-controller\/gaia-chat\/sessions\/.+\/messages$/.test(new URL(req.url()).pathname)) sessionMessages++;
  });

  // 1. Clicking « Nouvelle conversation » repeatedly and from administration opens /?new=1 without POST /api/chat/threads.
  await page.goto(origin);
  await page.getByRole('heading', { name: 'Que voulez-vous faire ?' }).waitFor();
  const textbox = page.getByRole('textbox', { name: 'Votre message' });
  await textbox.fill('Brouillon à effacer');
  await page.getByRole('searchbox', { name: 'Rechercher une conversation' }).click();
  await page.getByRole('heading', { name: 'Recherche', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Nouvelle conversation' }).click();
  await page.getByRole('heading', { name: 'Que voulez-vous faire ?' }).waitFor();
  assert.equal(new URL(page.url()).search, '?new=1');
  assert.equal(await textbox.inputValue(), '');
  await page.getByRole('button', { name: 'Nouvelle conversation' }).click();
  assert.equal(threadCreates, 0);
  await page.reload();
  await page.getByRole('heading', { name: 'Que voulez-vous faire ?' }).waitFor();
  assert.deepEqual(await (await tenant.request('/api/chat/threads', { cookie })).json(), []);

  await page.getByRole('link', { name: 'Administration' }).click();
  await page.getByRole('heading', { name: 'Administration', exact: true }).waitFor();
  await page.getByRole('link', { name: 'Nouvelle conversation' }).click();
  await page.getByRole('heading', { name: 'Que voulez-vous faire ?' }).waitFor();
  assert.equal(new URL(page.url()).search, '?new=1');
  assert.equal(threadCreates, 0);

  // 2. Network error on first send keeps user on /?new=1 with draft intact and zero threads created.
  await textbox.fill('Premier message résilient');
  await page.route('**/api/chat/threads', route => route.abort(), { times: 1 });
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await page.getByText('Génération indisponible. Votre brouillon est conservé.').waitFor();
  assert.equal(new URL(page.url()).search, '?new=1');
  assert.equal(await textbox.inputValue(), 'Premier message résilient');
  assert.deepEqual(await (await tenant.request('/api/chat/threads', { cookie })).json(), []);
  await page.unroute('**/api/chat/threads');

  // 3. Pre-admission 409 limited on first send keeps user on /?new=1 with draft intact and zero threads created.
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await page.getByText('Limites atteintes', { exact: true }).waitFor();
  assert.equal(new URL(page.url()).search, '?new=1');
  assert.equal(await textbox.inputValue(), 'Premier message résilient');
  assert.deepEqual(await (await tenant.request('/api/chat/threads', { cookie })).json(), []);

  // 4. Valid first send creates thread atomically in a single POST /api/chat/threads round-trip.
  const adminMemberId = (await (await tenant.request('/api/admin/users', { cookie })).json()).members.find(m => m.role === 'admin').id;
  assert.equal((await tenant.request('/api/admin/credits/allocations', { method: 'PUT', cookie, body: { cycleId, reason: 'Budget fictif', allocations: [{ memberId: adminMemberId, previousBudget: 0, budget: 100 }] } })).status, 200);
  const beforeCreates = threadCreates;
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await page.getByText('Réponse atomique web.', { exact: true }).waitFor();
  assert.equal(threadCreates - beforeCreates, 1);
  assert.equal(sessionMessages, 0);
  assert.match(new URL(page.url()).search, /^\?thread=/);
  await page.getByRole('navigation', { name: 'Historique privé' }).getByRole('button', { name: 'Premier message résilient', exact: true }).waitFor();

  // 5. Clicking « Nouvelle conversation » from the active thread resets to /?new=1 without POST /api/chat/threads,
  // and renews requestId on the next new conversation send (while retries 2-4 reused the same requestId).
  assert.equal(createRequestIds.length, 3);
  assert.equal(createRequestIds[1], createRequestIds[0]);
  assert.equal(createRequestIds[2], createRequestIds[0]);
  const afterCreate = threadCreates;
  await page.getByRole('button', { name: 'Nouvelle conversation' }).click();
  await page.getByRole('heading', { name: 'Que voulez-vous faire ?' }).waitFor();
  assert.equal(new URL(page.url()).search, '?new=1');
  assert.equal(threadCreates, afterCreate);
  await textbox.fill('Deuxième conversation');
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await page.getByRole('navigation', { name: 'Historique privé' }).getByRole('button', { name: 'Deuxième conversation', exact: true }).waitFor();
  assert.equal(createRequestIds.length, 4);
  assert.notEqual(createRequestIds[3], createRequestIds[0]);
});

test('web recipe: async refusal on first message returns to /?new=1 with draft, error, default model and empty history', { timeout: 120_000, skip: process.env.GAIA_CHAT_WEB_RECIPE !== 'yes' }, async t => {
  let calls = 0;
  const inference = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const input = JSON.parse(body);
    calls++;
    if (calls === 1) {
      res.writeHead(404, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ error: { code: 404, message: `No endpoints found for ${input.model}.` } }));
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const chunk = (choices, usage) => res.write(`data: ${JSON.stringify({ id: 'synthetic-retry', object: 'chat.completion.chunk', created: 1, model: input.model, choices, ...(usage ? { usage } : {}) })}\n\n`);
    chunk([{ index: 0, delta: { role: 'assistant', content: 'Réponse après refus.' }, finish_reason: null }]);
    chunk([{ index: 0, delta: {}, finish_reason: 'stop' }]);
    chunk([], { prompt_tokens: 4, completion_tokens: 2, total_tokens: 6 });
    res.end('data: [DONE]\n\n');
  });
  await new Promise(resolve => inference.listen(0, '127.0.0.1', resolve));
  process.env.GAIA_TEST_INFERENCE_URL = `http://127.0.0.1:${inference.address().port}/v1`;
  t.after(() => { delete process.env.GAIA_TEST_INFERENCE_URL; inference.close(); });

  const portProbe = createServer();
  await new Promise(resolve => portProbe.listen(0, '127.0.0.1', resolve));
  const webPort = portProbe.address().port;
  await new Promise(resolve => portProbe.close(resolve));
  const origin = `http://localhost:${webPort}`;
  const { tenant, cookie, initial } = await creditTeam(t, origin);
  const { cycleId } = await (await tenant.request('/api/credits/initialize', { body: initial, authorization: `Bearer ${provisionSecret}` })).json();
  const adminMemberId = (await (await tenant.request('/api/admin/users', { cookie })).json()).members.find(m => m.role === 'admin').id;
  assert.equal((await tenant.request('/api/admin/credits/allocations', { method: 'PUT', cookie, body: { cycleId, reason: 'Budget fictif', allocations: [{ memberId: adminMemberId, previousBudget: 0, budget: 100 }] } })).status, 200);

  const web = spawn('pnpm', ['--filter', '@gaia/web', 'dev', '--port', String(webPort)], { cwd: fileURLToPath(new URL('../../../', import.meta.url)), env: { ...process.env, NODE_ENV: 'development', BACKEND_URL: `http://127.0.0.1:${tenant.port}` }, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let logs = '';
  web.stdout.on('data', chunk => { logs += chunk; }); web.stderr.on('data', chunk => { logs += chunk; });
  t.after(() => { try { process.kill(-web.pid, 'SIGTERM'); } catch {} });
  for (let i = 0; i < 300; i++) {
    if ((await fetch(origin).catch(() => undefined))?.ok) break;
    if (web.exitCode !== null) assert.fail(logs);
    await new Promise(resolve => setTimeout(resolve, 100));
  }

  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const context = await browser.newContext();
  await context.addCookies(cookie.split('; ').map(pair => ({ name: pair.slice(0, pair.indexOf('=')), value: pair.slice(pair.indexOf('=') + 1), url: origin })));
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  await page.goto(origin);
  await page.getByRole('heading', { name: 'Que voulez-vous faire ?' }).waitFor();

  const picker = page.getByRole('button', { name: /Modèle/ });
  await page.getByRole('button', { name: /Gaia Flash/ }).waitFor();
  const defaultLabel = await picker.textContent();
  await picker.click();
  const options = page.getByRole('option');
  const count = await options.count();
  if (count > 1) {
    await options.nth(1).click();
    assert.notEqual(await picker.textContent(), defaultLabel);
  } else {
    await page.keyboard.press('Escape');
  }

  const textbox = page.getByRole('textbox', { name: 'Votre message' });
  await textbox.fill('Brouillon refusé asynchrone');
  await page.getByRole('button', { name: 'Envoyer' }).click();

  await page.getByText('Aucune route compatible disponible. Votre brouillon est conservé ; le modèle par défaut est sélectionné.', { exact: true }).waitFor();
  await page.getByRole('heading', { name: 'Que voulez-vous faire ?' }).waitFor();
  assert.equal(new URL(page.url()).search, '?new=1');
  assert.equal(await textbox.inputValue(), 'Brouillon refusé asynchrone');
  assert.equal(await picker.textContent(), defaultLabel);
  assert.equal(await page.evaluate(() => Object.keys(localStorage).some(k => k.startsWith('gaia-chat-selection:'))), false);
  const privateHistory = page.getByRole('navigation', { name: 'Historique privé' });
  assert.equal(await privateHistory.getByRole('button', { name: 'Brouillon refusé asynchrone', exact: true }).count(), 0);
  assert.deepEqual(await (await tenant.request('/api/chat/threads', { cookie })).json(), []);

  await page.getByRole('button', { name: 'Envoyer' }).click();
  await page.getByText('Réponse après refus.', { exact: true }).waitFor();
  assert.match(new URL(page.url()).search, /^\?thread=/);
  await privateHistory.getByRole('button', { name: 'Brouillon refusé asynchrone', exact: true }).waitFor();
});
