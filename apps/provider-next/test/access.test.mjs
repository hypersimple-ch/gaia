import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const credentials = { email: 'provider@example.test', password: 'provider-regression-synthetic-password' };
const workspace = { slug: 'espace-essai', name: 'Espace essai', logoUrl: '/gaia.svg', color: '#24624d', email: 'admin@example.test' };
const createPath = '/api/workspaces';
const correctEmailPath = `${createPath}/${workspace.slug}/invitation/correct-email`;
const foreignOrigin = 'https://foreign.example.test';

async function expectStatus(response, status, message) {
  await response.body?.cancel();
  assert.equal(response.status, status, message);
}

// Run after the provider production build; this exercises the real launcher and Next route boundaries.
test('the provider console guards workspace operations and limits encoded forms per route', { timeout: 30_000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'gaia-provider-http-'));
  let server;
  let exited;
  t.after(async () => {
    try {
      server?.kill();
      await exited;
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
  const marker = join(directory, 'provisioned');
  const command = join(directory, 'provision.mjs');
  await writeFile(command, `#!/usr/bin/env node
import { writeFileSync } from 'node:fs';
writeFileSync(${JSON.stringify(marker)}, 'invoked');
process.exitCode = 1;
`, { mode: 0o700 });

  const probe = createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  const closed = once(probe, 'close');
  probe.close();
  await closed;

  const origin = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, [fileURLToPath(new URL('../server.mjs', import.meta.url))], {
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(port),
      GAIA_PROVIDER_HOST: '127.0.0.1',
      GAIA_PROVIDER_ORIGIN: origin,
      GAIA_PROVIDER_EMAIL: credentials.email,
      GAIA_PROVIDER_PASSWORD: credentials.password,
      GAIA_PROVIDER_STATE_DIR: join(directory, 'state'),
      GAIA_PROVIDER_STATE_KEY: 'a4'.repeat(32),
      GAIA_PROVISION_COMMAND: command,
      GAIA_TENANT_ORIGIN_SUFFIX: 'localhost',
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  exited = once(server, 'close');
  let stderr = '';
  server.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });

  const request = (path, options) => fetch(`${origin}${path}`, { redirect: 'manual', signal: t.signal, ...options });
  const post = (path, fields, headers) => request(path, {
    method: 'POST', body: new URLSearchParams(fields), headers: { Origin: origin, ...headers },
  });
  const deadline = Date.now() + 15_000;
  while (true) {
    if (server.exitCode !== null || server.signalCode !== null) {
      await exited;
      assert.fail(`Provider exited before serving requests:\n${stderr}`);
    }
    const ready = await request('/connexion').catch((error) => {
      if (error.cause?.code !== 'ECONNREFUSED') throw error;
    });
    if (ready) {
      await expectStatus(ready, 200, 'The production sign-in page should be reachable');
      break;
    }
    assert.ok(Date.now() < deadline, `Provider did not start in time:\n${stderr}`);
    await delay(50, undefined, { signal: t.signal });
  }

  async function signIn() {
    const login = await post('/api/login', credentials);
    assert.equal(login.status, 204);
    const setCookie = login.headers.get('set-cookie');
    assert.match(setCookie, /(?:^|;\s*)HttpOnly(?:;|$)/i);
    assert.match(setCookie, /(?:^|;\s*)SameSite=Strict(?:;|$)/i);
    const cookie = setCookie.split(';')[0];
    const dashboard = await request('/', { headers: { Cookie: cookie } });
    assert.equal(dashboard.status, 200);
    // Take the session token from the actual form without depending on input attribute order.
    const csrf = (await dashboard.text()).match(/<input\b(?=[^>]*\bname="csrf")[^>]*\bvalue="([^"]+)"/)?.[1];
    assert.ok(csrf, 'The signed-in console should provide a CSRF token');
    return { cookie, csrf };
  }

  async function expectSignInRedirect(path, headers) {
    const response = await request(path, { headers });
    await expectStatus(response, 307);
    assert.equal(response.headers.get('location'), '/connexion');
  }

  await expectSignInRedirect(`/workspaces/${workspace.slug}/branding`);
  await expectStatus(await post('/api/login', credentials, { Origin: foreignOrigin }), 403);
  await expectStatus(await post('/api/login', { ...credentials, password: 'incorrect' }), 401);
  const { cookie, csrf } = await signIn();
  const headers = { Cookie: cookie, Accept: 'application/json' };

  for (const [path, fields] of [
    [createPath, workspace],
    [correctEmailPath, { email: 'corrige@example.test' }],
    [`${createPath}/${workspace.slug}/branding`, { name: 'Nouvelle marque', logoUrl: '', color: '#24624d' }],
    ['/api/logout', {}],
  ]) {
    await expectStatus(await post(path, { ...fields, csrf }), 401, `${path}: signed out`);
    await expectStatus(await post(path, fields, headers), 403, `${path}: missing CSRF token`);
    await expectStatus(await post(path, { ...fields, csrf }, { ...headers, Origin: foreignOrigin }), 403, `${path}: foreign origin`);
  }
  const otherSession = await signIn();
  await expectStatus(await post(createPath, { ...workspace, csrf: otherSession.csrf }, headers), 403, 'A token belongs to its own session');
  await expectStatus(await post(createPath, { ...workspace, csrf, logoUrl: '/team logo.svg' }, headers), 422, 'Invalid branding is refused');
  await assert.rejects(stat(marker), { code: 'ENOENT' });

  const logoUrl = `/${'界'.repeat(1900)}`;
  const longForm = { ...workspace, csrf, logoUrl };
  const bytes = Buffer.byteLength(new URLSearchParams(longForm).toString());
  assert.ok(bytes > 16_384 && bytes <= 32_768, `Long fixture encodes to ${bytes} bytes`);
  // Success for the same slug also proves earlier refusals did not claim it.
  await expectStatus(await post(createPath, longForm, headers), 201);
  const duplicate = { ...longForm, name: 'Nom confidentiel de nouvel essai', email: 'second@example.test' };
  const refused = await post(createPath, duplicate, headers);
  assert.equal(refused.status, 422, 'A long but valid body reaches duplicate-slug validation');
  assert.equal(refused.headers.get('location'), null);
  assert.equal(refused.headers.get('set-cookie'), null);
  const refusal = await refused.text();
  for (const value of [duplicate.name, duplicate.email, duplicate.logoUrl, csrf]) {
    assert.ok(!refusal.includes(value), 'A validation error should not reflect submitted fields');
  }
  const overLimit = await post(createPath, { ...longForm, logoUrl: logoUrl.repeat(2) }, headers);
  assert.equal(overLimit.status, 400);
  assert.equal(await overLimit.text(), '');
  const correction = await post(correctEmailPath, { csrf, email: duplicate.email, padding: logoUrl }, headers);
  assert.equal(correction.status, 400);
  assert.equal(await correction.text(), '', 'The smaller correction limit rejects the body before domain validation');

  const signedOut = await post('/api/logout', { csrf }, headers);
  assert.equal(signedOut.status, 303);
  assert.equal(signedOut.headers.get('location'), '/connexion');
  const expiredCookie = signedOut.headers.get('set-cookie');
  assert.equal(expiredCookie?.split(';')[0], `${cookie.split('=')[0]}=`);
  assert.match(expiredCookie, /(?:^|;\s*)Max-Age=0(?:;|$)/i);
  await expectSignInRedirect('/', headers);
  await expectStatus(await post(createPath, { ...workspace, csrf }, headers), 401, 'The old session is revoked');
});
