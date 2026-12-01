import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { watch } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { cleanWorktreeEnvironment, localWorktreeProfile, validateDevWorktree } from '../infra/dev-worktree.mjs';

const checkout = fileURLToPath(new URL('../', import.meta.url));
const provider = join(checkout, 'apps/provider');
const server = join(provider, 'server.mjs');
const profile = localWorktreeProfile(checkout);
const envFile = profile?.envFile ?? join(checkout, '.env');
const envFlag = profile ? '--env-file' : '--env-file-if-exists';
const env = { ...(profile ? cleanWorktreeEnvironment(process.env) : process.env), NODE_ENV: 'development' };
const shutdownGrace = 2_000;

function signalGroup(pid, signal) {
  if (!pid) return false;
  try { return process.kill(-pid, signal); }
  catch (error) {
    if (error.code === 'ESRCH') return false;
    throw error;
  }
}

const watchers = [];
let stopping = false;
let reloadTimer;
let reload;

function changed() {
  clearTimeout(reloadTimer);
  if (!stopping) reloadTimer = setTimeout(() => reload?.abort(), 150);
}

function stop() {
  stopping = true;
  clearTimeout(reloadTimer);
  reload?.abort();
}

function observe(dir, files) {
  const watcher = watch(dir, { recursive: !files }, (_event, name) => {
    if (!files || !name || files.includes(name)) changed();
  });
  watchers.push(watcher);
  watcher.on('error', (error) => {
    console.error(`Impossible de surveiller ${dir} : ${error.message}`);
    process.exitCode = 1;
    stop();
  });
}

process.on('SIGINT', stop);
process.on('SIGTERM', stop);
try {
  // Next watches UI files. These inputs are also loaded natively by the custom server.
  observe(profile?.directory ?? checkout, [profile ? 'provider.env' : '.env']);
  observe(provider, ['server.mjs']);
  observe(join(provider, 'lib'), ['runtime.ts']);
  observe(join(provider, 'src'));
  observe(join(checkout, 'packages/provisioning/src'));

  let reloading = false;
  while (!stopping) {
    reload = new AbortController();
    const { signal } = reload;
    // Node reads NODE_EXTRA_CA_CERTS at startup. Don't load provider settings into the launcher.
    if (profile) validateDevWorktree(profile);
    // The server reports inventory + listener readiness over a private IPC channel.
    const child = spawn(process.execPath, [`${envFlag}=${envFile}`, server], {
      cwd: checkout,
      env,
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
      detached: true,
    });
    child.on('message', (message) => {
      if (!stopping && message?.type === 'gaia-provider-ready') {
        process.send?.(message, () => {}); // The supervisor may have disconnected.
      }
    });
    const closed = once(child, 'close').then(([code, exitSignal]) => ({ code, exitSignal }), (error) => ({ error }));
    const nextChange = once(signal, 'abort').then(() => null);
    const result = await Promise.race([closed, nextChange]);
    // Signal the group even if the leader already exited: Next and provisioning can spawn children.
    if (signalGroup(child.pid, 'SIGTERM')) {
      const deadline = Date.now() + shutdownGrace;
      while (signalGroup(child.pid, 0) && Date.now() < deadline) await sleep(50);
      signalGroup(child.pid, 'SIGKILL');
    }
    await closed;

    if (result && !stopping) {
      if (result.error) console.error(`La console fournisseur n’a pas démarré : ${result.error.message}`);
      else console.error(`La console fournisseur s’est arrêtée (${result.code ?? result.exitSignal}).`);
      if (!reloading) {
        process.exitCode = result.code || 1;
        break;
      }
      // An incomplete save can break a restarted server. Keep the tenants and watcher alive.
      console.error('En attente d’une correction des sources de la console.');
      await nextChange;
    }
    if (!stopping) {
      reloading = true;
      console.info('Redémarrage de la console fournisseur…');
    }
  }
} finally {
  stop();
  for (const watcher of watchers) watcher.close();
}
