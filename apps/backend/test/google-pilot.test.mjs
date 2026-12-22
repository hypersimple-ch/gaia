import assert from 'node:assert/strict';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { createHash, generateKeyPairSync, randomUUID, randomBytes, sign } from 'node:crypto';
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
import { chromium } from 'playwright';
import { email } from '../../provider/test/google-identity-fixture.mjs';
import tenants from '../../../scripts/recette-tenants.json' with { type: 'json' };
import { accountMenuOf } from '../../../scripts/recette-account-menu.mjs';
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

const provisioner = join(root, 'infra/provision-local.mjs');
const execute = promisify(execFile);
const clientId = 'gaia-local-pilot';
const clientSecret = 'local-google-fixture-secret';

function googleFixture(supplier, selectedCode) {
  const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...keys.publicKey.export({ format: 'jwk' }), kid: 'local-pilot', alg: 'RS256', use: 'sig' };
  const pem = keys.publicKey.export({ type: 'spki', format: 'pem' });
  const grants = new Map();
  let visits = 0;
  const json = (res, body) => res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'max-age=60' }).end(JSON.stringify(body));
  const handler = async (req, res) => {
    const url = new URL(req.url, 'http://google.localhost');
    if (url.pathname === '/o/oauth2/v2/auth') {
      const params = url.searchParams;
      if (params.get('client_id') !== clientId || params.get('redirect_uri') !== `${supplier}/api/google/callback` ||
        params.get('scope') !== 'openid email' || params.get('code_challenge_method') !== 'S256') return res.writeHead(400).end();
      visits += 1;
      const code = randomUUID();
      grants.set(code, { nonce: params.get('nonce'), challenge: params.get('code_challenge'), identity: selectedCode() });
      const target = new URL(params.get('redirect_uri'));
      target.searchParams.set('state', params.get('state'));
      target.searchParams.set('code', code);
      return res.writeHead(302, { location: target.href }).end();
    }
    if (url.pathname === '/oauth2/v1/certs') return json(res, { 'local-pilot': pem });
    if (url.pathname === '/oauth2/v3/certs') return json(res, { keys: [jwk] });
    if (url.pathname !== '/token' || req.method !== 'POST') return res.writeHead(404).end();
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const params = new URLSearchParams(Buffer.concat(chunks).toString());
    const grant = grants.get(params.get('code'));
    if (!grant || params.get('client_id') !== clientId || params.get('client_secret') !== clientSecret ||
      params.get('redirect_uri') !== `${supplier}/api/google/callback` ||
      createHash('sha256').update(params.get('code_verifier') ?? '').digest('base64url') !== grant.challenge) return res.writeHead(400).end();
    grants.delete(params.get('code'));
    const iat = Math.floor(Date.now() / 1000);
    const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
    const token = `${encode({ alg: 'RS256', kid: 'local-pilot', typ: 'JWT' })}.${encode({
      iss: 'https://accounts.google.com', aud: grant.identity === 'wrong-audience' ? 'other-client' : clientId,
      iat, exp: iat + 300, nonce: grant.identity === 'wrong-nonce' ? 'wrong-nonce' : grant.nonce,
      sub: 'google-ada', email_verified: grant.identity !== 'unverified',
      email: ['wrong-email', 'renamed'].includes(grant.identity) ? 'other@example.test' : email,
    })}`;
    return json(res, { id_token: `${token}.${sign('RSA-SHA256', Buffer.from(token), keys.privateKey).toString('base64url')}` });
  };
  return { handler, visits: () => visits };
}


test('browser pilot: one space, invitation refusal and retry, returning member and disable/re-enable isolation', {
  timeout: 900_000, skip: process.env.GAIA_GOOGLE_WEB_RECIPE !== 'yes',
}, async () => {
  const work = await mkdtemp(join(tmpdir(), 'gaia-google-pilot-'));
  const cleanup = [() => rm(work, { recursive: true, force: true })];
  try {
    const host = execFileSync('docker', ['network', 'inspect', 'bridge', '--format', '{{(index .IPAM.Config 0).Gateway}}'], { encoding: 'utf8' }).trim();
    const cert = join(work, 'broker.crt');
    const key = join(work, 'key.pem');
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=Gaia local pilot',
      '-addext', `subjectAltName=IP:${host},DNS:accounts.google.com`, '-keyout', key, '-out', cert], { stdio: 'ignore' });
    const tlsOptions = { cert: await readFile(cert), key: await readFile(key) };
    const providerPort = await freePort();
    const gateway = createTlsServer(tlsOptions, (req, res) => {
      const upstream = request({ hostname: '127.0.0.1', port: providerPort, path: req.url, method: req.method, headers: req.headers }, response => {
        res.writeHead(response.statusCode, response.headers);
        response.pipe(res);
      });
      upstream.on('error', () => res.writeHead(502).end());
      req.pipe(upstream);
    });
    const port = await listen(gateway, host);
    cleanup.push(() => new Promise(resolve => { gateway.closeAllConnections(); gateway.close(resolve); }));
    const supplier = `https://${host}:${port}`;
    let code = 'wrong-email';
    const google = googleFixture(supplier, () => code);
    const tokenEndpoint = createServer(google.handler);
    const googlePort = await listen(tokenEndpoint, '::1');
    cleanup.push(() => new Promise(resolve => { tokenEndpoint.closeAllConnections(); tokenEndpoint.close(resolve); }));
    const authorizationEndpoint = createTlsServer(tlsOptions, google.handler);
    const authorizationPort = await listen(authorizationEndpoint, '127.0.0.1');
    cleanup.push(() => new Promise(resolve => { authorizationEndpoint.closeAllConnections(); authorizationEndpoint.close(resolve); }));
    const googleOrigin = `http://google.localhost:${googlePort}`;
    const baseImage = `gaia-tenant:google-pilot-${randomUUID()}`;
    const image = `${baseImage}-trusted`;
    cleanup.push(async () => { await execute('docker', ['image', 'rm', image, baseImage]).catch(() => undefined); });
    await execute('docker', ['build', '--quiet', '-f', 'infra/Dockerfile', '-t', baseImage, '.'], { cwd: root, timeout: 600_000 });
    // Only this disposable derivative image trusts the local broker TLS certificate.
    await writeFile(join(work, 'Dockerfile'), `FROM ${baseImage}\nCOPY broker.crt /tmp/gaia-pilot-ca.crt\nENV NODE_EXTRA_CA_CERTS=/tmp/gaia-pilot-ca.crt\n`);
    await execute('docker', ['build', '--quiet', '-t', image, work], { timeout: 120_000 });
    const provisionEnv = { ...localEnv, GAIA_LOCAL_STATE_DIR: join(work, 'tenants'), GAIA_LOCAL_IMAGE: image,
      GAIA_TENANT_ORIGIN_SUFFIX: 'localhost', GAIA_GOOGLE_LOGIN_BROKER_ORIGIN: supplier };
    const ca = (await execute(provisioner, ['ca'], { env: provisionEnv })).stdout.trim();
    for (const tenant of tenants) cleanup.push(() => execute(provisioner, ['reset', tenant.slug], { env: provisionEnv, timeout: 120_000 }));
    const stateDir = join(work, 'provider');
    const consoleEnv = {
      ...provisionEnv, NODE_EXTRA_CA_CERTS: ca, GAIA_PROVIDER_STATE_DIR: stateDir, GAIA_PROVIDER_STATE_KEY: randomBytes(32).toString('hex'),
      GAIA_PROVIDER_ORIGIN: supplier, GAIA_PROVIDER_HOST: '127.0.0.1', PORT: String(providerPort),
      GAIA_PROVIDER_EMAIL: providerEmail, GAIA_PROVIDER_PASSWORD: providerPassword,
      GAIA_PROVISION_COMMAND: provisioner, GAIA_TEST_GOOGLE_ORIGIN: googleOrigin,
      GOOGLE_LOGIN_CLIENT_ID: clientId, GOOGLE_LOGIN_CLIENT_SECRET: clientSecret,
    };
    async function startProvider() {
      const service = launch(cleanup, ['test/google-pilot-console.mjs'], join(root, 'apps/provider'), consoleEnv);
      await eventually(async () => (await fetch(`http://127.0.0.1:${providerPort}/connexion`).catch(() => undefined))?.ok, service);
      return service;
    }
    let provider = await startProvider();
    const baselineFile = join(work, 'inventory.json');
    async function inventory(reconcile = false) {
      const args = [join(root, 'infra/google-login-inventory.mjs'), join(stateDir, 'provider.sqlite')];
      if (reconcile) args.push('--reconcile', baselineFile);
      const { stdout } = await promisify(execFile)(process.execPath, args, {
        env: { ...localEnv, NODE_EXTRA_CA_CERTS: ca, GAIA_TENANT_ORIGIN_SUFFIX: 'localhost' },
      });
      return JSON.parse(stdout);
    }
    // Map the external authorization host to a local TLS endpoint, even across redirects.
    const browser = await chromium.launch({ channel: 'chrome', args: [
      '--allow-insecure-localhost', '--no-proxy-server',
      `--host-resolver-rules=MAP accounts.google.com 127.0.0.1:${authorizationPort}`,
    ] });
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
    const spaces = [];
    for (const tenant of tenants) {
      const { origin, invitation, refusal } = await createWorkspaceInvitation(operator, supplier, tenant, email,
        deploymentRefusal, spaces[0]?.origin, 180_000);
      assert.equal(refusal, undefined);
      spaces.push({ ...tenant, origin });
      invitations.set(tenant.slug, invitation);
    }
    const [a, b] = spaces;
    // Replacing an invitation from Accès must invalidate the previous link, not just change the console.
    async function replaceInvitation(space, correctedEmail) {
      const access = `${supplier}/workspaces/${space.slug}/access`;
      await operator.goto(access);
      await button(operator, correctedEmail ? 'Corriger l’adresse e-mail' : 'Renouveler le lien').click();
      const dialog = operator.getByRole('dialog');
      if (correctedEmail) await dialog.getByLabel('Nouvelle adresse e-mail').fill(correctedEmail);
      await dialog.getByRole('button', { name: correctedEmail ? 'Corriger et créer un nouveau lien' : 'Renouveler le lien', exact: true }).click();
      await dialog.waitFor({ state: 'hidden' });
      const ready = button(operator, 'Afficher le lien');
      await eventually(async () => {
        if (await ready.isVisible()) return true;
        await button(operator, 'Actualiser les accès').click();
        return false;
      });
      await ready.click();
      const replacement = await dialog.getByLabel('Lien d’invitation').inputValue();
      assert.notEqual(replacement, invitations.get(space.slug));
      await dialog.getByText(correctedEmail ?? email, { exact: true }).waitFor();
      const guest = await context.newPage();
      try {
        await guest.goto(invitations.get(space.slug));
        await guest.getByRole('alert').filter({ hasText: 'Ce lien d’invitation est incomplet ou n’est plus valable' }).waitFor();
        await guest.goto(replacement);
        assert.equal(await guest.getByLabel('Adresse e-mail', { exact: true }).inputValue(), correctedEmail ?? email);
      } finally { await guest.close(); }
      invitations.set(space.slug, replacement);
      await dialog.getByRole('button', { name: 'Confirmer la transmission', exact: true }).click();
      await dialog.waitFor({ state: 'hidden' });
      await operator.getByText('Invitation transmise', { exact: true }).waitFor();
    }
    await replaceInvitation(a);
    await replaceInvitation(b, 'corrige@example.invalid');
    // The three destinations are independent and keep settings under the provider identity.
    await operator.goto(`${supplier}/workspaces/${a.slug}/capabilities`);
    await heading(operator, a.name).waitFor();
    await heading(operator, 'Capacités').waitFor();
    const tools = operator.getByRole('region', { name: 'Outils métier Google' });
    await tools.getByText('Réglage indisponible.', { exact: true }).waitFor();
    assert.equal(await tools.getByRole('button').count(), 0);
    assert.equal(await button(operator, 'Activer la connexion Google').count(), 0);
    await operator.goto(`${supplier}/workspaces/${a.slug}/credits`);
    await heading(operator, 'Crédits IA').waitFor();
    const today = new Date();
    const tomorrow = new Date(today);
    tomorrow.setUTCDate(today.getUTCDate() + 1);
    await operator.getByLabel('Début du cycle', { exact: true }).fill(today.toISOString().slice(0, 10));
    await operator.getByLabel('Date du renouvellement', { exact: true }).fill(tomorrow.toISOString().slice(0, 10));
    await operator.getByLabel('Enveloppe récurrente (crédits)', { exact: true }).fill('1000');
    await button(operator, 'Configurer le cycle').click();
    const overview = operator.getByRole('region', { name: 'Enveloppe actuelle et renouvellement' });
    await overview.waitFor();
    await operator.getByLabel('Enveloppe récurrente (crédits)', { exact: true }).fill('800');
    await button(operator, 'Appliquer l’ajustement').click();
    await overview.getByText('800 crédits', { exact: true }).waitFor();
    await operator.reload();
    await overview.getByText('800 crédits', { exact: true }).waitFor();
    assert.equal(await overview.getByText('1\u2019000 crédits', { exact: true }).count(), 2);
    await operator.goto(`${supplier}/workspaces/${b.slug}/credits`);
    await heading(operator, 'Configurer le premier cycle').waitFor();
    const setting = async (space, enabled) => {
      await operator.goto(`${supplier}/workspaces/${space.slug}/access`);
      await operator.getByRole('region', { name: 'Réglage de la connexion Google' }).getByText(enabled ? 'Activée' : 'Désactivée', { exact: true }).waitFor();
      const response = await operator.request.get(`${space.origin}/api/auth/methods`);
      assert.deepEqual(await response.json(), { google: enabled });
    };
    await setting(a, false);
    await setting(b, false);
    await setting(a, false);
    const staleEditor = await context.newPage();
    await staleEditor.goto(`${supplier}/workspaces/${a.slug}/access`);
    await staleEditor.getByText('Désactivée', { exact: true }).waitFor();
    await button(operator, 'Activer la connexion Google').click();
    await operator.getByText('Activée', { exact: true }).waitFor();
    // A concurrent operator's outdated revision cannot report a successful change.
    await button(staleEditor, 'Activer la connexion Google').click();
    await staleEditor.getByText('État indisponible', { exact: true }).waitFor();
    await staleEditor.getByRole('region', { name: 'Notifications' }).getByRole('button', { name: 'Fermer la notification' }).waitFor();
    // The state of the espace is no longer known: « Réessayer » reads the page again (#354).
    await button(staleEditor, 'Réessayer').click();
    await staleEditor.getByText('Activée', { exact: true }).waitFor();
    await staleEditor.close();
    await operator.reload();
    await operator.getByText('Activée', { exact: true }).waitFor();
    await setting(b, false);

    const page = await context.newPage();
    const me = async (page, space) => page.request.get(`${space.origin}/api/me`);
    const assertMember = async page => {
      await page.getByRole('textbox', { name: 'Votre message', exact: true }).waitFor();
      const result = await me(page, a);
      assert.equal(result.status(), 200);
      assert.deepEqual(await result.json(), { email, role: 'admin', designer: false, feedbackEnabled: false });
      const users = await page.request.get(`${a.origin}/api/admin/users`, { headers: { origin: a.origin } });
      assert.equal(users.status(), 200);
      return users.json();
    };
    await page.goto(invitations.get(b.slug));
    await heading(page, 'Bienvenue').waitFor();
    assert.equal(await invitationButton(page).count(), 0);
    await page.goto(invitations.get(a.slug));
    await heading(page, 'Bienvenue').waitFor();
    for (const refusal of ['wrong-email', 'unverified', 'wrong-nonce', 'wrong-audience']) {
      code = refusal;
      const returned = page.waitForResponse(response => response.url().startsWith(`${supplier}/api/google/callback?`) && response.status() === 302);
      await invitationButton(page).click();
      await returned;
      await page.getByText('Connexion Google refusée', { exact: true }).waitFor();
      assert.equal((await me(page, a)).status(), 401);
      assert.equal(await page.getByLabel('Adresse e-mail', { exact: true }).inputValue(), email);
    }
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
    // « Se déconnecter » is the last entry of the menu of the account (#345).
    await accountMenuOf(page).choose('Se déconnecter');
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
    const warning = operator.getByRole('dialog', { name: 'Désactiver la connexion Google\u00a0?' });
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
    assert.equal(google.visits(), 7); // four refusals, retry, returning member, re-enabled member
    console.log('Google pilot local: A activé, B fermé, invitation refusée puis acceptée, reconnexion, session conservée, fermeture et réactivation confirmées.');
  } finally {
    for (const dispose of cleanup.reverse()) await dispose();
  }
});
