import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const source = fileURLToPath(new URL('../../', import.meta.url));
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(GAIA_|COMPOSE_|GOOGLE_LOGIN_|NODE_EXTRA_CA_CERTS$)/.test(key)));
const command = (cwd, binary, args) => execFileSync(binary, args, { cwd, env, encoding: 'utf8', timeout: 180_000 }).trim();
const docker = (...args) => command(source, 'docker', args);
const lines = (text) => text.split('\n').filter(Boolean);

function disposableCheckout(root, name) {
  const checkout = join(root, name);
  for (const file of command(source, 'git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard']).split('\0').filter(Boolean)) {
    const destination = join(checkout, file);
    mkdirSync(dirname(destination), { recursive: true });
    copyFileSync(join(source, file), destination);
  }
  command(checkout, 'pnpm', ['install', '--frozen-lockfile']);
  return checkout;
}

function launch(checkout) {
  const child = spawn('pnpm', ['preview:tenant'], { cwd: checkout, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const session = { child, output: '' };
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { session.output += chunk; });
  session.done = once(child, 'close').then(([code, signal]) => { session.status = code ?? signal; return session.status; });
  return session;
}

async function until(check, session, timeout = 600_000) {
  const deadline = Date.now() + timeout;
  do {
    const result = check();
    if (result) return result;
    assert.equal(session?.status, undefined, session?.output);
    await sleep(500);
  } while (Date.now() < deadline);
  assert.fail(`Timed out: ${session?.output}`);
}

async function stop(session) {
  if (session.status === undefined) process.kill(-session.child.pid, 'SIGINT');
  return Promise.race([session.done, sleep(180_000, undefined, { ref: false }).then(() => assert.fail(session.output))]);
}

function ready(session) {
  return until(() => {
    const url = session.output.match(/https:\/\/[^\s]+\/connexion/)?.[0];
    const pin = session.output.match(/--ignore-certificate-errors-spki-list=([^\s'\"]+)/)?.[1];
    return url && pin && { url, pin };
  }, session);
}

// Discover resources using Docker ownership metadata rather than assuming a
// Compose layout or comparing the whole daemon (other checkouts may be active).
const previewImages = checkout => lines(docker('image', 'ls', '--filter',
  `label=ch.hypersimple.gaia.preview.checkout=${checkout}/`, '--format', '{{.Repository}}:{{.Tag}}'));
function projects(checkout) {
  const ids = previewImages(checkout).flatMap(image => lines(docker('ps', '-aq', '--filter', `ancestor=${image}`)));
  if (!ids.length) return [];
  return [...new Set(lines(docker('inspect', '--format', '{{index .Config.Labels "com.docker.compose.project"}}', ...ids)))];
}
function assertClean(checkout, ownedProjects) {
  assert.deepEqual(previewImages(checkout), []);
  for (const project of ownedProjects) {
    const filter = `label=com.docker.compose.project=${project}`;
    assert.equal(docker('ps', '-aq', '--filter', filter), '');
    assert.equal(docker('network', 'ls', '-q', '--filter', filter), '');
    assert.equal(docker('volume', 'ls', '-q', '--filter', filter), '');
  }
}

async function checkLogin(preview, heading, browser) {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    assert.equal((await page.goto(preview.url)).status(), 200);
    await page.getByRole('heading', { name: heading, exact: true }).waitFor();
    await page.getByRole('button', { name: 'Continuer' }).waitFor();
    assert.equal(await page.getByRole('button', { name: /Google/ }).count(), 0);
  } finally { await context.close(); }
}

test('default previews serve their own checkout, remain independent, and clean up after stop and failed startup', { timeout: 1_500_000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), 'gaia-preview-test-'));
  const sessions = [];
  let browser;
  const persistent = `gaia-preview-test-${process.pid}`;
  let persistentId;
  try {
    const a = disposableCheckout(root, 'a');
    const b = disposableCheckout(root, 'b');
    const page = join(b, 'apps/web/app/(tenant)/connexion/page.tsx');
    writeFileSync(page, readFileSync(page, 'utf8').replace('title="Connexion"', 'title="Connexion révisée"'));
    // An unrelated persistent development database must survive preview cleanup.
    persistentId = docker('run', '-d', '--name', persistent, '--network', 'none',
      '-e', 'POSTGRES_PASSWORD=disposable-test', '-v', `${persistent}:/var/lib/postgresql/data`, 'postgres:17-alpine');
    const first = launch(a); sessions.push(first);
    const firstEntry = await ready(first);
    const firstProjects = projects(a);
    assert.ok(firstProjects.length);
    const second = launch(b); sessions.push(second);
    const secondEntry = await ready(second);
    const secondProjects = projects(b);
    assert.ok(secondProjects.length);
    assert.notEqual(new URL(firstEntry.url).hostname, new URL(secondEntry.url).hostname);
    assert.notEqual(new URL(firstEntry.url).port, new URL(secondEntry.url).port);
    browser = await chromium.launch({ channel: 'chrome', args: [`--ignore-certificate-errors-spki-list=${firstEntry.pin},${secondEntry.pin}`] });
    await checkLogin(firstEntry, 'Connexion', browser);
    await checkLogin(secondEntry, 'Connexion révisée', browser);
    assert.equal(first.status, undefined, first.output);
    assert.equal(second.status, undefined, second.output);
    assert.notEqual(await stop(first), 0, first.output);
    assertClean(a, firstProjects);
    await checkLogin(secondEntry, 'Connexion révisée', browser);
    assert.notEqual(await stop(second), 0, second.output);
    assertClean(b, secondProjects);

    // Make the real gateway fail to start after its resources have been created.
    writeFileSync(join(b, 'infra/Caddyfile'), 'not a valid Caddyfile {\n');
    const failed = launch(b); sessions.push(failed);
    const failedProjects = await until(() => {
      const result = projects(b);
      return result.length && result;
    }, failed);
    assert.notEqual(await failed.done, 0, failed.output);
    assert.doesNotMatch(failed.output, /--ignore-certificate-errors-spki-list=/);
    assertClean(b, failedProjects);
    assert.equal(docker('inspect', '--format', '{{.Id}} {{.State.Running}}', persistent), `${persistentId} true`);
    assert.equal(docker('volume', 'ls', '-q', '--filter', `name=${persistent}`), persistent);
  } finally {
    await browser?.close();
    await Promise.all(sessions.map(stop));
    if (persistentId) docker('rm', '-f', persistent);
    if (persistentId) docker('volume', 'rm', persistent);
    rmSync(root, { recursive: true, force: true });
  }
});
