import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { command, readState } from './provision-common.mjs';

const checkout = fileURLToPath(new URL('../', import.meta.url));
const provisioner = fileURLToPath(new URL('./provision-local.mjs', import.meta.url));

function readyTenants(root) {
  let entries;
  try { entries = readdirSync(root, { withFileTypes: true }); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    entries = [];
  }
  const tenants = new Map();
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const { name: slug } = entry;
    const state = readState(join(root, slug, 'state.json'));
    if (state?.ready === true && typeof state.project === 'string') tenants.set(slug, state.project);
  }
  return tenants;
}

async function runningServices(signal) {
  const services = await command('docker', ['ps', '--filter', 'status=running',
    '--filter', 'label=com.docker.compose.project', '--format',
    '{{.Label "com.docker.compose.project"}} {{.Label "com.docker.compose.service"}}'], { signal });
  const gateways = new Set();
  const web = new Set();
  for (const row of services.split('\n')) {
    const [project, service] = row.split(' ');
    if (service === 'gateway') gateways.add(project);
    if (service === 'web') web.add(project);
  }
  return { gateways, web };
}

export async function devAll(root) {
  root = resolve(root);
  const controller = new AbortController();
  const { signal } = controller;
  const workers = new Map();
  let fallback;
  let image;
  let dockerUnavailable = false;
  let failed = false;

  function launch(binary, args, options, name, wholeGroup = false) {
    const child = spawn(binary, args, { stdio: 'inherit', detached: true, ...options });
    const job = { exited: false, stopping: false };
    job.stop = () => {
      if (job.exited || job.stopping || !child.pid) return;
      job.stopping = true;
      // The worker handles its own descendants and restores the web before exiting.
      // The standalone pnpm/Next tree has no worker and needs a group signal instead.
      try { process.kill(wholeGroup ? -child.pid : child.pid, 'SIGTERM'); }
      catch (error) { if (error.code !== 'ESRCH') throw error; }
    };
    job.done = once(child, 'close').then(([status, exitSignal]) => {
      if (!wholeGroup && (status === 0 || status === 75)) return;
      if (wholeGroup && job.stopping) return;
      failed = true;
      console.error(`${name} s’est arrêté (${status ?? exitSignal}).`);
    }, (error) => {
      failed = true;
      console.error(`${name} n’a pas démarré : ${error.message}`);
    }).finally(() => { job.exited = true; });
    return job;
  }

  function stop() {
    controller.abort();
    fallback?.stop();
    for (const worker of workers.values()) worker.stop();
  }

  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  try {
    while (!signal.aborted) {
      const tenants = readyTenants(root);
      let running;
      try {
        running = tenants.size ? await runningServices(signal) : { gateways: new Set(), web: new Set() };
        dockerUnavailable = false;
      } catch (error) {
        if (signal.aborted) break;
        if (!dockerUnavailable) console.error(`Impossible de découvrir les espaces actifs : ${error.message}`);
        dockerUnavailable = true;
      }
      if (signal.aborted) break;

      for (const [slug, worker] of workers) {
        const inactive = tenants.get(slug) !== worker.project || (running && (
          !running.gateways.has(worker.project) || (worker.exited && !running.web.has(worker.project))));
        if (inactive) worker.stop();
        // Keep the slot after an unexpected exit while the tenant is still running.
        if ((inactive || worker.stopping) && worker.exited) workers.delete(slug);
      }
      const active = running ? [...tenants].filter(([, project]) =>
        running.gateways.has(project) && running.web.has(project)) : [];
      const candidates = active.filter(([slug]) => !workers.has(slug));
      if (candidates.length) {
        if (!image) {
          console.log('Construction de l’image web de développement…');
          // Build with the workstation's registry/DNS access; tenant networks stay isolated.
          image = await command('docker', ['build', '--quiet', '--network', 'host', '--target', 'web-dev', '-f',
            join(checkout, 'infra', 'Dockerfile'), checkout], { signal, timeout: 600_000 });
          // The build can take minutes; rediscover before replacing any web container.
          continue;
        }
        const env = { ...process.env, GAIA_LOCAL_STATE_DIR: root, GAIA_DEV_WEB_IMAGE: image,
          GAIA_DEV_WEB_SOURCE: checkout };
        for (const [slug, project] of candidates) {
          const worker = launch(process.execPath, [provisioner, 'dev-web', slug], { env }, `Le web de ${slug}`);
          worker.project = project;
          workers.set(slug, worker);
        }
      } else if (!fallback && !active.length && ![...workers.values()].some((worker) => !worker.exited)) {
        fallback = launch('pnpm', ['--filter', '@gaia/web', 'dev'], {
          cwd: checkout, stdio: ['ignore', 'inherit', 'inherit'],
        }, 'Le serveur Next.js autonome', true);
      }
      await sleep(2_000, undefined, { signal });
    }
  } catch (error) {
    if (!signal.aborted) {
      failed = true;
      console.error(error.message);
    }
  } finally {
    stop();
    await Promise.all([fallback?.done, ...[...workers.values()].map((worker) => worker.done)]);
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    if (failed) process.exitCode = 1;
  }
}
