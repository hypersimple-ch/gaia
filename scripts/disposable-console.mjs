// Unified disposable harness for the console fournisseur (`apps/provider`):
// provides `withDisposableConsole(options, use)` for recettes and tests, plus `startDisposableConsoles`
// for the rendered design check. Behind this seam live:
// - `cleanEnv()` secret stripping
// - IPC readiness handshake (`{ type: 'gaia-provider-ready' }` from `apps/provider/server.mjs`)
// - Process-group teardown (`kill -pid`) and signal traps via `withDisposableRun`
// - `.localhost` DNS preload hook
// - OpenSSL SAN certificate generation
// - Composable synthetic HTTPS tenant server (default inference/branding/settings + route overrides)
// - Optional synthetic OpenAI Service IA HTTP server (`/v1/models`)
// - API login and optional Playwright browser sign-in helpers
import { execFile, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { createServer as createProbe } from 'node:net';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { gaiaParDefaut } from './check-design/apparences.mjs';
import * as fournisseur from './check-design/console.mjs';
import { withDisposableRun } from './disposable-run.mjs';

const checkout = fileURLToPath(new URL('../', import.meta.url));
const consoleDirectory = join(checkout, 'apps/provider');

// Default fictitious fournisseur: an address and a password the console accepts (24 characters at least).
const defaultFournisseurEmail = 'exploitation@example.test';
const requestTimeout = 30_000;

// The environment of what the console starts, without the development inventory, product secrets or OAuth
// configuration of this machine.
const cleanEnv = () => Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  !/^(GAIA_|COMPOSE_|GOOGLE_LOGIN_|GOOGLE_TOOLS_|POSTGRES_PASSWORD$|BETTER_AUTH_SECRET$|PROVISION_SECRET$|PUBLIC_ORIGIN$|TENANT_HOST$|NODE_EXTRA_CA_CERTS$|NODE_OPTIONS$)/.test(key)));

// Runs a command to its end, or throws why it failed, with the end of what it wrote.
async function run(binary, args, options = {}) {
  try {
    return await promisify(execFile)(binary, args, { maxBuffer: 64 * 1024 * 1024, ...options });
  } catch (error) {
    const output = `${error.stdout ?? ''}${error.stderr ?? ''}`.trim().split('\n').slice(-20).join('\n');
    throw Error(`${binary} ${args.join(' ')} : arrêt ${error.code ?? error.signal}${output ? `\n${output}` : ''}`);
  }
}

// A port of this machine free at the time of asking.
async function freePort() {
  const probe = createProbe();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  probe.close();
  await once(probe, 'close');
  return port;
}

// What the console asks to resolve an espace's address, `<slug>.localhost`: this machine, as RFC 6761 and
// Chromium resolve it. A runner does not always do so, and nothing must be asked of a DNS server.
const localhostResolution = `import dns from 'node:dns';
const lookup = dns.lookup;
dns.lookup = function (hostname, options, callback) {
  if (typeof options === 'function') [callback, options] = [options, {}];
  if (typeof hostname !== 'string' || !hostname.endsWith('.localhost')) return lookup.call(this, hostname, options, callback);
  const address = { address: '127.0.0.1', family: 4 };
  const all = typeof options === 'object' && options?.all;
  process.nextTick(() => (all ? callback(null, [address]) : callback(null, address.address, address.family)));
};
`;

function writeLocalhostHook(directory) {
  const resolution = join(directory, 'localhost.mjs');
  writeFileSync(resolution, localhostResolution);
  return resolution;
}

// The command the console runs to deploy an espace or find its deployment (`inspect <slug>`), as the
// provisioner answers: the connection of the fictitious espace, a deployment that fails, or one that never
// ends (the console stops waiting after 25 minutes; the check stops it before).
function provisionCommand(connections) {
  return `#!${process.execPath}
const connections = ${JSON.stringify(connections)};
const answer = (slug) => {
  const connection = connections[slug];
  if (connection === 'échec') { process.stdout.write(JSON.stringify({ error: 'provision_failed' })); process.exit(1); }
  if (connection === 'attente') { setInterval(() => {}, 60_000); return; }
  if (!connection) process.exit(1);
  process.stdout.write(JSON.stringify(connection));
};
const [operation, slug] = process.argv.slice(2);
if (operation === 'inspect') answer(slug);
else {
  let input = '';
  process.stdin.on('data', (chunk) => { input += chunk; }).on('end', () => answer(JSON.parse(input).slug));
}
`;
}

// Generates a self-signed X.509 certificate with Subject Alternative Names for `<slug>.localhost`.
async function generateTenantCert(directory, slugs, commonName = 'tenants.localhost') {
  const names = slugs.map((slug) => `DNS:${slug}.localhost`).join(',');
  const keyFile = join(directory, 'espaces.key');
  const certFile = join(directory, 'espaces.crt');
  await run('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
    '-subj', `/CN=${commonName}`,
    '-addext', `subjectAltName=${names}`,
    '-keyout', keyFile, '-out', certFile,
  ]);
  return { keyFile, certFile };
}

function defaultTenantStore() {
  return { routes: [], connections: {}, pushedKeys: {}, chat: { descriptions: {}, fallbackOrder: [] }, revisionCount: 0 };
}

// Starts a synthetic HTTPS server serving `<slug>.localhost:<port>`.
// Provides default handlers for inference connections, routes, and chat catalogue, plus per-route
// overrides (`routes` map keyed by `METHOD /path` or `METHOD /path @slug`, mutable via `answer()`),
// and an optional `handleTenant` callback.
async function serveTenants({
  directory,
  spaces,
  secrets,
  createStore = defaultTenantStore,
  routes: initialRoutes = {},
  handleTenant,
  publicPaths = ['/api/branding'],
  commonName = 'tenants.localhost',
  aiServiceOrigin,
}) {
  const activeSpaces = spaces.filter((space) => !space.suivi || (space.suivi !== 'Échec du déploiement' && space.suivi !== 'Déploiement en cours'))
    .filter((space) => (space.status ?? 'ready') === 'ready');
  if (!activeSpaces.length) return null;

  const { keyFile, certFile } = await generateTenantCert(directory, activeSpaces.map(({ slug }) => slug), commonName);
  const secretMap = secrets instanceof Map ? secrets
    : new Map(activeSpaces.map(({ slug }) => [slug, typeof secrets === 'string' ? secrets : randomBytes(24).toString('base64url')]));
  const tenantState = Object.fromEntries(activeSpaces.map((space) => [space.slug, createStore(space.slug, space)]));
  let answers = { ...initialRoutes };
  let connectionIds = new Map();
  let port;

  const server = createHttpsServer({ key: readFileSync(keyFile), cert: readFileSync(certFile) }, (request, response) => {
    const send = (status, body) => {
      response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      response.end(body === undefined ? undefined : JSON.stringify(body));
    };
    const slug = (request.headers.host ?? '').split('.')[0];
    const space = activeSpaces.find((candidate) => candidate.slug === slug);
    const { pathname } = new URL(request.url, 'https://espace.invalid');
    const route = `${request.method} ${pathname}`;
    if (!space) return send(404, { error: 'not_found' });
    if (!publicPaths.includes(pathname) && request.headers.authorization !== `Bearer ${secretMap.get(slug)}`) {
      return send(401, { error: 'unauthorized' });
    }
    let body = '';
    request.on('data', (chunk) => { body += chunk; });
    request.on('end', () => {
      const store = tenantState[slug];
      const origin = `https://${slug}.localhost:${port}`;
      const ctx = { slug, space, store, method: request.method, pathname, route, body, send, orionOrigin: aiServiceOrigin, origin, connectionIds, request };

      // Static/replaceable route override (`METHOD /path @slug` takes priority over `METHOD /path`).
      const replaced = answers[`${route} @${slug}`] ?? answers[route];
      if (replaced !== undefined) {
        if (typeof replaced === 'function') return void replaced(ctx);
        return send(replaced.status, replaced.body);
      }

      // Optional dynamic intercept callback: returning true (or a Promise) suppresses the default handler.
      if (handleTenant) {
        const handled = handleTenant(ctx);
        if (handled === true || (handled && typeof handled.then === 'function')) return;
        if (response.writableEnded) return;
      }

      // Default inference connection push: echoes applied state without leaking the key.
      const connectionPush = /^PUT \/api\/inference\/connections\/([^/]+)$/.exec(route);
      if (connectionPush) {
        const parsed = JSON.parse(body);
        store.connections ??= {};
        store.connections[connectionPush[1]] = parsed;
        if (store.pushedKeys) (store.pushedKeys[connectionPush[1]] ??= []).push(parsed.key);
        return send(200, { id: connectionPush[1], label: parsed.label, endpoint: parsed.endpoint });
      }

      // Default inference route push: supports optimistic concurrency via `expectedRevision` and approval metadata.
      const routePush = /^PUT \/api\/inference\/routes\/([^/]+)$/.exec(route);
      if (routePush) {
        const parsed = JSON.parse(body);
        store.routes ??= [];
        const existing = store.routes.find((candidate) => candidate.id === routePush[1]);
        if (parsed.expectedRevision !== undefined && (!existing || existing.revision !== parsed.expectedRevision)) {
          return send(409, { error: 'revision_conflict' });
        }
        store.revisionCount = (store.revisionCount ?? 0) + 1;
        const applied = {
          id: routePush[1],
          connectionId: parsed.connectionId,
          model: parsed.model,
          usage: parsed.usage,
          name: parsed.name,
          inputCreditsPerMillion: parsed.inputCreditsPerMillion,
          outputCreditsPerMillion: parsed.outputCreditsPerMillion,
          ...(parsed.contextWindow !== undefined ? { contextWindow: parsed.contextWindow } : {}),
          ...(parsed.maxOutputTokens !== undefined ? { maxOutputTokens: parsed.maxOutputTokens } : {}),
          revision: `rev-${store.revisionCount}`,
          ...(parsed.approve && parsed.approvedBy ? { approvedBy: parsed.approvedBy, approvedAt: new Date().toISOString() } : {}),
          createdAt: existing?.createdAt ?? new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        store.routes = [...store.routes.filter((candidate) => candidate.id !== applied.id), applied];
        return send(200, applied);
      }

      if (route === 'PUT /api/inference/chat-catalogue') {
        store.chat = JSON.parse(body);
        return send(200, store.chat);
      }

      switch (route) {
        case 'GET /api/inference/routes':
          return send(200, { routes: store.routes ?? [] });
        case 'GET /api/inference/chat-catalogue':
          return send(200, store.chat ?? { descriptions: {}, fallbackOrder: [] });
        default:
          return send(404, { error: 'not_found' });
      }
    });
  });

  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  ({ port } = server.address());

  const connections = Object.fromEntries(spaces.map((space) => {
    if (space.suivi === 'Échec du déploiement') return [space.slug, 'échec'];
    if (space.suivi === 'Déploiement en cours') return [space.slug, 'attente'];
    if ((space.status ?? 'ready') !== 'ready') return [space.slug, 'échec'];
    return [space.slug, { origin: `https://${space.slug}.localhost:${port}`, provisionSecret: secretMap.get(space.slug) }];
  }));

  return {
    certificate: certFile,
    port,
    connections,
    tenantState,
    answer(replacing = {}) { answers = replacing; },
    mapConnections(ids) { connectionIds = ids; },
    close: () => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }),
  };
}

// Starts a synthetic HTTP OpenAI-compatible AI service (`/v1/models`).
// Accepts either a raw `(request, response)` handler or `{ models }`.
export async function serveAiService(config = {}) {
  const handler = typeof config === 'function' ? config : (request, response) => {
    request.resume();
    request.on('end', () => {
      if (request.method !== 'GET' || request.url !== '/v1/models') {
        response.writeHead(404, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ error: 'not_found' }));
        return;
      }
      const data = typeof config.models === 'function' ? config.models(request) : (config.models ?? [{ id: 'atlas-v2', owned_by: 'orion' }]);
      if (data === null) {
        response.writeHead(401, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ error: 'unauthorized' }));
        return;
      }
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ object: 'list', data }));
    });
  };
  const server = createHttpServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  return {
    origin,
    close: () => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }),
  };
}

// Signs into a running console via `POST /api/login` and returns `{ cookie, session }` (Playwright storageState shape).
async function loginViaApi(origin, email, password) {
  const signedIn = await fetch(`${origin}/api/login`, {
    method: 'POST',
    headers: { Origin: origin },
    body: new URLSearchParams({ email, password }),
    signal: AbortSignal.timeout(requestTimeout),
  });
  const cookie = signedIn.headers.get('set-cookie')?.split(';')[0];
  if (signedIn.status !== 204 || !cookie) {
    throw Error(`le fournisseur fictif n’a pas pu se connecter (POST /api/login : HTTP ${signedIn.status}).`);
  }
  const split = cookie.indexOf('=');
  const session = {
    cookies: [{
      name: cookie.slice(0, split),
      value: cookie.slice(split + 1),
      domain: '127.0.0.1',
      path: '/',
      expires: -1,
      httpOnly: true,
      secure: false,
      sameSite: 'Strict',
    }],
    origins: [],
  };
  return { cookie, session };
}

// Signs into a running console through the Playwright login form.
async function signInPage(page, origin, email, password) {
  await page.goto(origin);
  await page.getByLabel('Adresse e-mail', { exact: true }).fill(email);
  await page.getByRole('button', { name: 'Continuer', exact: true }).click();
  await page.getByLabel('Mot de passe', { exact: true }).fill(password);
  await page.getByLabel('Mot de passe', { exact: true }).press('Enter');
  await page.waitForURL(`${origin}/`);
}

// Starts one console process from `apps/provider/server.mjs` with its own clean environment and state
// directory, waits for the IPC `{ type: 'gaia-provider-ready' }` handshake, signs in via `/api/login`,
// and tears down the entire process group on `stop()`.
async function startConsole(directory, {
  command,
  certificate,
  resolution,
  signal,
  nodeEnv = 'production',
  email = defaultFournisseurEmail,
  stateDir = join(directory, 'etat'),
  aiServiceOrigin,
  extraEnv = {},
  login = true,
}, reuse) {
  const port = reuse?.port ?? await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const password = reuse?.password ?? randomBytes(24).toString('base64url');
  const env = {
    ...cleanEnv(),
    NODE_ENV: nodeEnv,
    NEXT_TELEMETRY_DISABLED: '1',
    PORT: String(port),
    GAIA_PROVIDER_HOST: '127.0.0.1',
    GAIA_PROVIDER_ORIGIN: origin,
    GAIA_PROVIDER_EMAIL: email,
    GAIA_PROVIDER_PASSWORD: password,
    GAIA_PROVIDER_STATE_DIR: stateDir,
    GAIA_PROVIDER_STATE_KEY: reuse?.stateKey ?? randomBytes(32).toString('hex'),
    GAIA_TENANT_ORIGIN_SUFFIX: 'localhost',
    GAIA_PROVISION_COMMAND: command,
    ...(certificate ? { NODE_EXTRA_CA_CERTS: certificate } : {}),
    ...(aiServiceOrigin ? { GAIA_AI_SERVICE_TEST_ORIGINS: aiServiceOrigin } : {}),
    ...extraEnv,
  };
  const child = spawn(process.execPath, ['--import', resolution, 'server.mjs'], {
    cwd: consoleDirectory,
    env,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  let log = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => { log = `${log}${chunk}`.slice(-8192); });
  const exited = once(child, 'exit');
  const ended = () => child.exitCode !== null || child.signalCode !== null;

  // The console and the deployments it waits for, which it starts in its own process group: the group is
  // stopped even when the console has exited, as a deployment it started may still run.
  async function stop() {
    const signalGroup = (name) => {
      try { process.kill(-child.pid, name); }
      catch (error) { if (error.code !== 'ESRCH') throw error; }
    };
    signalGroup('SIGTERM');
    const timer = setTimeout(() => signalGroup('SIGKILL'), 5_000);
    if (!ended()) await exited;
    clearTimeout(timer);
    signalGroup('SIGKILL');
  }

  try {
    await new Promise((resolve, reject) => {
      let settled = false;
      const finish = (fn) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        signal?.removeEventListener('abort', onAbort);
        child.off('message', onMessage);
        child.off('exit', onExit);
        fn();
      };
      const onMessage = (message) => {
        if (message?.type === 'gaia-provider-ready') finish(resolve);
      };
      const onExit = (code, sig) => finish(() => reject(Error(`la console s’est arrêtée au démarrage (${code ?? sig}) :\n${log.trim()}`)));
      const onAbort = () => finish(() => reject(signal.reason ?? Error('démarrage interrompu')));
      const timeout = setTimeout(() => finish(() => reject(Error(`la console ne répond pas après 60 s :\n${log.trim()}`))), 60_000);
      child.on('message', onMessage);
      child.on('exit', onExit);
      signal?.addEventListener('abort', onAbort, { once: true });
      if (signal?.aborted) onAbort();
      else if (ended()) onExit(child.exitCode, child.signalCode);
    });

    const auth = login ? await loginViaApi(origin, email, password) : { cookie: null, session: null };
    return {
      origin,
      email,
      password,
      port,
      stateDir,
      stateKey: env.GAIA_PROVIDER_STATE_KEY,
      env,
      cookie: auth.cookie,
      session: auth.session,
      stop,
      log: () => log,
    };
  } catch (error) {
    await stop();
    throw error;
  }
}

// Seeds workspaces into `provider.sqlite` using the provider's real schema initialization.
async function seedWorkspaceRows({ stateDir, env, spaces, tenantPort }) {
  await run(process.execPath, ['--input-type=module', '-e', `
    import { openWorkspaces } from './apps/provider/src/workspaces.ts';
    openWorkspaces();
  `], { cwd: checkout, env });
  const db = new DatabaseSync(join(stateDir, 'provider.sqlite'));
  try {
    const insert = db.prepare('INSERT INTO workspace (slug, name, origin, status) VALUES (?, ?, ?, ?)');
    for (const { slug, name, status = 'ready' } of spaces) {
      insert.run(slug, name, status === 'ready' && tenantPort ? `https://${slug}.localhost:${tenantPort}` : null, status);
    }
  } finally {
    db.close();
  }
}

/**
 * Runs `use(harness)` with an isolated provider console, optional synthetic HTTP AI service (`/v1/models`),
 * optional synthetic HTTPS tenant server (`<slug>.localhost`), optional SQLite seeding, and optional
 * Playwright browser session. All processes, sockets, and temporary directories are torn down in LIFO order
 * via `withDisposableRun` (including on SIGINT/SIGTERM).
 *
 * When `rethrow` is true (recommended inside `node:test`), errors thrown by `use` are rethrown after cleanup.
 */
export async function withDisposableConsole(options, use) {
  const {
    prefix = 'gaia-console-',
    email = defaultFournisseurEmail,
    password = randomBytes(24).toString('hex'),
    stateKey = randomBytes(32).toString('hex'),
    nodeEnv = 'test',
    provisionSecret,
    provisionCommand: customProvisionCommand,
    spaces = [],
    seedSpaces = spaces.length > 0,
    seed,
    aiService,
    createStore,
    routes,
    handleTenant,
    browser: browserOption = false,
    autoSignIn = Boolean(browserOption),
    restoresPages = false,
    extraEnv = {},
    rethrow = false,
  } = options;

  let thrown;
  let result;

  await withDisposableRun(async ({ work, signal, stage, onCleanup }) => {
    try {
      const stateDir = join(work, 'etat');
      mkdirSync(stateDir, { recursive: true, mode: 0o700 });

      stage('service IA fictif');
      const ai = aiService ? await serveAiService(aiService) : null;
      if (ai) onCleanup('service IA fictif', ai.close);

      stage('espaces fictifs');
      const tenants = spaces.length
        ? await serveTenants({
          directory: work,
          spaces,
          secrets: provisionSecret,
          createStore,
          routes,
          handleTenant,
          aiServiceOrigin: ai?.origin,
        })
        : null;
      if (tenants) onCleanup('espaces fictifs', tenants.close);

      const command = customProvisionCommand ?? (() => {
        const file = join(work, 'provision.mjs');
        writeFileSync(file, provisionCommand(tenants?.connections ?? {}), { mode: 0o700 });
        return file;
      })();
      const resolution = writeLocalhostHook(work);
      const port = await freePort();
      const origin = `http://127.0.0.1:${port}`;
      const baseEnv = {
        ...cleanEnv(),
        NODE_ENV: nodeEnv,
        NEXT_TELEMETRY_DISABLED: '1',
        PORT: String(port),
        GAIA_PROVIDER_HOST: '127.0.0.1',
        GAIA_PROVIDER_ORIGIN: origin,
        GAIA_PROVIDER_EMAIL: email,
        GAIA_PROVIDER_PASSWORD: password,
        GAIA_PROVIDER_STATE_DIR: stateDir,
        GAIA_PROVIDER_STATE_KEY: stateKey,
        GAIA_TENANT_ORIGIN_SUFFIX: 'localhost',
        GAIA_PROVISION_COMMAND: command,
        ...(tenants?.certificate ? { NODE_EXTRA_CA_CERTS: tenants.certificate } : {}),
        ...(ai?.origin ? { GAIA_AI_SERVICE_TEST_ORIGINS: ai.origin } : {}),
        ...extraEnv,
      };

      if (seedSpaces || seed) {
        stage('initialisation SQLite');
        if (seedSpaces && spaces.length) {
          await seedWorkspaceRows({ stateDir, env: baseEnv, spaces, tenantPort: tenants?.port });
        }
        if (seed) {
          await seed({
            directory: work,
            stateDir,
            env: baseEnv,
            tenantPort: tenants?.port,
            aiServiceOrigin: ai?.origin,
            orionOrigin: ai?.origin,
            tenantState: tenants?.tenantState ?? {},
            checkout,
          });
        }
      }

      stage('démarrage de la console fournisseur');
      const instance = await startConsole(work, {
        command,
        certificate: tenants?.certificate,
        resolution,
        signal,
        nodeEnv,
        email,
        stateDir,
        aiServiceOrigin: ai?.origin,
        extraEnv,
      }, { port, password, stateKey });
      onCleanup('console fournisseur', instance.stop);

      let browser;
      let page;
      if (browserOption) {
        stage('démarrage du navigateur');
        const { chromium } = await import('playwright');
        const launchOptions = restoresPages || browserOption?.restoresPages
          ? { channel: 'chromium', ignoreDefaultArgs: ['--disable-back-forward-cache'] }
          : {};
        browser = await chromium.launch(launchOptions);
        onCleanup('navigateur', () => browser.close());
        const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
        page = await context.newPage();
      }

      const signIn = async (targetPage = page) => {
        if (!targetPage) throw Error('Aucun navigateur Playwright démarré pour signIn().');
        await signInPage(targetPage, instance.origin, email, password);
      };
      if (browserOption && autoSignIn) {
        stage('connexion fournisseur');
        await signIn(page);
      }

      stage('exécution');
      result = await use({
        directory: work,
        stateDir,
        origin: instance.origin,
        port: instance.port,
        email,
        password,
        cookie: instance.cookie,
        session: instance.session,
        log: instance.log,
        aiServiceOrigin: ai?.origin,
        orionOrigin: ai?.origin,
        tenantPort: tenants?.port,
        tenantState: tenants?.tenantState ?? {},
        answer: (replacing) => tenants?.answer(replacing),
        browser,
        page,
        signIn,
      });
      return result;
    } catch (error) {
      thrown = error;
      throw error;
    }
  }, { prefix, initialStage: 'démarrage de la console fournisseur' });

  if (thrown && rethrow) throw thrown;
  return result;
}

// --- Rendered design check support (`scripts/check-design-screen.mjs`) ---

// Calls an interface of the console with the fournisseur's session and the form's protection, as its pages do.
async function post(instance, path, fields) {
  const page = await fetch(`${instance.origin}/`, { headers: { Cookie: instance.cookie }, signal: AbortSignal.timeout(requestTimeout) });
  const csrf = /name="csrf" value="([0-9a-f]+)"/.exec(await page.text())?.[1];
  if (!csrf) throw Error('la console n’a pas donné de jeton de formulaire.');
  const response = await fetch(`${instance.origin}${path}`, {
    method: 'POST', headers: { Origin: instance.origin, Cookie: instance.cookie, Accept: 'application/json' },
    body: new URLSearchParams({ csrf, ...fields }), signal: AbortSignal.timeout(requestTimeout),
  });
  if (response.status < 200 || response.status > 299) throw Error(`la console a refusé POST ${path} (HTTP ${response.status}).`);
  return response.headers.get('content-type')?.includes('application/json') ? response.json() : null;
}

// Waits until the list of the console shows each espace with this follow-up.
async function followed(instance, expected) {
  const deadline = Date.now() + 30_000;
  let missing;
  for (;;) {
    const list = await fetch(`${instance.origin}/`, { headers: { Cookie: instance.cookie }, signal: AbortSignal.timeout(requestTimeout) });
    const html = await list.text();
    const rowOf = (slug) => {
      const start = html.indexOf(`id="espace-${slug}"`);
      const end = html.indexOf('</tr>', start);
      return start < 0 || end < 0 ? '' : html.slice(start, end);
    };
    missing = Object.entries(expected).filter(([slug, suivi]) => !rowOf(slug).includes(suivi));
    if (!missing.length) return;
    if (Date.now() > deadline) break;
    await delay(250);
  }
  throw Error(`la console n’a pas atteint le suivi attendu : ${missing.map(([slug, suivi]) => `${slug} « ${suivi} »`).join(', ')}.`);
}

// Fills the inventory of a console through its normal interfaces.
async function prepareInventory(instance, inventaire = fournisseur.inventaire) {
  if (!inventaire.length) return;
  const created = {};
  for (const espace of inventaire) {
    await post(instance, '/api/workspaces', {
      slug: espace.slug, name: espace.nom, color: gaiaParDefaut.couleurPrimaire,
      email: fournisseur.premierAdministrateur(espace),
    });
    created[espace.slug] = ['Invitation transmise', 'Renouvellement refusé'].includes(espace.suivi) ? 'Invitation prête' : espace.suivi;
  }
  await followed(instance, created);
  for (const espace of inventaire) {
    const invitation = `/api/workspaces/${espace.slug}/invitation`;
    if (espace.suivi === 'Invitation transmise') {
      const { receipt } = await post(instance, `${invitation}/handoff`, {});
      await post(instance, `${invitation}/acknowledge`, { receipt });
    }
    if (espace.suivi === 'Renouvellement refusé') await post(instance, `${invitation}/reissue`, {});
  }
  await followed(instance, Object.fromEntries(inventaire.map(({ slug, suivi }) => [slug, suivi])));
}

// Fills the common registry of AI services of a console through its normal interfaces.
async function prepareRegistry(instance) {
  const ids = new Map();
  for (const service of fournisseur.registreServices) {
    const declared = await post(instance, '/api/ai-services', { label: service.label, endpoint: service.endpoint });
    ids.set(service.id, declared.id);
    for (const connection of service.connections) {
      const recorded = await post(instance, `/api/ai-services/${declared.id}/connections`, { label: connection.label, key: `cle-fictive-${connection.id}` });
      ids.set(connection.id, recorded.id);
    }
  }
  return ids;
}

// Seeds the models each connection pre-registered into the registry state while the console is stopped.
function seedRegisteredModels(stateDirectory, ids) {
  const database = new DatabaseSync(join(stateDirectory, 'ai-services.sqlite'));
  const insert = database.prepare(`INSERT INTO ai_model (id, connection_id, service_id, model_id, owned_by, capabilities, context_window, max_output_tokens,
    prices, available, missing_since, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  for (const entry of fournisseur.registreModeles) {
    for (const model of entry.models) {
      insert.run(model.id, ids.get(entry.connectionId), ids.get(entry.serviceId), model.modelId, model.ownedBy,
        JSON.stringify(model.capabilities), model.contextWindow, model.maxOutputTokens, JSON.stringify(model.prices),
        model.available ? 1 : 0, model.missingSince, model.createdAt);
    }
  }
  database.close();
}

// Seeds the mirror of the assignments each fictitious espace holds while the console is stopped.
function seedAssignmentMirror(stateDirectory, ids) {
  const database = new DatabaseSync(join(stateDirectory, 'ai-services.sqlite'));
  const insert = database.prepare('INSERT INTO inference_assignment (slug, workspace_name, route_id, connection_id, model, usage) VALUES (?, ?, ?, ?, ?, ?)');
  for (const espace of fournisseur.inventaire) {
    for (const route of fournisseur.affectationsDe(espace.slug)) {
      insert.run(espace.slug, espace.nom, route.id, ids.get(route.connectionId), route.model, route.usage);
    }
  }
  database.close();
}

function handleDesignCheckTenant({ space, slug, route, body, send, origin, connectionIds }) {
  // The console pushes a connection then an AI route (ticket #212): answer the applied state without the key.
  const connectionPush = /^PUT \/api\/inference\/connections\/(.+)$/.exec(route);
  if (connectionPush) {
    send(200, fournisseur.reponseConnexionPoussee(connectionPush[1], JSON.parse(body)));
    return true;
  }
  const routePush = /^PUT \/api\/inference\/routes\/(.+)$/.exec(route);
  if (routePush) {
    send(200, fournisseur.reponseRoutePoussee({ id: routePush[1], ...JSON.parse(body) }));
    return true;
  }
  if (route === 'PUT /api/inference/chat-catalogue') {
    send(200, JSON.parse(body));
    return true;
  }
  switch (route) {
    case 'POST /api/provision':
      if (space.suivi === 'Invitation non confirmée') send(503, { error: 'unavailable' });
      else {
        send(200, {
          invitationUrl: `${origin}/invitation#token=${randomBytes(32).toString('base64url')}`,
          expiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
        });
      }
      return true;
    case 'POST /api/invitations/first/reissue':
      send(409, { error: 'invitation_reissue_conflict' });
      return true;
    case 'GET /api/branding':
      send(200, fournisseur.branding(space));
      return true;
    case 'GET /api/credits/provider':
      send(200, fournisseur.credits);
      return true;
    case 'GET /api/auth/google/setting':
      send(200, fournisseur.connexionGoogle);
      return true;
    case 'GET /api/google-tools/capabilities':
      send(200, fournisseur.outilsGoogle);
      return true;
    case 'PUT /api/google-tools/capabilities': {
      const parsed = JSON.parse(body);
      send(200, {
        capabilities: { ...fournisseur.outilsGoogle.capabilities, [parsed.capability]: parsed.enabled },
        revision: parsed.revision + 1,
        aborted: 0,
      });
      return true;
    }
    case 'GET /api/feedback/setting':
      send(200, fournisseur.recueilAvis);
      return true;
    case 'GET /api/feedback/provider':
      send(200, fournisseur.avisDe(slug));
      return true;
    case 'GET /api/inference/routes':
      send(200, {
        routes: fournisseur.affectationsDe(slug).map((item) => ({
          ...item,
          connectionId: connectionIds.get(item.connectionId) ?? item.connectionId,
        })),
      });
      return true;
    case 'GET /api/inference/chat-catalogue':
      send(200, fournisseur.reglagesChat);
      return true;
    default:
      return false;
  }
}

// Builds the console of this checkout, starts it twice from that build, one with the inventory of
// console.mjs and one without any espace (`vide`), and returns both, with what lets a state replace the
// answers of the fictitious espaces (`espaces.answer`).
export async function startDisposableConsoles({ work, signal, stage, onCleanup }) {
  const directory = join(work, 'console');
  mkdirSync(directory, { recursive: true, mode: 0o700 });

  stage('console fournisseur : construction');
  await run('pnpm', ['--filter', '@gaia/provider', 'build'], { cwd: checkout, env: { ...cleanEnv(), NEXT_TELEMETRY_DISABLED: '1' }, signal });

  stage('console fournisseur : espaces fictifs');
  const espaces = await serveTenants({
    directory,
    spaces: fournisseur.inventaire,
    handleTenant: handleDesignCheckTenant,
    commonName: 'espaces-fictifs.localhost',
  });
  onCleanup('espaces fictifs de la console', espaces.close);
  const command = join(directory, 'provision.mjs');
  writeFileSync(command, provisionCommand(espaces.connections), { mode: 0o700 });
  const resolution = writeLocalhostHook(directory);

  stage('console fournisseur : démarrage');
  const consoleOptions = {
    command,
    certificate: espaces.certificate,
    resolution,
    signal,
    nodeEnv: 'production',
    extraEnv: {
      // A Google login configured at the fournisseur, as in production, with fictitious identifiers: the console
      // asks Google nothing until someone signs in with it, which no state does.
      GOOGLE_LOGIN_CLIENT_ID: 'gaia-design-fictif.apps.googleusercontent.com',
      GOOGLE_LOGIN_CLIENT_SECRET: randomBytes(24).toString('base64url'),
      GOOGLE_TOOLS_CLIENT_ID: 'gaia-tools-design-fictif.apps.googleusercontent.com',
      GOOGLE_TOOLS_CLIENT_SECRET: randomBytes(24).toString('base64url'),
    },
  };
  let remplie = await startConsole(join(directory, 'remplie'), consoleOptions);
  onCleanup('console fournisseur', () => remplie?.stop());
  const vide = await startConsole(join(directory, 'vide'), consoleOptions);
  onCleanup('console fournisseur sans espace', vide.stop);

  // Workspaces still deploying on shutdown are turned into deployment_uncertain on startup: create them
  // after the stop/seed/restart cycle so their status stays « Déploiement en cours ».
  const settled = fournisseur.inventaire.filter(({ suivi }) => suivi !== 'Déploiement en cours');
  const inProgress = fournisseur.inventaire.filter(({ suivi }) => suivi === 'Déploiement en cours');

  stage('console fournisseur : inventaire');
  await prepareInventory(remplie, settled);
  stage('console fournisseur : registre des services IA');
  const registryIds = await prepareRegistry(remplie);
  espaces.mapConnections(registryIds);
  const reuse = { port: remplie.port, password: remplie.password, stateKey: remplie.stateKey };
  await remplie.stop();
  remplie = null;
  seedRegisteredModels(join(directory, 'remplie', 'etat'), registryIds);
  seedAssignmentMirror(join(directory, 'remplie', 'etat'), registryIds);
  remplie = await startConsole(join(directory, 'remplie'), consoleOptions, reuse);
  await prepareInventory(remplie, inProgress);
  await followed(remplie, Object.fromEntries(fournisseur.inventaire.map(({ slug, suivi }) => [slug, suivi])));
  return { remplie, vide, espaces };
}

export { withDisposableRun } from './disposable-run.mjs';
