import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer as createHttpServer, request as httpRequest } from 'node:http';
import { isIP } from 'node:net';
import { basename, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { isGoogleLoginBrokerOrigin } from '../packages/provisioning/src/broker-origin.js';
import { lastLogLine, sessionLog } from './dev-dashboard-log.mjs';
import { dockerObservationFormat, observeContainers, statusSnapshot } from './dev-dashboard-state.mjs';
import { pauseTenants, recoverTenants } from './dev-tenants-lifecycle.mjs';
import { command, saveState, scanReadyTenants, secret, withLocalRootLock } from './provision-common.mjs';

const checkout = fileURLToPath(new URL('../', import.meta.url));
const provisioner = fileURLToPath(new URL('./provision-local.mjs', import.meta.url));

function readyProjects(root, suffix) {
  const { tenants } = scanReadyTenants(root, suffix);
  return new Map(Array.from(tenants, ([slug, state]) => [slug, state.project]));
}

async function runningServices(signal) {
  const services = await command('docker', ['ps', '--filter', 'status=running',
    '--filter', 'label=com.docker.compose.project', '--format',
    '{{.Label "com.docker.compose.project"}} {{.Label "com.docker.compose.service"}}'], { signal });
  return new Set(services.split('\n'));
}

async function allContainers(tenants, signal) {
  const output = await command('docker', ['ps', '--all', '--no-trunc', '--filter',
    'label=com.docker.compose.project', '--format', dockerObservationFormat], { signal });
  return observeContainers(tenants, output);
}

function tenantEnvironment() {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key.startsWith('GAIA_PROVIDER_') || key === 'GAIA_PROVISION_COMMAND' || key === 'PORT'
      || key === 'GOOGLE_LOGIN_CLIENT_ID' || key === 'GOOGLE_LOGIN_CLIENT_SECRET'
      || key === 'GOOGLE_TOOLS_CLIENT_ID' || key === 'GOOGLE_TOOLS_CLIENT_SECRET'
      || key === 'GAIA_DEV_GOOGLE_BROKER_ORIGIN' || key === 'GAIA_DEV_GOOGLE_BROKER_RELAY') {
      delete env[key];
    }
  }
  return env;
}

const allowedBrokerRelayPaths = new Set([
  '/api/google/start',
  '/api/google/redeem',
  '/api/google-tools/start',
  '/api/google-tools/redeem',
  '/api/google-tools/refresh',
]);

/**
 * Starts a narrow HTTP relay on the Docker bridge gateway IP forwarding only
 * server-to-server Google broker POST requests to the local host console.
 */
export async function startDevBrokerRelay(providerOrigin, { bridgeHost, signal } = {}) {
  if (!providerOrigin || !isGoogleLoginBrokerOrigin(providerOrigin)) return null;
  const providerUrl = new URL(providerOrigin);
  if (providerUrl.protocol !== 'http:') return null;
  const targetPort = Number(providerUrl.port || 80);

  if (!bridgeHost) {
    try {
      bridgeHost = (await command('docker', [
        'network', 'inspect', 'bridge', '--format', '{{(index .IPAM.Config 0).Gateway}}',
      ], { signal, privateOutput: true })).trim();
    } catch {
      return null;
    }
  }
  if (!bridgeHost || isIP(bridgeHost) === 0) return null;

  const server = createHttpServer((req, res) => {
    if (req.method !== 'POST' || !allowedBrokerRelayPaths.has(req.url ?? '')) {
      res.writeHead(404).end();
      return;
    }
    const upstream = httpRequest({
      hostname: '127.0.0.1',
      port: targetPort,
      method: 'POST',
      path: req.url,
      headers: { ...req.headers, host: providerUrl.host },
    }, (response) => {
      res.writeHead(response.statusCode ?? 502, response.headers);
      response.pipe(res);
    });
    upstream.on('error', () => {
      if (!res.headersSent) res.writeHead(502).end();
      else res.destroy();
    });
    req.on('aborted', () => upstream.destroy());
    res.on('close', () => {
      if (!res.writableEnded) upstream.destroy();
    });
    req.pipe(upstream);
  });

  try {
    await new Promise((resolveListen, rejectListen) => {
      server.once('error', rejectListen);
      server.listen({ host: bridgeHost, port: 0 }, () => {
        server.off('error', rejectListen);
        resolveListen();
      });
    });
  } catch (error) {
    console.warn(`Relais OAuth local indisponible sur ${bridgeHost} : ${error.message}`);
    server.close();
    return null;
  }

  const address = server.address();
  const hostPart = isIP(bridgeHost) === 6 ? `[${bridgeHost}]` : bridgeHost;
  const origin = `http://${hostPart}:${address.port}`;
  return {
    origin,
    async close() {
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
    },
  };
}

function buildImage(signal, target) {
  return command('docker', ['build', '--quiet', '--network', 'host', ...(target ? ['--target', target] : []),
    '-f', join(checkout, 'infra', 'Dockerfile'), checkout], { signal, timeout: 600_000 });
}

export async function devAll(root, { dashboardDir, tenantSuffix, providerOrigin, signal: parentSignal, onReady, onStopping } = {}) {
  root = resolve(root);
  const worktree = basename(resolve(checkout));
  const controller = new AbortController();
  const { signal } = controller;
  const notify = (message) => process.send?.(message, () => {}); // Dashboard may have exited.
  const workers = new Map();
  const tenantEnv = tenantEnvironment();
  const explicitBrokerOrigin = process.env.GAIA_GOOGLE_LOGIN_BROKER_ORIGIN?.trim() || undefined;
  const effectiveBrokerOrigin = explicitBrokerOrigin
    ?? (providerOrigin && isGoogleLoginBrokerOrigin(providerOrigin) ? providerOrigin : undefined);
  const statusFile = dashboardDir && join(dashboardDir, 'status.json');
  const providerBackendFile = dashboardDir && join(dashboardDir, 'provider-backend.log');
  const providerFrontendFile = dashboardDir && join(dashboardDir, 'provider-frontend.log');
  const appendBackend = providerBackendFile && sessionLog(providerBackendFile);
  const appendFrontend = providerFrontendFile && sessionLog(providerFrontendFile);
  let tenants = new Map();
  let observation;
  const publish = (phase) => {
    if (statusFile) saveState(statusFile, statusSnapshot(phase, tenants, observation));
  };
  let provider;
  let brokerRelay;
  let fallback;
  let image;
  let dockerUnavailable = false;
  let failed = false;
  let providerReady = false;
  let tenantLifecycleStarted = false;

  function launch(binary, args, options, name, kind) {
    const captureProvider = kind === 'provider' && appendBackend;
    const labelStandalone = kind === 'standalone' && dashboardDir;
    const stdio = captureProvider || labelStandalone ? ['ignore', 'pipe', 'pipe'] : ['ignore', 'inherit', 'inherit'];
    // The provider launcher has its own output, a separate Next output pipe and readiness IPC.
    const child = spawn(binary, args, { detached: true, ...options,
      stdio: kind === 'provider' ? [...stdio, 'ipc', ...(captureProvider ? ['pipe'] : [])] : stdio });
    if (captureProvider) {
      const record = (append) => (chunk) => {
        try { append(chunk); }
        catch (error) {
          if (!signal.aborted) console.error(`Impossible d’écrire les journaux de la console : ${error.message}`);
          failed = true;
          stop();
        }
      };
      child.stdout.on('data', record(appendBackend));
      child.stderr.on('data', record(appendBackend));
      child.stdio[4].on('data', record(appendFrontend));
    } else if (labelStandalone) {
      for (const input of [child.stdout, child.stderr]) {
        createInterface({ input }).on('line', (line) => console.log(`[Frontend autonome] ${line}`));
      }
    }
    const job = { child, exited: false, stopping: false };
    job.stop = () => {
      if (job.exited || job.stopping || !child.pid) return;
      job.stopping = true;
      // Tenant and console launchers own their children. Standalone Next runs under pnpm.
      try { process.kill(kind === 'standalone' ? -child.pid : child.pid, 'SIGTERM'); }
      catch (error) { if (error.code !== 'ESRCH') throw error; }
    };
    job.done = once(child, 'close').then(([status, exitSignal]) => {
      if (kind === 'tenant' && status === 75) {
        console.warn(`${worktree} · ${name} utilise déjà le mode développement d’un autre processus.`);
        return;
      }
      if (kind === 'tenant' ? status === 0 : job.stopping) return;
      failed = true;
      const startupError = captureProvider && lastLogLine(providerBackendFile,
        (line) => line === 'Error: database is locked' || line.startsWith('Error: listen EADDRINUSE:'));
      if (startupError === 'Error: database is locked') {
        console.error(`${worktree} · La console fournisseur ne peut pas démarrer : son inventaire SQLite est verrouillé par une autre console.`);
      } else if (startupError) {
        console.error(`${worktree} · ${name} n’a pas pu ouvrir son port : ${startupError}`);
      } else {
        console.error(`${worktree} · ${name} s’est arrêté (${status ?? exitSignal}).`);
      }
      if (kind === 'provider') stop();
    }, (error) => {
      failed = true;
      console.error(`${worktree} · ${name} n’a pas démarré : ${error.message}`);
      if (kind === 'provider') stop();
    }).finally(() => { job.exited = true; });
    return job;
  }

  function stop() {
    if (signal.aborted) return;
    controller.abort();
    onStopping?.();
    notify({ type: 'gaia-dev-stopping' });
    provider?.stop();
    fallback?.stop();
    for (const worker of workers.values()) worker.stop();
  }

  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  // Wire the parent signal before any await so an abort cannot slip between listen and check.
  parentSignal?.addEventListener('abort', stop, { once: true });
  if (parentSignal?.aborted) stop();
  try {
    if (signal.aborted) return;
    if (statusFile) tenants = readyProjects(root, tenantSuffix);
    const tag = `gaia-tenant:dev-${secret(16)}`;
    let baseImage;
    // Hold the provisioner's root lock while the provider starts and the image is
    // prepared. An early provisioning request cannot use an unbuilt image.
    await withLocalRootLock(root, async () => {
      if (signal.aborted) return;
      provider = launch(process.execPath, [join(checkout, 'scripts/console.mjs'), ...(dashboardDir ? ['--split-provider-logs'] : [])], {
        cwd: checkout, env: { ...process.env, GAIA_LOCAL_IMAGE: tag, GAIA_LOCAL_STATE_DIR: root,
          GAIA_TENANT_ORIGIN_SUFFIX: tenantSuffix, GAIA_DEV_WAIT_LOCAL_IMAGE: '1', GAIA_PROVISION_COMMAND: provisioner,
          ...(effectiveBrokerOrigin ? { GAIA_GOOGLE_LOGIN_BROKER_ORIGIN: effectiveBrokerOrigin } : {}) },
      }, 'La console fournisseur', 'provider');
      let resolveReady;
      const readiness = new Promise((done) => { resolveReady = done; });
      provider.child.on('message', (message) => {
        // The console only signals once its SQLite inventory is held and the port is bound.
        if (message?.type !== 'gaia-provider-ready' || providerReady || signal.aborted) return;
        providerReady = true;
        resolveReady();
        onReady?.();
        notify({ type: 'gaia-dev-ready' });
      });
      // A duplicate launch must never touch Docker if its console cannot bind.
      const stopped = new Promise((done) => signal.addEventListener('abort', done, { once: true }));
      const outcome = await Promise.race([
        readiness.then(() => 'ready'),
        provider.done.then(() => 'exited'),
        stopped.then(() => 'stopped'),
      ]);
      if (outcome !== 'ready' || signal.aborted) return;
      if (!explicitBrokerOrigin && effectiveBrokerOrigin?.startsWith('http://')) {
        brokerRelay = await startDevBrokerRelay(effectiveBrokerOrigin, { signal });
      }
      publish('base-image');
      console.log('Préparation de l’image locale des espaces…');
      baseImage = await buildImage(signal);
      if (!/^sha256:[0-9a-f]{64}$/.test(baseImage)) throw new Error('Image locale des espaces introuvable.');
      await command('docker', ['tag', baseImage, tag], { signal });
    });
    if (!baseImage || signal.aborted) return;
    tenantLifecycleStarted = true;
    console.log('Récupération des espaces locaux provisionnés…');
    try {
      const { ready, failures } = await recoverTenants(root, tenantSuffix, signal);
      for (const { slug, origin } of ready) console.log(`${worktree} · ${slug} : espace accessible (${origin})`);
      for (const error of failures) console.error(`${worktree} · ${error.message}`);
      if (signal.aborted && failures.length) failed = true;
    } catch (error) {
      if (signal.aborted) failed = true;
      console.error(`${worktree} · Récupération des espaces locaux impossible : ${error.message}`);
    }
    if (signal.aborted) return;
    while (!signal.aborted) {
      tenants = readyProjects(root, tenantSuffix);
      let running;
      try {
        if (statusFile) {
          observation = tenants.size ? await allContainers(tenants, signal) : new Map();
          running = new Set();
          for (const [key, container] of observation) if (container.state === 'running') running.add(key);
        } else running = tenants.size ? await runningServices(signal) : new Set();
        dockerUnavailable = false;
      } catch (error) {
        if (signal.aborted) break;
        if (!dockerUnavailable) console.error(`${worktree} · Impossible de découvrir les espaces actifs : ${error.message}`);
        dockerUnavailable = true;
        observation = null;
      }
      if (signal.aborted) break;
      publish('watch');

      const activeProject = (project) => ['gateway', 'backend', 'web'].every(service => running.has(`${project} ${service}`));
      const active = running ? [...tenants].filter(([, project]) => activeProject(project)) : [];
      for (const [slug, worker] of workers) {
        const inactive = tenants.get(slug) !== worker.project || (running && (
          !running.has(`${worker.project} gateway`) || (worker.exited && !activeProject(worker.project))));
        if (inactive) worker.stop();
        // Keep the slot after an unexpected exit while the tenant is still running.
        if ((inactive || worker.stopping) && worker.exited) workers.delete(slug);
      }
      // Re-check liveness after building; never start a stopped tenant to enable dev mode.
      const candidates = active.filter(([slug]) => !workers.has(slug));
      if (candidates.length) {
        if (!image) {
          publish('dev-image');
          console.log('Construction de l’image de développement du backend et du web…');
          image = await buildImage(signal, 'tenant-dev');
          continue;
        }
        const env = { ...tenantEnv, GAIA_LOCAL_STATE_DIR: root, GAIA_TENANT_ORIGIN_SUFFIX: tenantSuffix,
          GAIA_DEV_TENANT_IMAGE: image,
          GAIA_DEV_BASE_IMAGE: baseImage, GAIA_DEV_TENANT_SOURCE: checkout, GAIA_DEV_LOGS_OBSERVED: statusFile ? '1' : '0',
          ...(effectiveBrokerOrigin ? { GAIA_DEV_GOOGLE_BROKER_ORIGIN: effectiveBrokerOrigin } : {}),
          ...(brokerRelay ? { GAIA_DEV_GOOGLE_BROKER_RELAY: brokerRelay.origin } : {}) };
        for (const [slug, project] of candidates) {
          const worker = launch(process.execPath, [provisioner, 'dev-tenant', slug], { env }, `L’espace ${slug}`, 'tenant');
          worker.project = project;
          workers.set(slug, worker);
        }
      } else if (tenantEnv.BACKEND_URL && !fallback && !active.length && ![...workers.values()].some((worker) => !worker.exited)) {
        fallback = launch('pnpm', ['--filter', '@gaia/web', 'dev'], {
          cwd: checkout, env: tenantEnv, stdio: ['ignore', 'inherit', 'inherit'],
        }, 'Le serveur Next.js autonome', 'standalone');
      }
      await sleep(2_000, undefined, { signal });
    }
  } catch (error) {
    if (!signal.aborted) {
      failed = true;
      console.error(`${worktree} · ${error.message}`);
    }
  } finally {
    stop();
    try { publish('shutdown'); }
    catch (error) { failed = true; console.error(`Impossible de publier l’arrêt : ${error.message}`); }
    await Promise.all([provider?.done, fallback?.done, ...[...workers.values()].map((worker) => worker.done)]);
    if (brokerRelay) await brokerRelay.close().catch(() => {});
    // Tenants pause only after the provider and dev workers are gone; a provider that never
    // bound its listener (another console, failed startup) must leave the tenants alone.
    if (tenantLifecycleStarted) {
      try { await pauseTenants(root, tenantSuffix); }
      catch (error) {
        failed = true;
        console.error(`${worktree} · Impossible de mettre les espaces en pause : ${error.message}`);
      }
    }
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    parentSignal?.removeEventListener('abort', stop);
    if (failed) process.exitCode = 1;
  }
}
