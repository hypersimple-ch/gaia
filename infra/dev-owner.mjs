import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { chmodSync, lstatSync, unlinkSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { createConnection } from 'node:net';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { acquireLock, devOwnerPaths } from './dev-worktree.mjs';

const statusTimeout = 10_000;
const takeoverTimeout = 5 * 60_000;
const phases = new Set(['starting', 'running', 'stopping']);
const launchIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

function refusal(message, exitCode = 75) {
  return Object.assign(new Error(message), { exitCode });
}

function socketEntry(path, forbidden) {
  let stat;
  try { stat = lstatSync(path); }
  catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  if (!stat.isSocket() || stat.uid !== process.getuid() || stat.nlink !== 1 || (stat.mode & forbidden)) {
    throw refusal(`Socket de développement non sûr : ${path}.`);
  }
  return stat;
}

function sameEntry(a, b) {
  return a?.dev === b.dev && a?.ino === b.ino;
}

async function clearStaleSocket(path) {
  // A crash can leave the initial mode from bind(2). Never use that socket for control.
  const entry = socketEntry(path, 0);
  if (!entry) return;
  const probe = createConnection({ path, signal: AbortSignal.timeout(statusTimeout) });
  try {
    await once(probe, 'connect');
    throw refusal(`Socket de développement occupé sans propriétaire vérifiable : ${path}.`);
  } catch (error) {
    if (error.code !== 'ECONNREFUSED' || !sameEntry(socketEntry(path, 0), entry)) throw error;
    unlinkSync(path);
  } finally {
    probe.destroy();
  }
}

function origin(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return (url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password
      ? url.origin : null;
  } catch {
    return null;
  }
}

function urls(values) {
  return Array.isArray(values) ? values.map(origin).filter(Boolean) : null;
}

function showOwner({ checkout, launchId, pid, phase, consoleUrl, tenantUrls }) {
  const displayPath = checkout.replace(/[\p{Cc}\p{Cf}]/gu, (char) => `\\u{${char.codePointAt(0).toString(16)}}`);
  console.log(`Développement déjà géré dans ${displayPath}`);
  console.log(`  Session : ${launchId} — PID : ${pid} — phase : ${phase}`);
  console.log(`  Console : ${origin(consoleUrl) ?? 'non disponible'}`);
  const tenants = urls(tenantUrls);
  console.log(`  Espaces en ligne : ${tenants === null ? 'inconnu' : (tenants.join(', ') || 'aucun')}`);
}

function confirmRestart() {
  return new Promise((resolve) => {
    const terminal = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'];
    const cancel = () => finish(false);
    function finish(confirmed) {
      for (const signal of signals) process.off(signal, cancel);
      terminal.off('close', cancel);
      terminal.close();
      resolve(confirmed);
    }
    for (const signal of signals) process.once(signal, cancel);
    terminal.once('SIGINT', cancel);
    terminal.once('close', cancel);
    terminal.once('line', (answer) => finish(/^(o|oui|y|yes)$/i.test(answer.trim())));
    terminal.setPrompt('Arrêter et redémarrer ce worktree ? [o/N] ');
    terminal.prompt();
  });
}

function reply(response, statusCode, data) {
  if (response.destroyed || response.writableEnded) return;
  response.writeHead(statusCode, { 'Content-Type': 'application/json', Connection: 'close' });
  response.end(JSON.stringify(data));
}

async function serve(paths, release, { status, stop }) {
  await clearStaleSocket(paths.socket);
  const identity = { checkout: paths.checkout, launchId: randomUUID(), pid: process.pid };
  let accepted = false;
  let closing;
  let restartResponse;
  let phase = 'starting';
  const connections = new Set();
  const server = createServer(async (req, res) => {
    if (req.method === 'GET' && req.url === '/status') {
      let state;
      try { state = await status(); } catch { /* Unknown when local runtime inspection fails. */ }
      if (phases.has(state?.phase)) phase = state.phase;
      reply(res, 200, { ...identity, phase: (accepted || closing) ? 'stopping' : phase,
        consoleUrl: origin(state?.consoleUrl), tenantUrls: urls(state?.tenantUrls) });
      return;
    }
    if (req.method !== 'POST' || req.url !== `/restart/${identity.launchId}` || closing || accepted ||
        req.headers['transfer-encoding'] || Number(req.headers['content-length'] ?? 0) !== 0) {
      reply(res, 409, { launchId: identity.launchId });
      return;
    }
    accepted = true;
    restartResponse = res;
    res.once('close', () => { restartResponse = null; });
    try { await stop(); }
    catch { reply(res, 503, { launchId: identity.launchId }); }
  });
  server.on('connection', (socket) => {
    connections.add(socket);
    socket.once('close', () => connections.delete(socket));
  });
  server.listen(paths.socket);
  await once(server, 'listening');

  function close(success) {
    return closing ??= new Promise((resolve, reject) => {
      const recipient = restartResponse?.socket;
      server.close((error) => {
        release();
        if (error) reject(error);
        else resolve();
      });
      for (const socket of connections) if (socket !== recipient) socket.destroy();
      if (restartResponse) reply(restartResponse, success === true ? 200 : 503, { launchId: identity.launchId });
    });
  }
  try {
    chmodSync(paths.socket, 0o600);
    return { close };
  } catch (error) {
    await close(false);
    throw error;
  }
}

function ownerRequest(socketPath, method, path, timeout) {
  return new Promise((resolve, reject) => {
    const client = request({ socketPath, method, path, signal: AbortSignal.timeout(timeout), agent: false }, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('error', reject);
      response.on('data', (chunk) => {
        body += chunk;
        if (body.length > 256 * 1024) client.destroy(new Error('Réponse du propriétaire trop longue.'));
      });
      response.on('end', () => {
        try { resolve({ statusCode: response.statusCode, data: JSON.parse(body) }); }
        catch (error) { reject(error); }
      });
    });
    client.on('error', reject);
    client.end();
  });
}

async function identify(paths, before) {
  if (!before) throw refusal('Verrou de développement occupé sans propriétaire vérifiable.');
  let response;
  try { response = await ownerRequest(paths.socket, 'GET', '/status', statusTimeout); }
  catch { throw refusal('Verrou de développement occupé sans propriétaire vérifiable.'); }
  const { data, statusCode } = response;
  if (statusCode !== 200 || data?.checkout !== paths.checkout || typeof data.launchId !== 'string' ||
      !launchIdPattern.test(data.launchId) || !Number.isSafeInteger(data.pid) || data.pid <= 0 || !phases.has(data.phase)) {
    throw refusal('Identité du propriétaire de développement non vérifiable.');
  }
  return data;
}

async function replaceOwner(paths, before, launchId) {
  const vacated = await acquireLock(paths.owner, true);
  if (vacated) {
    vacated();
    throw refusal('La session de développement a changé avant son redémarrage.');
  }
  const current = socketEntry(paths.socket, 0o077);
  if (!sameEntry(current, before)) {
    throw refusal('La session de développement a changé avant son redémarrage.');
  }
  const deadline = performance.now() + takeoverTimeout;
  let response;
  try { response = await ownerRequest(paths.socket, 'POST', `/restart/${launchId}`, takeoverTimeout); }
  catch (error) {
    if (error.name === 'AbortError') throw refusal('Délai dépassé en attendant l’arrêt du développement.');
    throw refusal('Impossible de confirmer l’arrêt du propriétaire de développement.');
  }
  if (response.statusCode === 409 || response.data?.launchId !== launchId) {
    throw refusal('La session de développement a changé ou est déjà en cours d’arrêt.');
  }
  if (response.statusCode !== 200) throw refusal('L’arrêt du propriétaire de développement a échoué.');
  // The acknowledgement precedes the final close/unlock. Keep arbitration held across that gap.
  while (performance.now() < deadline) {
    const release = await acquireLock(paths.owner, true);
    if (release) {
      if (performance.now() < deadline) return release;
      release();
      break;
    }
    await delay(25);
  }
  throw refusal('Délai dépassé en attendant la libération du verrou de développement.');
}

export async function acquireDevOwner(checkout, options = {}) {
  try {
    const paths = devOwnerPaths(checkout);
    const releaseLaunch = await acquireLock(paths.launch, true);
    if (!releaseLaunch) throw refusal('Un autre lancement est déjà en cours dans ce worktree.');
    try {
      let releaseOwner = await acquireLock(paths.owner, true);
      if (!releaseOwner) {
        const before = socketEntry(paths.socket, 0o077);
        const owner = await identify(paths, before);
        showOwner(owner);
        if (options.restart !== true) {
          if (!process.stdin.isTTY || !process.stdout.isTTY) {
            throw refusal('Relancer avec pnpm dev --restart pour remplacer cette session.');
          }
          if (!await confirmRestart()) throw refusal('Redémarrage annulé.', 0);
        }
        releaseOwner = await replaceOwner(paths, before, owner.launchId);
      }
      try { return await serve(paths, releaseOwner, options); }
      catch (error) { releaseOwner(); throw error; }
    } finally {
      releaseLaunch();
    }
  } catch (error) {
    if (error.exitCode !== undefined) throw error;
    throw refusal(`Impossible d’établir le propriétaire de développement : ${error.message}`);
  }
}
