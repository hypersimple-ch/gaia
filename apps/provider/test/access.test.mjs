import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { openProviderAccess } from '../src/access.ts';

const credentials = { email: 'ops/support@example.ch', password: 'provider-regression-synthetic-password' };
const workspace = { slug: 'espace-essai', name: 'Espace essai', color: '#24624d', email: 'admin@example.test' };
const createPath = '/api/workspaces';
const correctEmailPath = `${createPath}/${workspace.slug}/invitation/correct-email`;
const providerOrigin = 'https://provider.example.test';
const foreignOrigin = 'https://foreign.example.test';

test('HTTP worktree consoles require the exact local profile hostname, port, and bind address', (t) => {
  const origin = 'http://console.wt-0123456789ab.localhost:4321';
  const profile = {
    GAIA_PROVIDER_ORIGIN: origin,
    GAIA_TENANT_ORIGIN_SUFFIX: 'wt-0123456789ab.localhost',
    GAIA_PROVIDER_HOST: '127.0.0.1',
    PORT: '4321',
    GAIA_PROVIDER_EMAIL: credentials.email,
    GAIA_PROVIDER_PASSWORD: credentials.password,
  };
  const previous = Object.fromEntries(Object.keys(profile).map((name) => [name, process.env[name]]));
  t.after(() => {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  Object.assign(process.env, profile);
  assert.equal(openProviderAccess().secure, false);

  for (const overrides of [
    { GAIA_TENANT_ORIGIN_SUFFIX: '' },
    { GAIA_TENANT_ORIGIN_SUFFIX: 'wt-abcdef012345.localhost' },
    { GAIA_PROVIDER_ORIGIN: 'http://workspace.wt-0123456789ab.localhost:4321' },
    { GAIA_PROVIDER_ORIGIN: 'http://console.wt-0123456789ab.localhost' },
    { PORT: '4322' },
    { GAIA_PROVIDER_HOST: '0.0.0.0' },
    { GAIA_PROVIDER_ORIGIN: 'http://console.example.test:4321' },
    { GAIA_PROVIDER_ORIGIN: 'http://console.dev.localhost:4321', GAIA_TENANT_ORIGIN_SUFFIX: 'dev.localhost' },
  ]) {
    Object.assign(process.env, profile, overrides);
    assert.throws(() => openProviderAccess(), /GAIA_PROVIDER_ORIGIN/, JSON.stringify(overrides));
  }

  Object.assign(process.env, profile, { GAIA_PROVIDER_ORIGIN: 'http://localhost:3100' });
  assert.equal(openProviderAccess().secure, false);
  process.env.GAIA_PROVIDER_ORIGIN = providerOrigin;
  assert.equal(openProviderAccess().secure, true);
});

test('a session lasts 8 hours and its cookie 30 days: past 8 hours the console refuses the session, and tells a browser that still sends its cookie from one that has none (#366)', (t) => {
  const profile = { GAIA_PROVIDER_ORIGIN: providerOrigin, GAIA_PROVIDER_EMAIL: credentials.email, GAIA_PROVIDER_PASSWORD: credentials.password };
  const previous = Object.fromEntries(Object.keys(profile).map((name) => [name, process.env[name]]));
  t.after(() => {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  Object.assign(process.env, profile);
  t.mock.timers.enable({ apis: ['Date'] });
  const access = openProviderAccess();
  const signedIn = () => {
    const login = access.signIn(new URLSearchParams(credentials));
    assert.equal(login.status, 204);
    return login.cookie;
  };

  const set = signedIn();
  assert.match(set, /; Max-Age=2592000;/, 'the cookie lasts 30 days');
  const cookie = set.split(';')[0];
  assert.equal(access.sessionFor(cookie)?.email, credentials.email);
  assert.equal(access.sessionEnded(cookie), false);
  t.mock.timers.tick(8 * 60 * 60 * 1000 - 1);
  assert.ok(access.sessionFor(cookie), 'the session still holds just before 8 hours');
  t.mock.timers.tick(1);
  assert.equal(access.sessionFor(cookie), undefined, 'refused past 8 hours, though the browser still sends the cookie');
  assert.equal(access.sessionEnded(cookie), true);

  // A browser without the cookie of a session, on a first visit or after a déconnexion, which erases it: no
  // session ended. A cookie of another name is not the console's.
  const live = signedIn().split(';')[0];
  const erased = access.signOut(access.sessionFor(live).id);
  assert.match(erased, /^__Host-gaia_provider=; .*Max-Age=0;/);
  assert.equal(access.sessionFor(live), undefined, 'the déconnexion ends the session');
  for (const none of [null, undefined, '', erased.split(';')[0], `autre=${cookie.split('=')[1]}`]) {
    assert.equal(access.sessionEnded(none), false, String(none));
  }
});

async function expectStatus(response, status, message) {
  await response.body?.cancel();
  assert.equal(response.status, status, message);
}

function expectHostCookie(response) {
  const header = response.headers.get('set-cookie');
  assert.ok(header, 'The response should set the provider session cookie');
  const [cookie, ...directives] = header.split(';');
  assert.equal(cookie.split('=')[0], '__Host-gaia_provider');
  const attributes = directives.map((attribute) => attribute.trim().toLowerCase());
  for (const attribute of ['secure', 'httponly', 'samesite=strict', 'path=/']) {
    assert.ok(attributes.includes(attribute), `The session cookie should include ${attribute}`);
  }
  assert.ok(!attributes.some((attribute) => /^domain(?:\s*=|$)/.test(attribute)), 'The session cookie must be host-only');
  return { cookie, attributes };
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

  // The production launcher serves HTTP behind a TLS reverse proxy.
  const upstreamOrigin = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, [fileURLToPath(new URL('../server.mjs', import.meta.url))], {
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(port),
      GAIA_PROVIDER_HOST: '127.0.0.1',
      GAIA_PROVIDER_ORIGIN: providerOrigin,
      GAIA_PROVIDER_EMAIL: credentials.email,
      GAIA_PROVIDER_PASSWORD: credentials.password,
      GAIA_PROVIDER_STATE_DIR: join(directory, 'state'),
      GAIA_PROVIDER_STATE_KEY: 'a4'.repeat(32),
      GAIA_PROVISION_COMMAND: command,
      GAIA_TENANT_ORIGIN_SUFFIX: 'localhost',
      GOOGLE_LOGIN_CLIENT_ID: '',
      GOOGLE_LOGIN_CLIENT_SECRET: '',
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  exited = once(server, 'close');
  let stderr = '';
  server.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });

  const request = (path, options) => fetch(`${upstreamOrigin}${path}`, { redirect: 'manual', signal: t.signal, ...options });
  const post = (path, fields, headers) => request(path, {
    method: 'POST', body: new URLSearchParams(fields), headers: { Origin: providerOrigin, ...headers },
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

  // The tab icons may stay in the browser cache: an icon answered no-store keeps Chrome from restoring a page
  // from its back-forward cache (#280). Every other answer stays out of it.
  for (const icon of ['/icon.svg', '/apple-icon.png']) {
    const answer = await request(icon);
    await expectStatus(answer, 200, `${icon} should be served`);
    assert.doesNotMatch(answer.headers.get('cache-control') ?? '', /no-store/i, `${icon} must not be answered no-store`);
  }

  async function signIn() {
    const login = await post('/api/login', { ...credentials, email: '  OPS/SUPPORT@EXAMPLE.CH  ' });
    assert.equal(login.status, 204);
    const { cookie, attributes } = expectHostCookie(login);
    // The cookie outlives its session of 8 hours: 30 days, so that the console can say the session expired.
    assert.ok(attributes.includes('max-age=2592000'), `The session cookie should last 30 days: ${attributes}`);
    const dashboard = await request('/', { headers: { Cookie: cookie } });
    assert.equal(dashboard.status, 200);
    assert.match(dashboard.headers.get('cache-control') ?? '', /(?:^|,)\s*no-store\s*(?:,|$)/i);
    // Take the session token from the actual form without depending on input attribute order.
    const csrf = (await dashboard.text()).match(/<input\b(?=[^>]*\bname="csrf")[^>]*\bvalue="([^"]+)"/)?.[1];
    assert.ok(csrf, 'The signed-in console should provide a CSRF token');
    return { cookie, csrf };
  }

  async function expectSignInRedirect(path, headers, location = '/connexion') {
    const response = await request(path, { headers });
    await expectStatus(response, 307);
    assert.equal(response.headers.get('location'), location, path);
  }
  // A page asked with the cookie of a session the console no longer knows leads to the connexion screen that
  // says the session expired (#366); without a cookie, to the plain one.
  const sessionExpired = '/connexion?session=expiree';
  const expiredNotice = /Votre session a expiré\. Reconnectez-vous pour continuer\./;
  const endedCookie = { Cookie: `__Host-gaia_provider=${'ab'.repeat(32)}` };
  await expectSignInRedirect('/', endedCookie, sessionExpired);
  await expectSignInRedirect(`/workspaces/${workspace.slug}/access`, endedCookie, sessionExpired);
  await expectSignInRedirect('/service-ia', endedCookie, sessionExpired);
  assert.match(await (await request(sessionExpired, { headers: endedCookie })).text(), expiredNotice);
  assert.doesNotMatch(await (await request('/connexion')).text(), expiredNotice);

  await expectSignInRedirect(`/workspaces/${workspace.slug}/branding`);
  await expectSignInRedirect(`/workspaces/${workspace.slug}/access`);
  await expectSignInRedirect(`/workspaces/${workspace.slug}/capabilities`);
  await expectSignInRedirect(`/workspaces/${workspace.slug}/credits`);
  await expectSignInRedirect('/avis');
  await expectStatus(await post('/api/login', credentials, { Origin: foreignOrigin }), 403);
  await expectStatus(await post('/api/login', { ...credentials, password: 'incorrect' }), 401);
  const { cookie, csrf } = await signIn();
  const tenantPrefix = createHash('sha256').update(`https://${workspace.slug}.localhost`).digest('hex').slice(0, 16);
  // Reuse a live token under a tenant cookie name to verify isolation by name, not just by token.
  const tenantCookie = `__Secure-gaia-${tenantPrefix}.session_token=${cookie.slice(cookie.indexOf('=') + 1)}`;
  await expectSignInRedirect('/', { Cookie: tenantCookie });
  const headers = { Cookie: cookie, Accept: 'application/json' };

  for (const [path, fields] of [
    [createPath, workspace],
    [correctEmailPath, { email: 'corrige@example.test' }],
    [`${createPath}/${workspace.slug}/branding`, { name: 'Nouvelle marque', color: '#24624d' }],
    [`${createPath}/${workspace.slug}/google-login`, { google: 'true', revision: '0' }],
    [`${createPath}/${workspace.slug}/feedback`, { enabled: 'true' }],
    ['/api/logout', {}],
  ]) {
    await expectStatus(await post(path, { ...fields, csrf }), 401, `${path}: signed out`);
    await expectStatus(await post(path, fields, headers), 403, `${path}: missing CSRF token`);
    await expectStatus(await post(path, { ...fields, csrf }, { ...headers, Origin: foreignOrigin }), 403, `${path}: foreign origin`);
  }
  const googlePath = `${createPath}/${workspace.slug}/google-login`;
  await expectStatus(await post(googlePath, { google: 'true', revision: '0', csrf }, { Cookie: tenantCookie }), 401);
  await expectStatus(await post(googlePath, { google: 'true', revision: '0', csrf }, headers), 503, 'A provider without a configured broker cannot enable Google');
  const otherSession = await signIn();
  await expectStatus(await post(createPath, { ...workspace, csrf: otherSession.csrf }, headers), 403, 'A token belongs to its own session');
  await expectStatus(await post(createPath, { ...workspace, csrf, color: 'bleu' }, headers), 422, 'Invalid branding is refused');
  await assert.rejects(stat(marker), { code: 'ENOENT' });

  const padding = `/${'界'.repeat(1900)}`;
  const longForm = { ...workspace, csrf, padding };
  const bytes = Buffer.byteLength(new URLSearchParams(longForm).toString());
  assert.ok(bytes > 16_384 && bytes <= 32_768, `Long fixture encodes to ${bytes} bytes`);
  // Success for the same slug also proves earlier refusals did not claim it.
  await expectStatus(await post(createPath, longForm, headers), 201);
  const duplicate = { ...longForm, name: 'Nom confidentiel de nouvel essai', email: 'second@example.test' };
  const refused = await post(createPath, duplicate, headers);
  assert.equal(refused.status, 422, 'A long but valid body reaches duplicate-slug validation');
  assert.equal(refused.headers.get('cache-control'), 'no-store', 'An authenticated API response must not be cached');
  assert.equal(refused.headers.get('location'), null);
  assert.equal(refused.headers.get('set-cookie'), null);
  const refusal = await refused.text();
  for (const value of [duplicate.name, duplicate.email, csrf]) {
    assert.ok(!refusal.includes(value), 'A validation error should not reflect submitted fields');
  }
  const overLimit = await post(createPath, { ...longForm, padding: padding.repeat(2) }, headers);
  assert.equal(overLimit.status, 400);
  assert.equal(await overLimit.text(), '');
  const correction = await post(correctEmailPath, { csrf, email: duplicate.email, padding }, headers);
  assert.equal(correction.status, 400);
  assert.equal(await correction.text(), '', 'The smaller correction limit rejects the body before domain validation');

  // A logo file (#232): the session, the origin and the token are checked before the file is read; a file that is
  // neither SVG nor PNG by its first bytes, or over 1 Mo, is refused with the message shown under the field.
  const logoPath = `${createPath}/${workspace.slug}/branding/logos`;
  const upload = (body, uploadHeaders) => request(logoPath, {
    method: 'POST', body, headers: { Origin: providerOrigin, 'x-gaia-file-name': encodeURIComponent('logo été.svg'), ...uploadHeaders },
  });
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>';
  await expectStatus(await upload(svg, { 'x-gaia-csrf': csrf }), 401, 'logo: signed out');
  await expectStatus(await upload(svg, { Cookie: cookie }), 403, 'logo: missing CSRF token');
  await expectStatus(await upload(svg, { Cookie: cookie, 'x-gaia-csrf': otherSession.csrf }), 403, 'logo: token of another session');
  await expectStatus(await upload(svg, { Cookie: cookie, 'x-gaia-csrf': csrf, Origin: foreignOrigin }), 403, 'logo: foreign origin');
  const webp = await upload(Buffer.from([0x52, 0x49, 0x46, 0x46, 1, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]), { Cookie: cookie, 'x-gaia-csrf': csrf });
  assert.equal(webp.status, 400);
  assert.equal(await webp.text(), 'Ce fichier n’est pas une image SVG ou PNG.');
  const large = await upload(Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.alloc(1024 * 1024)]), { Cookie: cookie, 'x-gaia-csrf': csrf });
  assert.equal(large.status, 400);
  assert.equal(await large.text(), 'Le fichier dépasse 1 Mo.');
  // A valid file for an espace that cannot be changed in its state: refused, and nothing is kept.
  const blocked = await upload(svg, { Cookie: cookie, 'x-gaia-csrf': csrf });
  assert.equal(blocked.status, 400);
  assert.match(await blocked.text(), /ne peut pas être modifié/);
  await expectStatus(await request(`${logoPath}/logo`), 401, 'A logo is shown to a signed-in session only');
  await expectStatus(await request(`${logoPath}/logo`, { headers: { Cookie: cookie } }), 404, 'An espace without origin has no logo');

  // A logo file chosen with « Nouvel espace » (#237), before the espace exists: the same checks, then kept by the
  // console and shown to a signed-in session only.
  const newLogoPath = '/api/new-workspace/logos';
  const newUpload = (body, uploadHeaders) => request(newLogoPath, {
    method: 'POST', body, headers: { Origin: providerOrigin, 'x-gaia-file-name': encodeURIComponent('logo été.svg'), ...uploadHeaders },
  });
  await expectStatus(await newUpload(svg, { 'x-gaia-csrf': csrf }), 401, 'new logo: signed out');
  await expectStatus(await newUpload(svg, { Cookie: cookie }), 403, 'new logo: missing CSRF token');
  await expectStatus(await newUpload(svg, { Cookie: cookie, 'x-gaia-csrf': csrf, Origin: foreignOrigin }), 403, 'new logo: foreign origin');
  const newWebp = await newUpload(Buffer.from([0x52, 0x49, 0x46, 0x46, 1, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]), { Cookie: cookie, 'x-gaia-csrf': csrf });
  assert.equal(newWebp.status, 400);
  assert.equal(await newWebp.text(), 'Ce fichier n’est pas une image SVG ou PNG.');
  const staged = await newUpload(svg, { Cookie: cookie, 'x-gaia-csrf': csrf });
  assert.equal(staged.status, 201);
  const { id: stagedId, name: stagedName, type: stagedType } = await staged.json();
  assert.deepEqual([stagedName, stagedType], ['logo été.svg', 'image/svg+xml']);
  await expectStatus(await request(`${newLogoPath}/${stagedId}`), 401, 'A new logo is shown to a signed-in session only');
  const shown = await request(`${newLogoPath}/${stagedId}`, { headers: { Cookie: cookie } });
  assert.equal(shown.status, 200);
  assert.equal(shown.headers.get('content-type'), 'image/svg+xml');
  assert.equal(shown.headers.get('x-content-type-options'), 'nosniff');
  assert.match(shown.headers.get('content-security-policy') ?? '', /^default-src 'none';/);
  await expectStatus(await request(`${newLogoPath}/00000000-0000-4000-8000-000000000000`, { headers: { Cookie: cookie } }), 404, 'An unknown new logo');

  const signedOut = await post('/api/logout', { csrf }, headers);
  assert.equal(signedOut.status, 303);
  assert.equal(signedOut.headers.get('location'), '/connexion');
  const { cookie: expiredCookie, attributes } = expectHostCookie(signedOut);
  assert.equal(expiredCookie, '__Host-gaia_provider=');
  assert.ok(attributes.includes('max-age=0'), 'Sign-out should expire the provider session cookie');
  // The browser has no cookie left: the console opens on the plain connexion screen. One that would still send
  // the cookie of the session ended is told so.
  await expectSignInRedirect('/');
  await expectSignInRedirect('/', headers, sessionExpired);
  await expectStatus(await post(createPath, { ...workspace, csrf }, headers), 401, 'The old session is revoked');
});
