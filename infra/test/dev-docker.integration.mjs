import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';

const source = fileURLToPath(new URL('../../', import.meta.url));
const ref = process.env.GAIA_DEV_ACCEPTANCE_REF ?? 'HEAD';
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  !/^(GAIA_|COMPOSE_|GIT_|DOCKER_HOST$|DOCKER_CONTEXT$|PORT$|BACKEND_URL$|NODE_EXTRA_CA_CERTS$)/.test(key)));
Object.assign(env, process.env.DOCKER_HOST ? { DOCKER_HOST: process.env.DOCKER_HOST } : { DOCKER_CONTEXT: 'default' },
  { GAIA_DEV_VIEW: 'plain', NEXT_TELEMETRY_DISABLED: '1', FORCE_COLOR: '0' });
const nonce = randomBytes(5).toString('hex');
const slug = `accept-${nonce}`;
const siblingSlug = `${slug}-sibling`;

function command(cwd, name, args, timeout = 240_000) {
  try {
    return execFileSync(name, args, { cwd, env, encoding: 'utf8', timeout, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch (error) {
    throw new Error(`${name} ${args[0]} failed (${error.status ?? error.code ?? 'unknown'})`);
  }
}

async function eventually(label, check, { timeout = 120_000, session } = {}) {
  const deadline = Date.now() + timeout;
  let last;
  do {
    try { return await check(); }
    catch (error) { last = error; }
    assert.ok(!session?.exited, `${label}: pnpm dev exited (${session?.status})`);
    await sleep(500);
  } while (Date.now() < deadline);
  assert.fail(`${label}: ${last?.message ?? 'timed out'}`);
}

function request(origin, path, { ca, cookie, form, json, bearer, method = 'GET' } = {}) {
  const url = new URL(path, origin);
  const body = form ? new URLSearchParams(form).toString() : json ? JSON.stringify(json) : undefined;
  const headers = {
    ...(cookie && { Cookie: cookie }), ...(bearer && { Authorization: `Bearer ${bearer}` }),
    ...(body && { 'Content-Length': Buffer.byteLength(body), 'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json' }),
    ...(form && { Origin: origin, Accept: 'application/json' }),
  };
  // Preserve both the URL's Host and TLS hostname, without depending on OS *.localhost DNS.
  return new Promise((resolve, reject) => {
    const req = (url.protocol === 'https:' ? https : http).request(url, {
      method, headers, ca, family: 4, lookup: (_host, _options, callback) => callback(null, '127.0.0.1', 4),
      signal: AbortSignal.timeout(10_000),
    }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks).toString() }));
      response.on('error', reject);
    });
    req.on('error', reject);
    req.end(body);
  });
}

function occupy(port = 0) {
  const server = createServer((socket) => socket.destroy());
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen({ host: '127.0.0.1', port }, () => resolve(server));
  });
}

function close(server) {
  return new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}

function startDev(checkout, sessions, overrides = {}) {
  const child = spawn('pnpm', ['dev'], { cwd: checkout, env: { ...env, ...overrides }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  const session = { child, output: '', exited: false };
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8');
    stream.on('data', (chunk) => { session.output = (session.output + chunk).slice(-300_000); });
  }
  session.closed = once(child, 'close').then(([code, signal]) => {
    session.exited = true;
    session.status = code ?? signal;
  });
  sessions.add(session);
  return session;
}

async function awaitExit(session, label) {
  await Promise.race([session.closed, sleep(180_000, undefined, { ref: false }).then(() => assert.fail(label))]);
}

async function interrupt(session) {
  if (!session || session.exited) return;
  try { process.kill(-session.child.pid, 'SIGINT'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
  await awaitExit(session, 'pnpm dev did not stop after Ctrl-C');
}

async function advertisedConsole(session) {
  return eventually('announced provider console', () => {
    const origin = session.output.match(/Console fournisseur : (http:\/\/[^\s]+)/)?.[1];
    assert.ok(origin, 'console URL not announced');
    return origin;
  }, { session });
}

async function login(origin, credentials) {
  const loginResponse = await request(origin, '/api/login', {
    method: 'POST', form: { email: credentials.GAIA_PROVIDER_EMAIL, password: credentials.GAIA_PROVIDER_PASSWORD },
  });
  assert.equal(loginResponse.status, 204, 'provider login with original credentials');
  const cookie = loginResponse.headers['set-cookie']?.[0]?.split(';')[0];
  assert.ok(cookie, 'provider session cookie missing');
  const dashboard = await request(origin, '/', { cookie });
  assert.equal(dashboard.status, 200, 'authenticated provider inventory');
  const csrf = dashboard.body.match(/<input\b(?=[^>]*\bname="csrf")[^>]*\bvalue="([^"]+)"/)?.[1];
  assert.ok(csrf, 'provider inventory has no session form');
  return { cookie, csrf, body: dashboard.body };
}

async function readyConsole(session, settingsFile, original) {
  const origin = await advertisedConsole(session);
  const settings = parseEnv(readFileSync(settingsFile, 'utf8'));
  const credentials = original ?? settings;
  if (original) assert.ok(settings.GAIA_PROVIDER_STATE_KEY === original.GAIA_PROVIDER_STATE_KEY, 'original inventory key must remain valid');
  const auth = await eventually('usable provider login', () => login(origin, credentials), { session });
  return { origin, credentials, ...auth };
}

function tenantAt(root, slug, name, color) {
  const path = join(root, slug);
  const record = join(path, 'state.json');
  const state = JSON.parse(readFileSync(record, 'utf8'));
  assert.match(state.project, new RegExp(`^gaia-local-[a-f0-9]{16}-${slug}$`), 'unexpected fixture project');
  assert.equal(new URL(state.origin).hostname.split('.')[0], slug);
  return { root, path, record, state, slug, name, color, ca: readFileSync(join(root, 'ca.crt')) };
}

async function tenantReachable(tenant) {
  const { state, ca, name, color } = tenant;
  const [page, branding] = await Promise.all([
    request(state.origin, '/connexion', { ca }), request(state.origin, '/api/branding', { ca }),
  ]);
  assert.equal(page.status, 200, `${tenant.slug} HTTPS page`);
  assert.equal(branding.status, 200, `${tenant.slug} branding API`);
  const brandingData = JSON.parse(branding.body);
  assert.equal(brandingData.name, name, `${tenant.slug} persisted branding name`);
  assert.equal(brandingData.color, color, `${tenant.slug} persisted branding color`);
}

async function proveCredential(tenant) {
  const { state, ca, name, color } = tenant;
  const response = await request(state.origin, '/api/branding', { ca, method: 'PATCH', bearer: state.provisionSecret,
    json: { name, color, logoUrl: '/gaia.svg' } });
  assert.equal(response.status, 200, `${tenant.slug} original provisioning credential remains valid`);
}

async function catalogueRoutes(tenant) {
  const response = await request(tenant.state.origin, '/api/models/catalogue', { ca: tenant.ca, bearer: tenant.state.provisionSecret });
  assert.equal(response.status, 200);
  return JSON.parse(response.body).routes.map(route => route.id);
}

async function provision(console, root, slug, name, color, session) {
  const created = await request(console.origin, '/api/workspaces', { cookie: console.cookie, method: 'POST',
    form: { slug, name, color, logoUrl: '/gaia.svg', email: 'admin@example.test', csrf: console.csrf } });
  assert.equal(created.status, 201, 'provider accepted fixture provisioning');
  return eventually(`provisioned ${name}`, async () => {
    const tenant = tenantAt(root, slug, name, color);
    await tenantReachable(tenant);
    assert.equal(tenant.state.ready, true, 'fixture provision did not finish');
    const inventory = await request(console.origin, '/', { cookie: console.cookie });
    assert.equal(inventory.status, 200);
    assert.ok(inventory.body.includes(name) && inventory.body.includes(tenant.state.origin), 'provider inventory names the provisioned workspace and origin');
    return tenant;
  }, { timeout: 150_000, session });
}

function compose(tenant, ...args) {
  assert.ok(tenant.path.startsWith(`${tenant.root}/`) && tenant.path === join(tenant.root, tenant.slug));
  assert.match(tenant.state.project, new RegExp(`^gaia-local-[a-f0-9]{16}-${tenant.slug}$`));
  return command(tenant.path, 'docker', ['compose', '--project-name', tenant.state.project,
    '--project-directory', tenant.path, '--env-file', join(tenant.path, '.env'),
    '-f', join(tenant.path, 'compose.yaml'), '-f', join(tenant.path, 'local.yaml'), ...args]);
}

function running(tenant) {
  return compose(tenant, 'ps', '--status', 'running', '--services').split('\n').filter(Boolean).sort();
}

function forgetPause(checkout) {
  rmSync(join(checkout, '.gaia-local', 'dev-resume.json'), { force: true });
}

async function hot(session, tenant) {
  await eventually('tenant hot-mode watcher', () => {
    assert.ok(session.output.includes(`Rechargement à chaud (backend et web) : ${tenant.state.origin}`));
  }, { session, timeout: 240_000 });
  await eventually('hot tenant HTTPS and branding', () => tenantReachable(tenant), { session });
}

async function monitor(check, action, complete = () => false) {
  let stop = false, failure;
  const done = (async () => {
    while (!stop && !complete()) {
      try { await check(); }
      catch (error) {
        if (!complete()) failure = error;
        break;
      }
      await sleep(500);
    }
  })();
  try { await action(); }
  finally { stop = true; await done; }
  if (failure) throw new Error(`healthy neighbor became unavailable: ${failure.message}`);
}

async function consoleInventory(console, name) {
  const response = await request(console.origin, '/', { cookie: console.cookie });
  assert.equal(response.status, 200, 'neighbor console inventory');
  assert.ok(response.body.includes(name), 'neighbor console still serves its own inventory');
}

function cleanupTenant(root, slug, allowedPaths) {
  const path = join(root, slug);
  if (!existsSync(join(path, 'state.json'))) return;
  const state = JSON.parse(readFileSync(join(path, 'state.json'), 'utf8'));
  assert.match(state.project, new RegExp(`^gaia-local-[a-f0-9]{16}-${slug}$`));
  const ids = command(path, 'docker', ['ps', '-aq', '--filter', `label=com.docker.compose.project=${state.project}`]).split('\n').filter(Boolean);
  for (const id of ids) {
    const owner = command(path, 'docker', ['inspect', '--format', '{{index .Config.Labels "com.docker.compose.project.working_dir"}}', id]);
    assert.ok(allowedPaths.includes(owner), 'refusing to clean a composition outside the disposable checkouts');
  }
  compose({ root, slug, path, state }, 'down', '--volumes');
}

async function reportFixtureFailure(root, slug) {
  const path = join(root, slug);
  if (!existsSync(join(path, 'state.json'))) return;
  const state = JSON.parse(readFileSync(join(path, 'state.json'), 'utf8'));
  assert.match(state.project, new RegExp(`^gaia-local-[a-f0-9]{16}-${slug}$`));
  // Only log service/status pairs, never environments, credentials or response bodies.
  console.error(`${slug} fixture service status (provisioner ready: ${state.ready === true}):\n${compose({ root, path, state, slug }, 'ps', '--all', '--format', 'table {{.Service}}\\t{{.State}}\\t{{.Status}}')}`);
  for (const path of ['/', '/api/branding']) {
    const status = await new Promise((resolve) => {
      const req = https.get(`${state.origin}${path}`, { ca: readFileSync(join(root, 'ca.crt')), signal: AbortSignal.timeout(5_000) }, (response) => {
        response.resume();
        resolve(response.statusCode);
      });
      req.on('error', (error) => resolve(error.code ?? 'request failed'));
    });
    console.error(`${slug} native HTTPS ${path}: ${status}`);
  }
}

test('pnpm dev recovers isolated same-slug worktrees without interrupting their neighbors', { timeout: 1_800_000 }, async () => {
  const scratch = mkdtempSync(join(tmpdir(), 'gaia-dev-accept-'));
  const main = join(scratch, 'main');
  const linked = join(scratch, 'linked');
  const mainRoot = join(main, '.gaia-local', 'tenants');
  const linkedRoot = join(linked, '.gaia-local', 'worktree', 'tenants');
  const mainEnv = join(main, '.env');
  const linkedEnv = join(linked, '.gaia-local', 'worktree', 'provider.env');
  const sessions = new Set();
  const listeners = new Set();
  let cleanupFailed = false;
  try {
    const localEndpoint = env.DOCKER_HOST ?? command(source, 'docker', ['context', 'inspect', 'default', '--format', '{{.Endpoints.docker.Host}}']);
    assert.match(localEndpoint, /^unix:\/\//, 'acceptance requires a local Docker daemon');
    const commit = command(source, 'git', ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`]);
    console.log(`Disposable Docker acceptance for ${commit}`);
    command(source, 'git', ['clone', '--no-hardlinks', '--no-checkout', source, main]);
    command(main, 'git', ['checkout', '--detach', commit]);
    command(main, 'git', ['worktree', 'add', '--detach', linked, commit]);
    for (const checkout of [main, linked]) command(checkout, 'pnpm', ['install', '--frozen-lockfile'], 300_000);

    command(main, 'pnpm', ['local:init']);
    const mainPort = await occupy();
    const port = mainPort.address().port;
    await close(mainPort);
    writeFileSync(mainEnv, readFileSync(mainEnv, 'utf8').replace(/^PORT=.*$/m, `PORT=${port}`)
      .replace(/^GAIA_PROVIDER_ORIGIN=.*$/m, `GAIA_PROVIDER_ORIGIN=http://localhost:${port}`));
    let mainSession = startDev(main, sessions);
    const mainConsole = await readyConsole(mainSession, mainEnv);
    assert.equal(mainConsole.origin, `http://localhost:${port}`, 'configured main console origin remains effective');
    const mainTenant = await provision(mainConsole, mainRoot, slug, 'Acceptance Main', '#164e63', mainSession);
    await hot(mainSession, mainTenant);
    console.log('Main console, page and branding are available.');

    assert.ok(!existsSync(join(linked, '.env')) && !existsSync(linkedEnv), 'linked checkout starts without local configuration');
    const { localWorktreeProfile } = await import(pathToFileURL(join(linked, 'infra', 'dev-worktree.mjs')).href);
    const { preferredPort } = localWorktreeProfile(linked);
    const blocked = await occupy(preferredPort);
    listeners.add(blocked);
    let linkedSession, linkedConsole, linkedTenant, sibling;
    const mainHealthy = async () => { await Promise.all([tenantReachable(mainTenant), consoleInventory(mainConsole, mainTenant.name)]); };
    await monitor(mainHealthy, async () => {
      linkedSession = startDev(linked, sessions, { GAIA_DEV_OPENROUTER_TENANT: slug, GAIA_DEV_OPENROUTER_KEY: 'fictional-no-inference-key' });
      linkedConsole = await readyConsole(linkedSession, linkedEnv);
      assert.notEqual(Number(new URL(linkedConsole.origin).port), preferredPort, 'linked console selects another port');
      assert.notEqual(linkedConsole.origin, mainConsole.origin);
      assert.ok(linkedConsole.body.includes('Aucun espace provisionné.'), 'new worktree shows an empty workspace inventory');
      assert.ok(!linkedConsole.body.includes(mainTenant.name), 'main workspace must not leak into the new worktree');
      assert.ok(linkedConsole.credentials.GAIA_PROVIDER_PASSWORD !== mainConsole.credentials.GAIA_PROVIDER_PASSWORD, 'provider credentials must be isolated');
      linkedTenant = await provision(linkedConsole, linkedRoot, slug, 'Acceptance Linked', '#7c2d12', linkedSession);
      sibling = await provision(linkedConsole, linkedRoot, siblingSlug, 'Acceptance Sibling', '#14532d', linkedSession);
      await hot(linkedSession, linkedTenant);
      await hot(linkedSession, sibling);
      assert.deepEqual(await catalogueRoutes(linkedTenant), ['development-flash']);
      assert.deepEqual(await catalogueRoutes(sibling), []);
      assert.deepEqual(await catalogueRoutes(mainTenant), []);
      assert.ok(!linkedSession.output.includes('fictional-no-inference-key'), 'development fixture credential must not appear in logs');
      assert.notEqual(mainTenant.state.origin, linkedTenant.state.origin);
      assert.notEqual(mainTenant.state.project, linkedTenant.state.project);
      await interrupt(linkedSession);
    });
    console.log('Empty linked worktree used its advertised alternate port; distinct same-slug data survived Ctrl-C.');
    const linkedOrigin = linkedConsole.origin;

    async function recover(mode) {
      await eventually('clean Ctrl-C pauses linked stacks', () => {
        assert.deepEqual(running(linkedTenant), []);
        assert.deepEqual(running(sibling), []);
      });
      forgetPause(linked);
      // Omit a generated non-secret setting; the saved identity must still work.
      if (mode === 'fully stopped') writeFileSync(linkedEnv, readFileSync(linkedEnv, 'utf8').replace(/^NODE_EXTRA_CA_CERTS=.*(?:\n|$)/m, ''));
      compose(sibling, 'up', '-d');
      await eventually('already healthy sibling', () => tenantReachable(sibling));
      if (mode === 'partial') {
        compose(linkedTenant, 'up', '-d', 'gateway', 'postgres');
        assert.deepEqual(running(linkedTenant), ['gateway', 'postgres']);
      }
      console.log(`Recover ${mode} without a resume entry.`);
      await monitor(mainHealthy, async () => {
        const previous = linkedSession;
        const accessible = () => linkedSession !== previous && linkedSession.output.includes(`espace accessible (${linkedTenant.state.origin})`);
        await monitor(() => tenantReachable(sibling), async () => {
          linkedSession = startDev(linked, sessions);
          linkedConsole = await readyConsole(linkedSession, linkedEnv, linkedConsole.credentials);
          assert.equal(linkedConsole.origin, linkedOrigin, 'saved alternate console origin is reused');
          await eventually(`${mode} workspace recovered at original URL`, async () => {
            await tenantReachable(linkedTenant);
            assert.ok(accessible(), 'recovery reports the reachable URL');
          }, { session: linkedSession });
        }, accessible);
        await hot(linkedSession, linkedTenant);
        await hot(linkedSession, sibling);
        assert.deepEqual(await catalogueRoutes(linkedTenant), [], 'restarting without the shell credential disables the route');
        await proveCredential(linkedTenant);
        await proveCredential(sibling);
        await consoleInventory(linkedConsole, linkedTenant.name);
        if (mode === 'partial') {
          compose(linkedTenant, 'stop', 'backend');
          for (let i = 0; i < 10; i++) {
            assert.ok(!running(linkedTenant).includes('backend'), 'manual live stop must not be reversed');
            await sleep(1_000);
          }
        }
        await interrupt(linkedSession);
        await eventually('Ctrl-C pauses the recovered stacks', () => {
          assert.deepEqual(running(linkedTenant), []);
          assert.deepEqual(running(sibling), []);
        });
      });
      await mainHealthy();
    }
    await recover('fully stopped');
    await recover('partial');

    // Missing original inventory key must not create a replacement or announce readiness.
    const originalEnv = readFileSync(linkedEnv, 'utf8');
    const missingKey = originalEnv.replace(/^GAIA_PROVIDER_STATE_KEY=.*(?:\n|$)/m, '');
    try {
      writeFileSync(linkedEnv, missingKey);
      await monitor(mainHealthy, async () => {
        const refusal = startDev(linked, sessions);
        await awaitExit(refusal, 'missing inventory key did not refuse startup');
        assert.notEqual(refusal.status, 0, 'missing inventory key must refuse startup');
        assert.ok(/linked.*(?:inventaire|clé)|inventaire.*linked/is.test(refusal.output), 'missing-key refusal identifies checkout and cause');
        assert.ok(!refusal.output.includes('Console fournisseur :'), 'missing key must not announce a ready console');
        assert.ok(!parseEnv(readFileSync(linkedEnv, 'utf8')).GAIA_PROVIDER_STATE_KEY, 'missing key must not be replaced');
        assert.ok(!refusal.output.includes(linkedConsole.credentials.GAIA_PROVIDER_PASSWORD), 'refusal must not disclose provider credentials');
        assert.deepEqual(running(linkedTenant), [], 'missing key refusal cannot restart its tenant');
      });
    } finally { writeFileSync(linkedEnv, originalEnv); }
    console.log('Missing inventory key refused without changing the neighbor.');

    // The same slug is genuine, but its project identity belongs to the running main checkout.
    const originalState = readFileSync(linkedTenant.record, 'utf8');
    forgetPause(linked);
    try {
      writeFileSync(linkedTenant.record, JSON.stringify({ ...JSON.parse(originalState), project: mainTenant.state.project }));
      await monitor(mainHealthy, async () => {
        const refusal = startDev(linked, sessions);
        linkedConsole = await readyConsole(refusal, linkedEnv, linkedConsole.credentials);
        await eventually('foreign composition refusal', () => {
          assert.ok(refusal.output.split('\n').some((line) => line.includes('linked') && line.includes(slug)
            && /(?:appartenance|composition|répertoire|propriété|incohérent)/i.test(line)),
          'visible error names checkout, workspace and unproven composition ownership');
        }, { session: refusal });
        assert.ok(!refusal.output.includes(`espace accessible (${linkedTenant.state.origin})`), 'foreign composition must not be announced ready');
        await interrupt(refusal);
      });
    } finally { writeFileSync(linkedTenant.record, originalState); }
    assert.deepEqual(running(linkedTenant), [], 'foreign ownership refusal must leave the local stack stopped');
    console.log('Foreign composition refused; same-slug neighbor remained online.');

    // Main has a deliberately fixed valid port; unlike linked fallback, occupying it prevents bind.
    linkedSession = startDev(linked, sessions);
    linkedConsole = await readyConsole(linkedSession, linkedEnv, linkedConsole.credentials);
    await hot(linkedSession, linkedTenant);
    await interrupt(mainSession);
    await eventually('main stack stopped', () => assert.deepEqual(running(mainTenant), []));
    const collision = await occupy(port);
    listeners.add(collision);
    await monitor(async () => { await Promise.all([tenantReachable(linkedTenant), consoleInventory(linkedConsole, linkedTenant.name)]); }, async () => {
      mainSession = startDev(main, sessions);
      await awaitExit(mainSession, 'console bind failure did not exit');
      assert.notEqual(mainSession.status, 0, 'bound main console port must refuse startup');
      assert.ok(mainSession.output.includes('main') && /(?:EADDRINUSE|port.*(?:occup|ouvr)|console.*arrêt)/i.test(mainSession.output), 'console bind failure identifies checkout and cause');
      assert.deepEqual(running(mainTenant), [], 'console bind failure cannot restart its tenants');
    });
    console.log('Console bind refusal left the linked session and its data available.');
  } catch (error) {
    for (const [root, name] of [[mainRoot, slug], [linkedRoot, slug], [linkedRoot, siblingSlug]]) {
      try { await reportFixtureFailure(root, name); }
      catch (diagnosticError) { console.error(`Fixture diagnostics unavailable: ${diagnosticError.message}`); }
    }
    throw error;
  } finally {
    // First stop only processes launched by this test. Then validate Compose ownership
    // before removing only fixture projects and volumes; never prune a Docker daemon.
    for (const session of sessions) {
      try { await interrupt(session); }
      catch (error) { cleanupFailed = true; console.error(error.message); }
    }
    for (const listener of listeners) await close(listener);
    const allowedPaths = [join(mainRoot, slug), join(linkedRoot, slug), join(linkedRoot, siblingSlug)];
    for (const [root, name] of [[mainRoot, slug], [linkedRoot, slug], [linkedRoot, siblingSlug]]) {
      try { cleanupTenant(root, name, allowedPaths); }
      catch (error) { cleanupFailed = true; console.error(`Fixture cleanup refused/failed: ${error.message}`); }
    }
    if (cleanupFailed) console.error(`Fixture retained for manual cleanup: ${scratch}`);
    else rmSync(scratch, { recursive: true, force: true });
    assert.ok(!cleanupFailed, 'fixture cleanup was incomplete');
  }
});
