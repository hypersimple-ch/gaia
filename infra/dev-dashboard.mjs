import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { accessSync, constants, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:net';
import { parseEnv } from 'node:util';
import { constants as osConstants, tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { lastLogLine, sessionLog } from './dev-dashboard-log.mjs';
import { cleanWorktreeEnvironment } from './dev-worktree.mjs';
import { command, isLocalProject, readState, saveState, writePrivate } from './provision-common.mjs';

const provisioner = fileURLToPath(new URL('./provision-local.mjs', import.meta.url));
const observer = fileURLToPath(new URL('./dev-dashboard-pane.mjs', import.meta.url));
const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'];

export async function selectDevViewer() {
  const { TERM, CI, ZELLIJ, GAIA_DEV_VIEW, PATH = '' } = process.env;
  if (!process.stdin.isTTY || !process.stdout.isTTY || TERM === 'dumb' || CI || ZELLIJ || GAIA_DEV_VIEW === 'plain') return null;

  for (const directory of PATH.split(delimiter)) {
    const viewer = resolve(directory, 'zellij');
    try {
      if (!statSync(viewer).isFile()) continue;
      accessSync(viewer, constants.X_OK);
    } catch { continue; }
    const version = await command(viewer, ['--version'], { timeout: 3_000 }).catch(() => '');
    const match = /^zellij (\d+)\.(\d+)\.(\d+)(?:\+\S+)?$/.exec(version);
    if (match) {
      const [, major, minor, patch] = match.map(Number);
      if (major > 0 || minor > 46 || (minor === 46 && patch >= 1)) return viewer;
    }
    break; // Respect the first executable on PATH.
  }
  console.info('Vue terminal : installer Zellij ≥ 0.46.1. Flux simples : GAIA_DEV_VIEW=plain pnpm dev.');
  return null;
}

function kdl(value) {
  return `"${value.replace(/["\\\x00-\x1f\x7f-\x9f]/g, (char) =>
    char === '"' || char === '\\' ? `\\${char}` : `\\u{${char.charCodeAt(0).toString(16)}}`)}"`;
}

function pane(directory, title, view, attributes = '', args = []) {
  return `pane ${attributes} name=${kdl(title)} command=${kdl(process.execPath)} {
    args ${[observer, directory, view, ...args].map(kdl).join(' ')}
  }`;
}

function layout(directory, tabs) {
  return `layout {
  default_tab_template {
    pane size=1 borderless=true { plugin location="zellij:tab-bar"; }
    children
    ${pane(directory, '', 'footer', 'size=1 borderless=true')}
  }
  ${tabs}
}
`;
}

async function watchTenantTabs(directory, action, signal) {
  const statusFile = join(directory, 'status.json');
  const tabs = new Map();
  let firstTenant = true;
  while (!signal.aborted) {
    const snapshot = readState(statusFile);
    if (snapshot) {
      const tenants = new Map(snapshot.tenants.filter(({ slug, project }) => isLocalProject(slug, project))
        .map(({ slug, project }) => [project, slug]));
      for (const [project, id] of tabs) {
        if (tenants.has(project)) continue;
        try { await action('close-tab-by-id', id); }
        catch (error) {
          const remaining = JSON.parse(await action('list-tabs', '--json'));
          if (remaining.some((tab) => String(tab.tab_id) === id)) throw error;
        }
        tabs.delete(project);
      }
      for (const [project, slug] of tenants) {
        if (tabs.has(project) || signal.aborted) continue;
        const file = join(directory, 'tenant.kdl');
        writePrivate(file, layout(directory, `tab {
          ${pane(directory, 'Frontend', 'tenant', '', [project, 'web'])}
          ${pane(directory, 'Backend', 'tenant', '', [project, 'backend'])}
        }`));
        const id = await action('new-tab', ...(firstTenant ? [] : ['--no-focus']), '--name', slug, '--layout', file);
        firstTenant = false;
        if (!/^\d+$/.test(id)) throw new Error(`Onglet créé sans identifiant Zellij : ${slug}`);
        tabs.set(project, id);
      }
    }
    await sleep(450, undefined, { signal });
  }
}

function outcome(child) {
  return once(child, 'close').then(([code, signal]) => ({ code, signal }), (error) => ({ error }));
}

export async function runDevDashboard(root, { viewer, context, signal: parentSignal, onReady, onStopping }) {
  if (parentSignal?.aborted) return true;
  const name = `gaia-dev-${process.pid}-${randomBytes(8).toString('hex')}`;
  const directory = mkdtempSync(join(tmpdir(), 'gaia-dev-'));
  const config = join(directory, 'config.kdl');
  const overview = join(directory, 'overview.kdl');
  const events = join(directory, 'events.log');
  const appendEvent = sessionLog(events);
  // The viewer gets no provider environment. Resolve only the two login fields on demand.
  const credentials = createServer((socket) => {
    socket.on('error', () => {}); // Pane closed while receiving.
    let fileEnv = {};
    try { fileEnv = parseEnv(readFileSync(context.credentials, 'utf8')); }
    catch (error) {
      if (error.code !== 'ENOENT') { socket.end('{}'); return; }
    }
    socket.end(JSON.stringify({
      email: process.env.GAIA_PROVIDER_EMAIL ?? fileEnv.GAIA_PROVIDER_EMAIL,
      password: process.env.GAIA_PROVIDER_PASSWORD ?? fileEnv.GAIA_PROVIDER_PASSWORD,
    }));
  });
  const viewerEnv = cleanWorktreeEnvironment(process.env);
  delete viewerEnv.GAIA_DEV_DASHBOARD_DIR;
  const invoke = (args, timeout = 3_000) => command(viewer, args, { env: viewerEnv, timeout });
  const stopWatching = new AbortController();
  let client, clientDone, clientResult, runtime, runtimeDone, reconcile;
  let requested = false;
  let failure;
  let usePlain = false;

  function stop() {
    if (stopWatching.signal.aborted) return;
    stopWatching.abort();
    if (runtime || requested || clientResult?.code === 0) onStopping?.();
    if (runtime && runtime.exitCode === null && runtime.signalCode === null) runtime.kill('SIGTERM');
  }

  function signalStop() {
    requested = true;
    stop();
  }

  for (const signal of signals) process.on(signal, signalStop);
  parentSignal?.addEventListener('abort', signalStop, { once: true });
  try {
    credentials.listen(join(directory, 'login.sock'));
    await once(credentials, 'listening');
    saveState(join(directory, 'context.json'), { checkout: context.checkout, origin: context.origin });
    if (context.credentials) appendEvent(Buffer.from(`Identifiants : ${context.credentials}\n`));
    if (context.ca) appendEvent(Buffer.from(`CA locale : ${context.ca}\n`));
    writePrivate(config, `session_serialization false
serialize_pane_viewport false
on_force_close "quit"
on_quit "quit"
show_startup_tips false
show_release_notes false
show_setup_screen false
auto_layout false
theme "gaia"
themes {
  gaia {
    ribbon_selected {
      base "#FFFFFF"
      background "#263E6C"
      emphasis_0 "#E5E8ED"
      emphasis_1 "#E5E8ED"
      emphasis_2 "#FFFFFF"
      emphasis_3 "#FFC2BD"
    }
    frame_selected {
      base "#8EA9DE"
      background "#0F1115"
      emphasis_0 255 205 80
      emphasis_1 70 175 255
      emphasis_2 255 130 200
      emphasis_3 255 145 70
    }
  }
}
keybinds {
  normal {
    bind "Ctrl c" { Quit; }
    bind "Left" { GoToPreviousTab; }
    bind "Right" { GoToNextTab; }
    bind "c" {
      Run ${kdl(process.execPath)} ${kdl(observer)} ${kdl(directory)} "credentials" {
        floating true
        x "2%"
        y "5%"
        width "96%"
        height "90%"
        close_on_exit true
        name "Console fournisseur · Identifiants"
      }
    }
  }
}
`);
    writePrivate(overview, layout(directory, `tab name="Vue d’ensemble" focus=true {
      ${pane(directory, 'État des espaces', 'overview', 'size="58%" focus=true')}
      ${pane(directory, 'Démarrage', 'events')}
    }
    tab name="Console fournisseur" {
      ${pane(directory, 'Frontend · Next.js', 'provider-frontend')}
      ${pane(directory, 'Backend · serveur', 'provider-backend')}
    }`));
    client = spawn(viewer, ['--config', config, '--config-dir', directory, '--data-dir', directory,
      '--session', name, '--new-session-with-layout', overview], { env: viewerEnv, stdio: 'inherit' });
    clientDone = outcome(client).then((result) => {
      clientResult = result;
      if (!stopWatching.signal.aborted && result.code !== 0) {
        failure = result.error?.message ?? `Zellij s’est arrêté (${result.code ?? result.signal}).`;
      }
      stop();
    });

    // A healthy viewer owns its terminal before the supervisor is allowed to start.
    const deadline = Date.now() + 8_000;
    let ready = false;
    while (!stopWatching.signal.aborted && Date.now() < deadline) {
      const tabs = await invoke(['--session', name, 'action', 'list-tabs', '--json'], 750).catch(() => '');
      if (tabs.startsWith('[')) { ready = true; break; }
      await sleep(80);
    }
    if (requested) return true;
    if (clientResult?.code === 0) return true;
    if (!ready || clientResult) throw new Error(failure || 'Zellij n’a pas ouvert la session de développement.');

    const env = { ...process.env, GAIA_DEV_VIEW: 'plain', GAIA_DEV_DASHBOARD_DIR: directory,
      GAIA_LOCAL_STATE_DIR: resolve(root) };
    runtime = spawn(process.execPath, [provisioner, 'dev-tenant', '--dashboard-runtime'], {
      env, detached: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    runtime.on('message', (message) => {
      if (message?.type === 'gaia-dev-ready' && !stopWatching.signal.aborted) onReady?.();
      if (message?.type === 'gaia-dev-stopping') onStopping?.();
    });
    runtimeDone = outcome(runtime);
    const record = (chunk) => {
      if (failure && stopWatching.signal.aborted) return;
      try { appendEvent(chunk); }
      catch (error) { failure = error.message; stop(); }
    };
    runtime.stdout.on('data', record);
    runtime.stderr.on('data', record);
    const { signal } = stopWatching;
    const action = (...args) => command(viewer, ['--session', name, 'action', ...args],
      { env: viewerEnv, signal, timeout: 5_000 });
    reconcile = watchTenantTabs(directory, action, signal).catch(async (error) => {
      if (signal.aborted) return;
      // A closing Zellij session can acknowledge a CLI action without sending its reply.
      const tabs = await action('list-tabs', '--json').catch(() => '');
      if (signal.aborted) return;
      if (tabs.startsWith('[')) {
        failure = `Impossible d’actualiser les onglets de cette session : ${error.message}`;
      }
      stop();
    });
    const result = await runtimeDone;
    if (result.error) throw result.error;
    if (result.code || (result.signal && !stopWatching.signal.aborted)) {
      process.exitCode = result.code || 128 + osConstants.signals[result.signal];
      failure ||= lastLogLine(events) || `Le superviseur s’est arrêté (${result.code ?? result.signal}).`;
    }
  } catch (error) {
    failure = error.message;
    usePlain = !runtime;
  } finally {
    stop();
    await runtimeDone;
    await reconcile;
    if (client?.pid) {
      await invoke(['kill-session', name]).catch(() => {});
      await Promise.race([clientDone, sleep(1_000, undefined, { ref: false })]);
      if (!clientResult) client.kill('SIGTERM');
      await clientDone;
      await invoke(['delete-session', name]).catch(() => {});
    }
    for (const signal of signals) process.off(signal, signalStop);
    parentSignal?.removeEventListener('abort', signalStop);
    credentials.close();
    rmSync(directory, { recursive: true, force: true });
  }
  if (failure && usePlain && !requested) {
    console.warn(`Vue de développement indisponible : ${failure} Flux simples.`);
  } else if (failure && !usePlain) {
    console.error(failure);
    process.exitCode ||= 1;
  }
  return !usePlain || requested;
}
