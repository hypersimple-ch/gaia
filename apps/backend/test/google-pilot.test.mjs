import assert from 'node:assert/strict';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { randomUUID, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, request } from 'node:http';
import { createServer as createTlsServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { promisify } from 'node:util';
import pg from 'pg';
import { chromium } from 'playwright';
import { email } from '../../provider/test/google-identity-fixture.mjs';
import tenants from '../../../scripts/recette-tenants.json' with { type: 'json' };
import { createWorkspaceInvitation } from '../../../scripts/recette-cli.mjs';
import { deploymentRefusal } from '../../../scripts/recette-refusal.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const providerEmail = 'ops/support@example.invalid';
const providerPassword = 'Fictif Recette Gaia + &= Local';
const localEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(GAIA_|GOOGLE_LOGIN_|NODE_EXTRA_CA_CERTS$)/.test(key)));
const listen = async (server, host) => {
  server.listen(0, host);
  await once(server, 'listening');
  return server.address().port;
};
async function freePort() {
  const probe = createServer();
  const port = await listen(probe, '127.0.0.1');
  await new Promise(resolve => probe.close(resolve));
  return port;
}
function launch(cleanup, args, cwd, env) {
  const child = spawn(process.execPath, args, { cwd, env: { ...localEnv, NODE_ENV: 'production', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let logs = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { logs += chunk; });
  const done = once(child, 'close');
  const stop = async () => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM'); await done; };
  cleanup.push(stop);
  return { child, stop, logs: () => logs };
}
async function eventually(check, service) {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (service?.child.exitCode !== null && service) assert.fail(service.logs());
    const value = await check();
    if (value) return value;
    await sleep(100);
  }
  assert.fail(`Service indisponible : ${service?.logs() ?? ''}`);
}

// Same browser/HTTP fixture pattern as recette.mjs and admission.test.mjs: real
// processes, separate PostgreSQL databases and loopback HTTPS tenant origins.
async function launchTenant(cleanup, admin, fixture, supplier, tlsOptions) {
  const databaseName = `gaia_test_${randomUUID().replaceAll('-', '')}`;
  await admin.query(`CREATE DATABASE ${databaseName}`);
  cleanup.push(() => admin.query(`DROP DATABASE ${databaseName} WITH (FORCE)`));
  const connection = new URL(process.env.TEST_DATABASE_URL);
  connection.pathname = `/${databaseName}`;
  const webPort = await freePort();
  const gateway = createTlsServer(tlsOptions, (req, res) => {
    // A transport-only loopback reverse proxy; the actual Next routes render and proxy the API.
    const upstream = request({ hostname: '127.0.0.1', port: webPort, path: req.url, method: req.method, headers: req.headers }, response => {
      res.writeHead(response.statusCode, response.headers);
      response.pipe(res);
    });
    upstream.on('error', () => res.writeHead(502).end());
    req.pipe(upstream);
  });
  const port = await listen(gateway, '::1');
  cleanup.push(() => new Promise(resolve => { gateway.closeAllConnections(); gateway.close(resolve); }));
  const origin = `https://${fixture.slug}.localhost:${port}`;
  const provisionSecret = randomBytes(32).toString('hex');
  const backend = launch(cleanup, ['dist/server.js'], join(root, 'apps/backend'), {
    PORT: '0', NODE_ENV: 'test', PUBLIC_ORIGIN: origin, DATABASE_URL: connection.href,
    BETTER_AUTH_SECRET: randomBytes(32).toString('hex'), PROVISION_SECRET: provisionSecret,
    GAIA_GOOGLE_LOGIN_BROKER_ORIGIN: supplier,
  });
  const backendPort = await eventually(() => /^Gaia backend listening on port (\d+)$/m.exec(backend.logs())?.[1], backend);
  const web = launch(cleanup, ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', String(webPort)], join(root, 'apps/web'), {
    BACKEND_URL: `http://127.0.0.1:${backendPort}`,
  });
  await eventually(async () => (await fetch(`http://127.0.0.1:${webPort}/api/auth/methods`).catch(() => undefined))?.ok, web);
  return { ...fixture, origin, provisionSecret };
}

test('browser pilot: one space, invitation refusal and retry, returning member and disable/re-enable isolation', {
  timeout: 180_000, skip: process.env.GAIA_GOOGLE_WEB_RECIPE !== 'yes',
}, async () => {
  assert.ok(process.env.TEST_DATABASE_URL, 'Use pnpm replay:google (disposable PostgreSQL)');
  const work = await mkdtemp(join(tmpdir(), 'gaia-google-pilot-'));
  const cleanup = [() => rm(work, { recursive: true, force: true })];
  try {
    const cert = join(work, 'ca.crt');
    const key = join(work, 'key.pem');
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=Gaia local pilot',
      '-addext', `subjectAltName=${tenants.map(tenant => `DNS:${tenant.slug}.localhost`).join(',')}`, '-keyout', key, '-out', cert], { stdio: 'ignore' });
    const tlsOptions = { cert: await readFile(cert), key: await readFile(key) };
    const admin = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL });
    cleanup.push(() => admin.end());
    const providerPort = await freePort();
    const supplier = `http://127.0.0.1:${providerPort}`;
    let code = 'wrong-email';
    let googleVisits = 0;
    // A local authorization endpoint stands for the external Google screen.
    // Every redirect after that endpoint uses the real provider callback.
    const google = createServer((req, res) => {
      const authorization = new URL(req.url, 'http://google.localhost');
      if (authorization.pathname !== '/o/oauth2/v2/auth') return res.writeHead(404).end();
      googleVisits += 1;
      const target = new URL(`${supplier}/api/google/callback`);
      target.searchParams.set('state', authorization.searchParams.get('state'));
      target.searchParams.set('code', code);
      res.writeHead(302, { location: target.href }).end();
    });
    const googlePort = await listen(google, '::1');
    cleanup.push(() => new Promise(resolve => { google.closeAllConnections(); google.close(resolve); }));
    const a = await launchTenant(cleanup, admin, tenants[0], supplier, tlsOptions);
    const b = await launchTenant(cleanup, admin, tenants[1], supplier, tlsOptions);
    // The provision command enumerates the two genuinely deployed fixture processes.
    // Console provisioning, invitation issuance, secret inspection and all tenant APIs are real.
    const deployments = join(work, 'deployments.json');
    await writeFile(deployments, JSON.stringify(Object.fromEntries([a, b].map(({ slug, origin, provisionSecret }) => [slug, { origin, provisionSecret }]))), { mode: 0o600 });
    const command = join(work, 'provision');
    await writeFile(command, `#!${process.execPath}\nconst fs = require('node:fs');\nconst deployed = JSON.parse(fs.readFileSync(${JSON.stringify(deployments)}, 'utf8'));\nconst slug = process.argv[2] === 'inspect' ? process.argv[3] : JSON.parse(fs.readFileSync(0,'utf8')).slug;\nif (!Object.hasOwn(deployed, slug)) process.exit(1);\nconsole.log(JSON.stringify(deployed[slug]));\n`, { mode: 0o700 });
    const stateDir = join(work, 'provider');
    const consoleEnv = {
      NODE_EXTRA_CA_CERTS: cert, GAIA_PROVIDER_STATE_DIR: stateDir, GAIA_PROVIDER_STATE_KEY: randomBytes(32).toString('hex'),
      GAIA_PROVIDER_ORIGIN: supplier, GAIA_PROVIDER_HOST: '127.0.0.1', PORT: String(providerPort),
      GAIA_PROVIDER_EMAIL: providerEmail, GAIA_PROVIDER_PASSWORD: providerPassword,
      GAIA_PROVISION_COMMAND: command, GAIA_TENANT_ORIGIN_SUFFIX: 'localhost',
      GAIA_TEST_GOOGLE_ORIGIN: `http://google.localhost:${googlePort}`,
    };
    async function startProvider() {
      const service = launch(cleanup, ['test/google-pilot-console.mjs'], join(root, 'apps/provider'), consoleEnv);
      await eventually(async () => (await fetch(`${supplier}/connexion`).catch(() => undefined))?.ok, service);
      return service;
    }
    let provider = await startProvider();
    const baselineFile = join(work, 'inventory.json');
    async function inventory(reconcile = false) {
      const args = [join(root, 'infra/google-login-inventory.mjs'), join(stateDir, 'provider.sqlite')];
      if (reconcile) args.push('--reconcile', baselineFile);
      const { stdout } = await promisify(execFile)(process.execPath, args, {
        env: { ...localEnv, NODE_EXTRA_CA_CERTS: cert, GAIA_TENANT_ORIGIN_SUFFIX: 'localhost' },
      });
      return JSON.parse(stdout);
    }
    const browser = await chromium.launch({ channel: 'chrome', args: ['--allow-insecure-localhost'] });
    cleanup.push(() => browser.close());
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    const operator = await context.newPage();
    operator.setDefaultTimeout(12_000);
    const button = (page, name) => page.getByRole('button', { name, exact: true });
    const heading = (page, name) => page.getByRole('heading', { name, exact: true });
    const googleButton = page => button(page, 'Se connecter avec Google');
    const invitationButton = page => button(page, 'Activer mon accès avec Google');
    async function signInOperator() {
      await operator.goto(`${supplier}/connexion`);
      await operator.locator('input[name=email]').fill(providerEmail);
      await operator.locator('input[name=email]').press('Enter');
      await operator.locator('input[name=password]').fill(providerPassword);
      await operator.locator('input[name=password]').press('Enter');
      await heading(operator, 'Espaces').waitFor();
      await operator.waitForURL(`${supplier}/`);
    }
    await signInOperator();
    const invitations = new Map();
    for (const space of [a, b]) {
      const { origin, invitation, refusal } = await createWorkspaceInvitation(operator, supplier, space, email, '/icons.svg',
        deploymentRefusal, invitations.size ? a.origin : undefined, 30_000);
      assert.equal(refusal, undefined);
      assert.equal(origin, space.origin);
      invitations.set(space.slug, invitation);
    }
    const setting = async (space, enabled) => {
      await operator.goto(`${supplier}/workspaces/${space.slug}/google-login`);
      await operator.getByRole('region', { name: 'Réglage de la connexion Google' }).getByText(enabled ? 'Activée' : 'Désactivée', { exact: true }).waitFor();
      const response = await operator.request.get(`${space.origin}/api/auth/methods`);
      assert.deepEqual(await response.json(), { google: enabled });
    };
    await setting(a, false);
    await setting(b, false);
    await setting(a, false);
    await button(operator, 'Activer la connexion Google').click();
    await operator.getByText('Activée', { exact: true }).waitFor();
    await operator.reload();
    await operator.getByText('Activée', { exact: true }).waitFor();
    await setting(b, false);

    const page = await context.newPage();
    const me = async (page, space) => page.request.get(`${space.origin}/api/me`);
    const assertMember = async page => {
      await page.getByRole('textbox', { name: 'Votre message', exact: true }).waitFor();
      const result = await me(page, a);
      assert.equal(result.status(), 200);
      assert.deepEqual(await result.json(), { email, role: 'admin', designer: false });
      const users = await page.request.get(`${a.origin}/api/admin/users`, { headers: { origin: a.origin } });
      assert.equal(users.status(), 200);
      return users.json();
    };
    await page.goto(invitations.get(b.slug));
    await heading(page, 'Bienvenue').waitFor();
    assert.equal(await invitationButton(page).count(), 0);
    await page.goto(invitations.get(a.slug));
    await heading(page, 'Bienvenue').waitFor();
    await invitationButton(page).click();
    await page.getByText('Connexion Google refusée', { exact: true }).waitFor();
    assert.equal((await me(page, a)).status(), 401);
    assert.equal(await page.getByLabel('Adresse e-mail', { exact: true }).inputValue(), email);
    code = 'valid';
    await invitationButton(page).click();
    const initialUsers = await assertMember(page);
    assert.equal(initialUsers.members.length, 1);
    assert.equal(initialUsers.members[0].email, email);
    assert.equal(initialUsers.invitations.length, 0);
    assert.equal((await me(page, b)).status(), 401);
    await page.goto(b.origin);
    await heading(page, 'Connexion').waitFor();
    assert.equal(await googleButton(page).count(), 0);
    await page.goto(a.origin);
    await assertMember(page);
    await page.locator('.workspace-account summary').click();
    await button(page, 'Se déconnecter').click();
    await heading(page, 'Connexion').waitFor();
    assert.equal((await me(page, a)).status(), 401);
    code = 'renamed'; // same stable Google subject, changed external email
    await googleButton(page).click();
    assert.deepEqual(await assertMember(page), initialUsers);

    // Capture the real inventory before the switch exercise, as operators do
    // before cutover. Stop the exclusive SQLite owner, preserving tenant sessions.
    await provider.stop();
    const baseline = await inventory();
    assert.equal(baseline.cutoverBlocked, false);
    assert.deepEqual(baseline.records.map(record => [record.slug, record.settingToPreserve]), [[a.slug, true], [b.slug, false]]);
    await writeFile(baselineFile, JSON.stringify(baseline), { mode: 0o600 });
    provider = await startProvider();
    await signInOperator();

    await setting(a, true);
    // Open a fresh login before disabling; its stale button must not start a new attempt.
    const fresh = await browser.newContext({ ignoreHTTPSErrors: true });
    const newcomer = await fresh.newPage();
    await newcomer.goto(`${a.origin}/connexion`);
    await googleButton(newcomer).waitFor();
    await button(operator, 'Désactiver la connexion Google').click();
    const warning = operator.getByRole('dialog', { name: 'Désactiver la connexion Google ?' });
    await warning.getByText(/ne pourront plus se reconnecter/).waitFor();
    await warning.getByText(/sessions déjà ouvertes restent actives/).waitFor();
    await button(operator, 'Annuler').click();
    await operator.getByText('Activée', { exact: true }).waitFor();
    await button(operator, 'Désactiver la connexion Google').click();
    await warning.getByRole('button', { name: 'Désactiver', exact: true }).click();
    await operator.getByText('Désactivée', { exact: true }).waitFor();
    await page.reload();
    assert.deepEqual(await assertMember(page), initialUsers);
    await googleButton(newcomer).click();
    await newcomer.getByText('Connexion Google désactivée', { exact: true }).waitFor();
    assert.equal((await me(newcomer, a)).status(), 401);
    await newcomer.reload();
    await heading(newcomer, 'Connexion').waitFor();
    assert.equal(await googleButton(newcomer).count(), 0);
    await setting(a, false);
    await button(operator, 'Activer la connexion Google').click();
    await operator.getByText('Activée', { exact: true }).waitFor();
    await newcomer.reload();
    await googleButton(newcomer).click();
    assert.deepEqual(await assertMember(newcomer), initialUsers);
    assert.equal((await me(newcomer, b)).status(), 401);
    await setting(b, false);
    await provider.stop();
    const reconciliation = await inventory(true);
    assert.equal(reconciliation.cutoverBlocked, false);
    assert.deepEqual(reconciliation.records.map(({ slug, effectiveGoogle, reason }) => [slug, effectiveGoogle, reason]),
      [[a.slug, true, null], [b.slug, false, null]]);
    assert.equal(googleVisits, 4); // refusal, retry, returning member, re-enabled member; no disabled attempt reached Google
    console.log('Google pilot local: A activé, B fermé, invitation refusée puis acceptée, reconnexion, session conservée, fermeture et réactivation confirmées.');
  } finally {
    for (const dispose of cleanup.reverse()) await dispose();
  }
});
