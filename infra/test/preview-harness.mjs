import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

export const source = fileURLToPath(new URL('../../', import.meta.url));
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(GAIA_|COMPOSE_|GOOGLE_LOGIN_|NODE_EXTRA_CA_CERTS$)/.test(key)));
const command = (cwd, binary, args) => execFileSync(binary, args, {
  cwd, env, encoding: 'utf8', timeout: 180_000, stdio: ['ignore', 'pipe', 'pipe'],
}).trim();
export const docker = (...args) => command(source, 'docker', args);
export const lines = text => text.split('\n').filter(Boolean);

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

export function launch(checkout, fixture) {
  const child = spawn('pnpm', ['preview:tenant', ...(fixture ? ['--fixture', fixture] : [])], {
    cwd: checkout, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const session = { child, output: '', checkout };
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { session.output += chunk; });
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

export async function stop(session) {
  if (session.status === undefined) {
    try { process.kill(-session.child.pid, 'SIGINT'); }
    catch (error) { if (error.code !== 'ESRCH') throw error; }
  }
  return Promise.race([session.done, sleep(180_000, undefined, { ref: false }).then(() => assert.fail(session.output))]);
}
