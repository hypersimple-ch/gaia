import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const email = 'provider@example.test';
const password = 'provider-regression-synthetic-password';

test('provider mutations require an authenticated, same-origin request with a session CSRF token', { timeout: 15_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'gaia-provider-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const marker = join(dir, 'invoked');
  const command = join(dir, 'provision.mjs');
  await writeFile(command, `#!/usr/bin/env node\nimport { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(marker)}, 'invoked');\n`, { mode: 0o700 });

  const probe = createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  const closed = once(probe, 'close');
  probe.close();
  await closed;
  const origin = `http://127.0.0.1:${port}`;
  const serverPath = fileURLToPath(new URL('../src/server.ts', import.meta.url));
  const server = spawn(process.execPath, ['--experimental-strip-types', serverPath], {
    env: {
      ...process.env,
      PORT: String(port),
      GAIA_PROVIDER_HOST: '127.0.0.1',
      GAIA_PROVIDER_ORIGIN: origin,
      GAIA_PROVIDER_EMAIL: email,
      GAIA_PROVIDER_PASSWORD: password,
      GAIA_PROVIDER_STATE_DIR: join(dir, 'state'),
      GAIA_PROVIDER_STATE_KEY: 'a4'.repeat(32),
      GAIA_PROVISION_COMMAND: command,
      GAIA_TENANT_ORIGIN_SUFFIX: 'localhost',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const exit = once(server, 'close');
  t.after(async () => {
    server.kill();
    await exit;
  });
  let stderr = '';
  server.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
  await Promise.race([
    once(server.stdout, 'data', { signal: AbortSignal.timeout(5_000) }),
    exit.then(() => assert.fail(`Provider exited before listening: ${stderr}`)),
  ]);

  const form = { slug: 'espace-refuse', name: 'Espace refusé', logoUrl: '/gaia.svg', color: '#24624d', email: 'admin@example.test' };
  const post = (path, fields, headers) => fetch(`${origin}${path}`, {
    method: 'POST', redirect: 'manual', headers, body: new URLSearchParams(fields),
  });
  const anonymous = await post('/workspaces', form, { Origin: origin });
  assert.equal(anonymous.status, 401);
  await anonymous.body.cancel();

  const loggedIn = await post('/login', { email, password }, { Origin: origin });
  assert.equal(loggedIn.status, 303);
  const cookie = loggedIn.headers.get('set-cookie')?.split(';')[0];
  assert.ok(cookie);
  const dashboard = await fetch(origin, { headers: { Cookie: cookie } });
  const initial = await dashboard.text();
  const csrf = initial.match(/name="csrf" value="([a-f0-9]+)"/)?.[1];
  assert.ok(csrf);

  const missingCsrf = await post('/workspaces', form, { Origin: origin, Cookie: cookie });
  assert.equal(missingCsrf.status, 403);
  await missingCsrf.body.cancel();
  const crossOrigin = await post('/workspaces', { ...form, csrf }, { Origin: 'https://foreign.example.test', Cookie: cookie });
  assert.equal(crossOrigin.status, 403);
  await crossOrigin.body.cancel();
  for (const [action, fields] of [
    ['correct-email', { email: 'corrige@example.test' }],
    ['branding', { name: 'Nouvelle marque', logoUrl: '', color: '#24624d' }],
  ]) {
    const path = `/workspaces/${form.slug}/${action}`;
    const unsigned = await post(path, { ...fields, csrf }, { Origin: origin });
    assert.equal(unsigned.status, 401);
    await unsigned.body.cancel();
    const missing = await post(path, fields, { Origin: origin, Cookie: cookie });
    assert.equal(missing.status, 403);
    await missing.body.cancel();
    const foreign = await post(path, { ...fields, csrf }, { Origin: 'https://foreign.example.test', Cookie: cookie });
    assert.equal(foreign.status, 403);
    await foreign.body.cancel();
  }
  const unsignedBranding = await fetch(`${origin}/workspaces/${form.slug}/branding`);
  assert.equal(unsignedBranding.status, 401);
  await unsignedBranding.body.cancel();
  const invalidBrand = await post('/workspaces', { ...form, csrf, logoUrl: '/team logo.svg' }, { Origin: origin, Cookie: cookie });
  assert.equal(invalidBrand.status, 400);
  await invalidBrand.body.cancel();

  const after = await fetch(origin, { headers: { Cookie: cookie } });
  assert.doesNotMatch(await after.text(), /espace-refuse/);
  await assert.rejects(stat(marker), { code: 'ENOENT' });

  await t.test('creation preserves a long encoded form on domain errors without raising other route limits', async () => {
    const headers = { Origin: origin, Cookie: cookie };
    const created = await post('/workspaces', { ...form, csrf }, headers);
    assert.equal(created.status, 303);
    await created.body.cancel();

    const logoUrl = `/${'界'.repeat(1900)}`;
    const duplicate = { ...form, csrf, logoUrl, name: 'L’Atelier & "Fils"', color: '#32506c', email: 'second@example.test' };
    const bytes = Buffer.byteLength(new URLSearchParams(duplicate).toString());
    assert.ok(bytes > 16_384 && bytes < 32_768, `Fixture encodes to ${bytes} bytes`);
    const refused = await post('/workspaces', duplicate, headers);
    assert.equal(refused.status, 400);
    const retry = await refused.text();
    assert.match(retry, /Cet identifiant existe déjà/);
    assert.match(retry, /<form action="\/workspaces" method="post"/);
    for (const value of [duplicate.slug, 'L’Atelier &amp; &quot;Fils&quot;', logoUrl, duplicate.color, duplicate.email]) {
      assert.ok(retry.includes(`value="${value}"`), 'Submitted creation field not retained');
    }
    const overLimit = await post('/workspaces', { ...duplicate, logoUrl: logoUrl.repeat(2), name: 'unparsed-marker' }, headers);
    assert.equal(overLimit.status, 400);
    const discarded = await overLimit.text();
    assert.match(discarded, /Formulaire trop volumineux/);
    assert.doesNotMatch(discarded, /unparsed-marker/);

    const correction = await post(`/workspaces/${form.slug}/correct-email`, { csrf, email: duplicate.email, padding: logoUrl }, headers);
    assert.equal(correction.status, 400);
    assert.match(await correction.text(), /Formulaire trop volumineux/);
  });
});
