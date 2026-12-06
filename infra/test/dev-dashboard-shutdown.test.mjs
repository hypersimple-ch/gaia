import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

async function until(check) {
  for (let i = 0; i < 200 && !check(); i++) await sleep(20);
  assert(check(), 'timed out waiting for the fixture process');
}

async function raceShutdown(t, external) {
  const checkout = mkdtempSync(join(tmpdir(), 'gaia-shutdown-test-'));
  const root = join(checkout, 'infra');
  mkdirSync(root);
  const shared = join(checkout, 'packages/provisioning/src');
  mkdirSync(shared, { recursive: true });
  copyFileSync(new URL('../../packages/provisioning/src/broker-origin.js', import.meta.url), join(shared, 'broker-origin.js'));
  for (const file of ['dev-dashboard.mjs', 'dev-dashboard-log.mjs', 'dev-worktree.mjs', 'provision-common.mjs']) {
    copyFileSync(new URL(`../${file}`, import.meta.url), join(root, file));
  }
  const trace = join(root, 'trace');
  const readTrace = () => readFileSync(trace, 'utf8');
  writeFileSync(trace, '');
  writeFileSync(join(root, 'viewer'), `#!/usr/bin/env node
const { appendFileSync, existsSync, writeFileSync } = require('node:fs');
const { dirname, join } = require('node:path');
const root = process.env.GAIA_TEST_FIXTURE;
const args = process.argv.slice(2);
if (args.includes('new-tab')) {
  // Closing the session can interrupt the action's reply without a nonzero exit.
  writeFileSync(join(root, 'detach'), '');
} else if (args.includes('action')) {
  if (!existsSync(join(root, 'viewer-dir')) || existsSync(join(root, 'detach'))) process.exit(1);
  console.log('[]');
} else if (args[0] === 'kill-session') {
  appendFileSync(join(root, 'trace'), 'viewer cleanup\\n');
} else if (args[0] === '--config') {
  writeFileSync(join(root, 'viewer-dir'), dirname(args[1]));
  const timer = setInterval(() => {
    if (!existsSync(join(root, 'detach'))) return;
    setTimeout(() => writeFileSync(join(root, 'detached'), ''), 75);
    clearInterval(timer);
  }, 20);
}
`, { mode: 0o700 });
  writeFileSync(join(root, 'provision-local.mjs'), `import { appendFileSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const root = process.env.GAIA_TEST_FIXTURE;
const record = (event) => appendFileSync(join(root, 'trace'), event + '\\n');
let stopping = false;
process.on('SIGTERM', () => { stopping = true; record('shutdown'); });
writeFileSync(join(root, 'running'), '');
const timer = setInterval(() => {
  if (!stopping || !existsSync(join(root, 'release'))) return;
  record('restored');
  clearInterval(timer);
}, 20);
`);
  const outer = spawn(process.execPath, ['--input-type=module', '-e', `
    import { runDevDashboard } from './dev-dashboard.mjs';
    await runDevDashboard(process.cwd(), { viewer: process.cwd() + '/viewer', context: {} });
  `], { cwd: root, env: { ...process.env, GAIA_TEST_FIXTURE: root, TMPDIR: root }, stdio: 'ignore' });
  const closed = once(outer, 'close');
  t.after(async () => {
    writeFileSync(join(root, 'detach'), '');
    writeFileSync(join(root, 'release'), '');
    outer.kill('SIGTERM');
    await closed;
    rmSync(checkout, { recursive: true, force: true });
  });

  await until(() => existsSync(join(root, 'running')));
  const runtimeDir = readFileSync(join(root, 'viewer-dir'), 'utf8');
  if (external) {
    outer.kill('SIGTERM');
    await until(() => readTrace().includes('shutdown'));
    outer.kill('SIGINT');
    writeFileSync(join(root, 'detach'), '');
  } else {
    writeFileSync(join(runtimeDir, 'status.json'), JSON.stringify({
      tenants: [{ slug: 'recette-alpe', project: 'gaia-local-0123456789abcdef-recette-alpe' }],
    }));
  }
  await until(() => existsSync(join(root, 'detached')));
  await until(() => readTrace().includes('shutdown'));
  assert.equal(readTrace(), 'shutdown\n');
  assert(existsSync(runtimeDir));
  writeFileSync(join(root, 'release'), '');
  assert.deepEqual(await closed, [0, null]);
  assert.equal(readTrace(), 'shutdown\nrestored\nviewer cleanup\n');
  assert(!existsSync(runtimeDir));
}

test('a signal racing with viewer detach waits for one graceful restoration before cleanup',
  (t) => raceShutdown(t, true));

test('quitting during a background tab creation does not turn graceful shutdown into a failure',
  (t) => raceShutdown(t, false));
