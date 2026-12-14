// The console fournisseur of this checkout, started with a disposable state for the rendered design check:
// built once, then run from its production build with a fictitious fournisseur, in a private directory,
// behind which the fictitious espaces d'entreprise of check-design/console.mjs are served by this process,
// on this machine. Nothing it starts outlives the check: `onCleanup` stops it.
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { createServer as createProbe } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { DatabaseSync } from 'node:sqlite';
import { gaiaParDefaut } from './check-design/apparences.mjs';
import * as fournisseur from './check-design/console.mjs';

const checkout = fileURLToPath(new URL('../', import.meta.url));
const consoleDirectory = join(checkout, 'apps/provider');

// The fictitious fournisseur: an address and a password the console accepts (24 characters at least).
const fournisseurEmail = 'exploitation@example.test';

// The environment of what the console starts, without the development inventory, product secrets or OAuth
// configuration of this machine.
const cleanEnv = () => Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  !/^(GAIA_|COMPOSE_|GOOGLE_LOGIN_|POSTGRES_PASSWORD$|BETTER_AUTH_SECRET$|PROVISION_SECRET$|PUBLIC_ORIGIN$|TENANT_HOST$|NODE_EXTRA_CA_CERTS$|NODE_OPTIONS$)/.test(key)));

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

// The fictitious espaces, served over HTTPS at https://<slug>.localhost:<port>, with a certificate made for
// them that only the console trusts. Each answers its provisioning interfaces as console.mjs describes it;
// `answer(answers)` replaces some of its answers, for the time of one state (« METHOD /path »: an answered
// response of answers.mjs; « METHOD /path @slug » for one espace only), and `answer()` restores them.
async function serveEspaces(directory) {
  const names = fournisseur.inventaire.map(({ slug }) => `DNS:${slug}.localhost`).join(',');
  const key = join(directory, 'espaces.key');
  const certificate = join(directory, 'espaces.crt');
  await run('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=espaces-fictifs.localhost',
    '-addext', `subjectAltName=${names}`, '-keyout', key, '-out', certificate]);
  const secrets = new Map(fournisseur.inventaire.map(({ slug }) => [slug, randomBytes(24).toString('base64url')]));
  let answers = {};
  let connectionIds = new Map();
  let port;
  const server = createServer({ key: readFileSync(key), cert: readFileSync(certificate) }, (request, response) => {
    const send = (status, body) => {
      response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      response.end(body === undefined ? undefined : JSON.stringify(body));
    };
    const slug = (request.headers.host ?? '').split('.')[0];
    const espace = fournisseur.inventaire.find((candidate) => candidate.slug === slug);
    const { pathname } = new URL(request.url, 'https://espace.invalid');
    const route = `${request.method} ${pathname}`;
    if (!espace) return send(404, { error: 'not_found' });
    if (pathname !== '/api/branding' && request.headers.authorization !== `Bearer ${secrets.get(slug)}`) return send(401, { error: 'unauthorized' });
    // The request is read whole before the espace answers.
    let text = '';
    request.on('data', (chunk) => { text += chunk; });
    request.on('end', () => {
      // An answer replaced for every espace, or for this one only (« METHOD /path @slug »).
      const replaced = answers[`${route} @${slug}`] ?? answers[route];
      if (replaced) return send(replaced.status, replaced.body);
      // The console pushes a connection then an AI route (ticket #212): the instance answers the applied
      // state, without the key it was given.
      const connectionPush = /^PUT \/api\/inference\/connections\/(.+)$/.exec(route);
      if (connectionPush) {
        const body = JSON.parse(text);
        return send(200, fournisseur.reponseConnexionPoussee(connectionPush[1], body));
      }
      const routePush = /^PUT \/api\/inference\/routes\/(.+)$/.exec(route);
      if (routePush) {
        const body = JSON.parse(text);
        return send(200, fournisseur.reponseRoutePoussee({ id: routePush[1], ...body }));
      }
      // The conversational settings of the chat assignments (ticket #213): the instance answers the applied
      // state, exactly what it was given.
      if (route === 'PUT /api/inference/chat-catalogue') {
        return send(200, JSON.parse(text));
      }
      const origin = `https://${slug}.localhost:${port}`;
      switch (route) {
        case 'POST /api/provision':
          if (espace.suivi === 'Invitation non confirmée') return send(503, { error: 'unavailable' });
          return send(200, {
            invitationUrl: `${origin}/invitation#token=${randomBytes(32).toString('base64url')}`,
            expiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
          });
        case 'POST /api/invitations/first/reissue': return send(409, { error: 'invitation_reissue_conflict' });
        case 'GET /api/branding': return send(200, fournisseur.branding(espace));
        case 'GET /api/credits/provider': return send(200, fournisseur.credits);
        case 'GET /api/models/catalogue': return send(200, fournisseur.catalogue);
        case 'GET /api/auth/google/setting': return send(200, fournisseur.connexionGoogle);
        case 'GET /api/feedback/setting': return send(200, fournisseur.recueilAvis);
        case 'GET /api/feedback/provider': return send(200, fournisseur.avisDe(slug));
        case 'GET /api/inference/routes':
          return send(200, {
            routes: fournisseur.affectationsDe(slug).map((item) => ({
              ...item,
              connectionId: connectionIds.get(item.connectionId) ?? item.connectionId,
            })),
          });
        case 'GET /api/inference/chat-catalogue': return send(200, fournisseur.reglagesChat);
        default: return send(404, { error: 'not_found' });
      }
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  ({ port } = server.address());
  const connections = Object.fromEntries(fournisseur.inventaire.map(({ slug, suivi }) => [slug,
    suivi === 'Échec du déploiement' ? 'échec' : suivi === 'Déploiement en cours' ? 'attente'
      : { origin: `https://${slug}.localhost:${port}`, provisionSecret: secrets.get(slug) }]));
  return {
    certificate,
    connections,
    answer(replacing = {}) { answers = replacing; },
    mapConnections(ids) { connectionIds = ids; },
    close: () => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }),
  };
}

// One console, started from the production build with its own empty state, and the fournisseur signed in:
// its origin, the browser session of the fournisseur (a Playwright storage state), and what calls its
// interfaces with that session. Stops it with `stop()`.
async function startConsole(directory, { command, certificate, resolution, signal }, reuse) {
  const port = reuse?.port ?? await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const password = reuse?.password ?? randomBytes(24).toString('base64url');
  const env = {
    ...cleanEnv(), NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1', PORT: String(port), GAIA_PROVIDER_HOST: '127.0.0.1',
    GAIA_PROVIDER_ORIGIN: origin, GAIA_PROVIDER_EMAIL: fournisseurEmail, GAIA_PROVIDER_PASSWORD: password,
    GAIA_PROVIDER_STATE_DIR: join(directory, 'etat'), GAIA_PROVIDER_STATE_KEY: reuse?.stateKey ?? randomBytes(32).toString('hex'),
    GAIA_TENANT_ORIGIN_SUFFIX: 'localhost', GAIA_PROVISION_COMMAND: command, NODE_EXTRA_CA_CERTS: certificate,
    // A Google login configured at the fournisseur, as in production, with fictitious identifiers: the console
    // asks Google nothing until someone signs in with it, which no state does.
    GOOGLE_LOGIN_CLIENT_ID: 'gaia-design-fictif.apps.googleusercontent.com', GOOGLE_LOGIN_CLIENT_SECRET: randomBytes(24).toString('base64url'),
  };
  const child = spawn(process.execPath, ['--import', resolution, 'server.mjs'], {
    cwd: consoleDirectory, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => { log = `${log}${chunk}`.slice(-8192); });
  const exited = once(child, 'exit');
  // The console and the deployments it waits for, which it starts in its own process group: the group is
  // stopped even when the console has exited, as a deployment it started may still run.
  const ended = () => child.exitCode !== null || child.signalCode !== null;
  async function stop() {
    const signalGroup = (name) => { try { process.kill(-child.pid, name); } catch (error) { if (error.code !== 'ESRCH') throw error; } };
    signalGroup('SIGTERM');
    const timer = setTimeout(() => signalGroup('SIGKILL'), 5_000);
    if (!ended()) await exited;
    clearTimeout(timer);
    // What remains of the group once the console has gone.
    signalGroup('SIGKILL');
  }
  try {
    const deadline = Date.now() + 60_000;
    for (;;) {
      signal.throwIfAborted();
      if (ended()) throw Error(`la console s’est arrêtée au démarrage :\n${log.trim()}`);
      if ((await fetch(`${origin}/connexion`, { redirect: 'manual', signal: AbortSignal.timeout(5_000) }).catch(() => null))?.ok) break;
      if (Date.now() > deadline) throw Error(`la console ne répond pas après 60 s :\n${log.trim()}`);
      await delay(200);
    }
    const signedIn = await fetch(`${origin}/api/login`, {
      method: 'POST', headers: { Origin: origin }, body: new URLSearchParams({ email: fournisseurEmail, password }),
      signal: AbortSignal.timeout(requestTimeout),
    });
    const cookie = signedIn.headers.get('set-cookie')?.split(';')[0];
    if (signedIn.status !== 204 || !cookie) throw Error(`le fournisseur fictif n’a pas pu se connecter (POST /api/login : HTTP ${signedIn.status}).`);
    const [name, value] = [cookie.slice(0, cookie.indexOf('=')), cookie.slice(cookie.indexOf('=') + 1)];
    const session = {
      cookies: [{ name, value, domain: '127.0.0.1', path: '/', expires: -1, httpOnly: true, secure: false, sameSite: 'Strict' }],
      origins: [],
    };
    return { origin, session, cookie, stop, log: () => log, port, password, stateKey: env.GAIA_PROVIDER_STATE_KEY };
  } catch (error) {
    await stop();
    throw error;
  }
}

// How long the check waits for one answer of the console.
const requestTimeout = 30_000;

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
    // The row of an espace, from its name to the end of the row.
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

// Fills the inventory of a console through its normal interfaces: each espace is created, and its first
// invitation then shown and confirmed, or renewed, until the list shows the follow-up of console.mjs.
async function prepareInventory(instance, inventaire = fournisseur.inventaire) {
  if (!inventaire.length) return;
  const created = {};
  for (const espace of inventaire) {
    await post(instance, '/api/workspaces', {
      slug: espace.slug, name: espace.nom, logoUrl: '', color: gaiaParDefaut.couleurPrimaire,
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

// Fills the common registry of AI services of a console through its normal interfaces: each service of
// console.mjs is declared by its endpoint, then each of its named inference connections is recorded with a
// fictitious key, which the console never reads back. No discovery is asked here: the endpoints are
// fictitious, and a console runs in production, where no synthetic origin is allowed. Returns the map of
// fictitious ids to the ids the console gave them, so the pre-registered models can be seeded afterwards.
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

// Seeds the models each connection pre-registered into the registry state, while the console is stopped (it
// holds an exclusive lock while it runs), so the « Affectations » selector offers them. What a discovery
// knows is shown by the states of the « Modèles » screen (console-screens.mjs).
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

// Seeds the mirror of the assignments each fictitious espace holds (ticket #215), while the console is
// stopped, so the registry shows the espaces concerned by each connection and each pre-registered model.
function seedAssignmentMirror(stateDirectory, ids) {
  const database = new DatabaseSync(join(stateDirectory, 'provider.sqlite'));
  const insert = database.prepare('INSERT INTO inference_assignment (slug, route_id, connection_id, model, usage) VALUES (?, ?, ?, ?, ?)');
  for (const espace of fournisseur.inventaire) {
    for (const route of fournisseur.affectationsDe(espace.slug)) {
      insert.run(espace.slug, route.id, ids.get(route.connectionId), route.model, route.usage);
    }
  }
  database.close();
}

// Builds the console of this checkout, starts it twice from that build, one with the inventory of
// console.mjs and one without any espace (`vide`), and returns both, with what lets a state replace the
// answers of the fictitious espaces (`espaces.answer`). `stage` names what runs, `onCleanup` takes what
// stops it, and `signal` interrupts the start.
export async function startDisposableConsoles({ work, signal, stage, onCleanup }) {
  const directory = join(work, 'console');
  mkdirSync(directory, { recursive: true, mode: 0o700 });

  stage('console fournisseur : construction');
  await run('pnpm', ['--filter', '@gaia/provider', 'build'], { cwd: checkout, env: { ...cleanEnv(), NEXT_TELEMETRY_DISABLED: '1' }, signal });

  stage('console fournisseur : espaces fictifs');
  const espaces = await serveEspaces(directory);
  onCleanup('espaces fictifs de la console', espaces.close);
  const command = join(directory, 'provision.mjs');
  writeFileSync(command, provisionCommand(espaces.connections), { mode: 0o700 });
  const resolution = join(directory, 'localhost.mjs');
  writeFileSync(resolution, localhostResolution);

  stage('console fournisseur : démarrage');
  const options = { command, certificate: espaces.certificate, resolution, signal };
  let remplie = await startConsole(join(directory, 'remplie'), options);
  onCleanup('console fournisseur', () => remplie?.stop());
  const vide = await startConsole(join(directory, 'vide'), options);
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
  // The registry holds an exclusive lock while the console runs: the pre-registered models are seeded while
  // it is stopped, then it is started again on the same state, port and session.
  const reuse = { port: remplie.port, password: remplie.password, stateKey: remplie.stateKey };
  await remplie.stop();
  remplie = null;
  seedRegisteredModels(join(directory, 'remplie', 'etat'), registryIds);
  seedAssignmentMirror(join(directory, 'remplie', 'etat'), registryIds);
  remplie = await startConsole(join(directory, 'remplie'), options, reuse);
  await prepareInventory(remplie, inProgress);
  await followed(remplie, Object.fromEntries(fournisseur.inventaire.map(({ slug, suivi }) => [slug, suivi])));
  return { remplie, vide, espaces };
}

// Lightweight disposable lifecycle when no Docker espace is started: provides a private work directory,
// abort signal on SIGINT/SIGTERM, failure stage tracking and LIFO cleanup, matching withDisposableTenant's
// exit status contract (1 on error, 130 on SIGINT, 143 on SIGTERM).
export async function withDisposableRun(use, { signals = process } = {}) {
  const work = mkdtempSync(join(tmpdir(), 'gaia-run-'));
  let stage = 'démarrage', signal;
  const closers = [];
  const controller = new AbortController();
  const stop = (name) => { signal ??= name; controller.abort(); };
  signals.on('SIGINT', stop);
  signals.on('SIGTERM', stop);

  try {
    const result = await use({
      work,
      signal: controller.signal,
      stage: (name) => { stage = name; },
      onCleanup: (label, action) => { closers.push([label, action]); },
    });
    if (signal) return;
    return result;
  } catch (error) {
    if (!signal) {
      console.error(`Échec (${stage}) : ${error.message}`);
      process.exitCode = 1;
    }
  } finally {
    let cleanupFailed = false;
    async function cleanup(label, action) {
      try { await action(); }
      catch (error) { cleanupFailed = true; console.error(`Échec (nettoyage ${label}) : ${error.message}`); }
    }
    for (const [label, action] of closers.toReversed()) await cleanup(label, action);
    if (!cleanupFailed) await cleanup('état', () => rmSync(work, { recursive: true, force: true }));
    if (cleanupFailed) {
      console.error(`État conservé pour diagnostic : ${work}`);
      process.exitCode = 1;
    } else if (signal && !process.exitCode) {
      process.exitCode = signal === 'SIGINT' ? 130 : 143;
    }
    signals.off('SIGINT', stop);
    signals.off('SIGTERM', stop);
  }
}
