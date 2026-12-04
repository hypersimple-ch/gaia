import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const source = fileURLToPath(new URL('../../', import.meta.url));
const env = { ...process.env, TEST_DATABASE_URL: 'postgresql://invalid:invalid@127.0.0.1:1/postgres', DATABASE_URL: 'postgresql://invalid:invalid@127.0.0.1:1/postgres' };
const fixture = `import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import pg from 'pg';
test('disposable database', async () => {
  const url = new URL(process.env.TEST_DATABASE_URL);
  assert.equal(url.hostname, '127.0.0.1');
  const pool = new pg.Pool({ connectionString: url.href });
  try {
    const { rows } = await pool.query('SHOW server_version_num');
    assert.match(rows[0].server_version_num, /^17/);
    const mode = process.env.PROBE_MODE;
    writeFileSync(new URL('probe-port-' + mode, import.meta.url), url.port);
    while (!existsSync(new URL('probe-release-' + mode, import.meta.url))) await sleep(100);
    await pool.query('SELECT 1');
  } finally { await pool.end(); }
  if (process.env.PROBE_MODE === 'fail') assert.fail('intentional failure');
});`;

function command(cwd, executable, args) {
  return execFileSync(executable, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', timeout: 180_000 }).trim();
}

async function eventually(check) {
  const deadline = Date.now() + 60_000;
  while (!await check()) {
    assert.ok(Date.now() < deadline, 'condition did not become true');
    await sleep(200);
  }
}

function listening(port) {
  return new Promise(resolve => {
    const socket = createConnection({ host: '127.0.0.1', port });
    socket.once('connect', () => { socket.destroy(); resolve(true); });
    socket.once('error', () => resolve(false));
  });
}

test('disposable commands reject remote Docker targets before any daemon operation', t => {
  const directory = mkdtempSync(join(tmpdir(), 'gaia-remote-docker-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const log = join(directory, 'calls');
  // The CLI boundary records operations without ever connecting to a daemon.
  writeFileSync(join(directory, 'docker'), `#!/bin/sh
printf '%s\\n' "$*" >> "$DOCKER_PROBE_LOG"
if [ "$1" = context ] && [ "$2" = inspect ]; then
  printf '%s\\n' 'ssh://remote.invalid'
  exit 0
fi
exit 99
`, { mode: 0o700 });
  for (const command of ['preview:tenant', 'test:backend']) {
    for (const target of [{ DOCKER_HOST: 'tcp://remote.invalid:2375', DOCKER_CONTEXT: '' }, { DOCKER_HOST: '', DOCKER_CONTEXT: 'remote' }]) {
      rmSync(log, { force: true });
      const result = spawnSync('pnpm', [command], { cwd: source, encoding: 'utf8', timeout: 30_000,
        env: { ...env, ...target, PATH: `${directory}:${env.PATH}`, DOCKER_PROBE_LOG: log } });
      assert.equal(result.status, 1, result.stdout + result.stderr);
      const calls = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [];
      if (target.DOCKER_CONTEXT) assert.deepEqual(calls.map(call => call.split(' ').slice(0, 2)), [['context', 'inspect']]);
      else assert.deepEqual(calls, []);
    }
  }
});

test('public backend command discovers suites and disposes its PostgreSQL server', { timeout: 600_000 }, async t => {
  const checkout = mkdtempSync(join(tmpdir(), 'gaia-backend-command-'));
  t.after(() => rmSync(checkout, { recursive: true, force: true }));
  command(source, 'git', ['clone', '--quiet', '--no-hardlinks', source, checkout]);
  command(checkout, 'pnpm', ['install', '--frozen-lockfile']);
  const suite = join(checkout, 'apps/backend/test');
  const otherFile = join(suite, 'other-ran');
  writeFileSync(join(suite, 'probe.test.mjs'), fixture);
  writeFileSync(join(suite, 'other.test.mjs'), `import { writeFileSync } from 'node:fs';\nwriteFileSync(new URL('other-ran', import.meta.url), 'yes');\n`);
  writeFileSync(join(suite, '.scratch.test.mjs'), `throw new Error('Not discovered by the backend package suite');\n`);
  assert.ok(!existsSync(join(checkout, 'apps/backend/dist')));
  assert.ok(!existsSync(join(checkout, '.env')));

  async function run(args, mode, expected, { interrupt = false, whileRunning } = {}) {
    const portFile = join(suite, `probe-port-${mode}`);
    const releaseFile = join(suite, `probe-release-${mode}`);
    rmSync(portFile, { force: true });
    rmSync(releaseFile, { force: true });
    // The full suite may schedule the probe after long-running product tests.
    // Exercise discovery without making the order of those suites a readiness deadline.
    if (mode === 'all') writeFileSync(releaseFile, '');
    const child = spawn('pnpm', ['test:backend', ...args], { cwd: checkout, env: { ...env, PROBE_MODE: mode }, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { output += chunk; });
    let exited = false;
    const closed = once(child, 'close').then(result => { exited = true; return result; });
    let container;
    let volumes = [];
    try {
      if (mode !== 'unknown' && mode !== 'all') {
        await eventually(() => {
          assert.ok(!exited, output);
          return existsSync(portFile);
        });
        const port = Number(readFileSync(portFile, 'utf8'));
        assert.ok(await listening(port));
        const published = command(checkout, 'docker', ['ps', '--no-trunc', '--format', '{{.ID}} {{.Ports}}']);
        container = published.split('\n').find(line => line.includes(`127.0.0.1:${port}->5432/tcp`))?.split(' ')[0];
        assert.ok(container, `No PostgreSQL container publishing loopback port ${port}`);
        const [owned] = JSON.parse(command(checkout, 'docker', ['inspect', container]));
        volumes = owned.Mounts.filter(mount => mount.Type === 'volume').map(mount => mount.Name);
        if (whileRunning) await whileRunning();
        if (interrupt) process.kill(-child.pid, 'SIGINT');
        else writeFileSync(releaseFile, '');
      }
      const [status, signal] = await closed;
      if (interrupt) assert.ok(status !== 0 || signal, output);
      else assert.equal(status, expected, output);
      if (mode !== 'unknown') {
        assert.ok(existsSync(portFile), output);
        const port = Number(readFileSync(portFile, 'utf8'));
        await eventually(async () => !await listening(port));
        if (container) await eventually(() => !command(checkout, 'docker', ['ps', '-aq', '--no-trunc']).split('\n').includes(container));
        await eventually(() => volumes.every(volume => !command(checkout, 'docker', ['volume', 'ls', '-q']).split('\n').includes(volume)));
      } else assert.ok(!existsSync(portFile), output);
      return output;
    } finally {
      if (!exited) {
        try { process.kill(-child.pid, 'SIGTERM'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
        await closed;
      }
    }
  }

  await run(['probe'], 'selected', 0);
  assert.ok(!existsSync(otherFile));
  await run([], 'all', 0);
  assert.ok(existsSync(otherFile));
  assert.match(await run(['nonexistent-suite'], 'unknown', 1), /nonexistent-suite/);
  await run(['pro'], 'unknown', 1);
  assert.match(await run(['probe'], 'fail', 1), /intentional failure/);
  await run(['probe'], 'sibling', 0, {
    whileRunning: () => run(['probe'], 'interrupt', 1, { interrupt: true }),
  });
});
