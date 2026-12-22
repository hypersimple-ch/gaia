import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { spawnInTerminal } from './terminal.mjs';

export const source = fileURLToPath(new URL('../../', import.meta.url));
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(GAIA_|COMPOSE_|GOOGLE_LOGIN_|GOOGLE_TOOLS_|NODE_EXTRA_CA_CERTS$)/.test(key)));
const command = (cwd, binary, args) => execFileSync(binary, args, {
  cwd, env, encoding: 'utf8', timeout: 180_000, stdio: ['ignore', 'pipe', 'pipe'],
}).trim();
export const docker = (...args) => command(source, 'docker', args);
export const lines = text => text.split('\n').filter(Boolean);

// A new temporary directory for the checkouts of a test, by its real path: a preview labels its Docker
// resources with the real path of its checkout, and on macOS the temporary directory is a link (/var/folders
// to /private/var/folders). Under the path of the link, `previewImages` and `projects` would find nothing.
export const temporaryRoot = prefix => realpathSync(mkdtempSync(join(tmpdir(), prefix)));

export function disposableCheckout(root, name) {
  const checkout = join(root, name);
  for (const file of command(source, 'git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard']).split('\0').filter(Boolean)) {
    const destination = join(checkout, file);
    mkdirSync(dirname(destination), { recursive: true });
    copyFileSync(join(source, file), destination);
  }
  command(checkout, 'pnpm', ['install', '--frozen-lockfile']);
  return checkout;
}

const previewArgs = fixture => ['preview:tenant', ...(fixture ? ['--fixture', fixture] : [])];
export const launch = (checkout, fixture) => start(checkout, previewArgs(fixture));

// The same preview in a pseudo-terminal, where it may open its window. `stop` types Ctrl-C there: the child
// is script, not the preview, and a signal to it would hang the terminal up before the preview cleans up.
export function launchInTerminal(checkout, fixture) {
  const child = spawnInTerminal(['pnpm', ...previewArgs(fixture)], { cwd: checkout, env });
  child.stdin.on('error', () => {}); // The preview may end while Ctrl-C is on its way.
  return follow(child, checkout, () => child.stdin.write('\x03'));
}

// Starts a root command of the checkout in a process group of its own, which `stop` interrupts.
export function start(checkout, args, extraEnv = {}) {
  const child = spawn('pnpm', args, {
    cwd: checkout, env: { ...env, ...extraEnv }, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
  });
  return follow(child, checkout, () => {
    try { process.kill(-child.pid, 'SIGINT'); }
    catch (error) { if (error.code !== 'ESRCH') throw error; }
  });
}

function follow(child, checkout, interrupt) {
  const session = { child, output: '', checkout, interrupt };
  // Decoded as one text per stream: a chunk may end in the middle of an accented letter.
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', chunk => { session.output += chunk; });
  session.done = once(child, 'close').then(([code, signal]) => { session.status = code ?? signal; return session.status; });
  return session;
}

export async function until(check, session, timeout = 600_000) {
  const deadline = Date.now() + timeout;
  do {
    const result = check();
    if (result) return result;
    assert.equal(session.status, undefined, session.output);
    await sleep(500);
  } while (Date.now() < deadline);
  assert.fail(`Timed out: ${session.output}`);
}

export function ready(session, pathname = '/connexion', { storageState = false } = {}) {
  return until(() => {
    const url = (session.output.match(/https:\/\/[^\s]+/g) ?? []).find(candidate => {
      const parsed = URL.parse(candidate);
      return parsed?.hostname.endsWith('.localhost') && parsed.pathname === pathname;
    });
    const pin = session.output.match(/--ignore-certificate-errors-spki-list=([^\s'\"]+)/)?.[1];
    const state = session.output.match(/(?:^|\s)(\/[^\n]*?\/session\.json)\r?\n/)?.[1];
    return url && pin && (!storageState || state) && { url, pin, state };
  }, session);
}

export const previewImages = checkout => lines(docker('image', 'ls', '--filter',
  `label=ch.hypersimple.gaia.preview.checkout=${checkout.replace(/\/$/, '')}/`, '--format', '{{.Repository}}:{{.Tag}}'));

// Observe only the resources labelled for this checkout, not the entire daemon.
export function projects(checkout) {
  const ids = previewImages(checkout).flatMap(image => lines(docker('ps', '-aq', '--filter', `ancestor=${image}`)));
  if (!ids.length) return [];
  return [...new Set(lines(docker('inspect', '--format', '{{index .Config.Labels "com.docker.compose.project"}}', ...ids)))];
}

export function assertClean(checkout, ownedProjects) {
  assert.deepEqual(previewImages(checkout), []);
  for (const project of ownedProjects) {
    const filter = `label=com.docker.compose.project=${project}`;
    assert.equal(docker('ps', '-aq', '--filter', filter), '');
    assert.equal(docker('network', 'ls', '-q', '--filter', filter), '');
    assert.equal(docker('volume', 'ls', '-q', '--filter', filter), '');
  }
}

export function unrelatedDatabase(t) {
  const id = docker('run', '-d', '--network', 'none', '-e', 'POSTGRES_PASSWORD=disposable-test',
    '-v', '/var/lib/postgresql/data', 'postgres:17-alpine');
  t.after(() => docker('rm', '-f', '-v', id));
  const volume = docker('inspect', '--format', '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}', id);
  assert.ok(volume);
  return { assertRunning() {
    assert.equal(docker('inspect', '--format', '{{.Id}} {{.State.Running}}', id), `${id} true`);
    assert.equal(docker('volume', 'inspect', '--format', '{{.Name}}', volume), volume);
  } };
}

export async function stop(session) {
  if (session.status === undefined) session.interrupt();
  return Promise.race([session.done, sleep(180_000, undefined, { ref: false }).then(() => assert.fail(session.output))]);
}
