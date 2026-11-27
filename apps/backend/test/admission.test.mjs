import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const { Pool } = pg;
const databaseUrl = process.env.TEST_DATABASE_URL;
const provisionSecret = 'regression-only-provisioning-secret';
const authSecret = 'regression-only-auth-secret-shared-deliberately';
const email = 'ada@example.test';
const alpinePassword = 'Alpine-passphrase-one';
const racingPassword = 'Racing-passphrase-two';
const lemanPassword = 'Le7!mQ2z';

async function launchTenant(cleanup, admin, host) {
  const databaseName = `gaia_test_${randomUUID().replaceAll('-', '')}`;
  await admin.query(`CREATE DATABASE ${databaseName}`);
  const connection = new URL(databaseUrl);
  connection.pathname = `/${databaseName}`;
  const origin = `https://${host}`;
  const child = spawn(process.execPath, [fileURLToPath(new URL('../dist/server.js', import.meta.url))], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      PORT: '0',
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
    request(path, { body, cookie, authorization, method = body === undefined ? 'GET' : 'POST' } = {}) {
      return fetch(`http://127.0.0.1:${port}${path}`, {
        method,
        signal: AbortSignal.timeout(10_000),
        headers: {
          origin,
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
  assert.deepEqual(await response.json(), { email, role: 'admin' });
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
  return (host) => launchTenant(tenantCleanup, admin, host);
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
  const stalePreview = await preview(alpine, alpineToken);
  assert.equal(stalePreview.status, 404);
  assert.deepEqual(await stalePreview.json(), { error: 'invalid_invitation' });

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
  const consumedPreview = await preview(alpine, activeAlpineToken);
  assert.equal(consumedPreview.status, 404);
  assert.deepEqual(await consumedPreview.json(), { error: 'invalid_invitation' });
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
