import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

const slug = 'recette-test';
const suffix = 'localhost';
const project = 'gaia-local-0123456789abcdef-recette-test';

async function until(check, attempts = 400) {
  for (let i = 0; i < attempts && !check(); i++) await sleep(25);
  assert(check(), 'timed out waiting for the fixture process');
}

function write(file, content, mode) {
  writeFileSync(file, content, ...(mode ? [{ mode }] : []));
}

// Builds a disposable checkout containing the real orchestration module plus fixture
// children: a docker shim, a stub provisioner, a stub provider console and a stub
// tenant lifecycle that traces its calls. Returns handles for driving one devAll run.
function devAllFixture(t, { provider = 'ready', resumeHang = false, preabort = false } = {}) {
  const fixture = mkdtempSync(join(tmpdir(), 'gaia-dev-all-'));
  const root = join(fixture, 'tenants');
  mkdirSync(join(root, slug), { recursive: true });
  mkdirSync(join(fixture, 'dashboard'), { recursive: true });
  mkdirSync(join(fixture, 'bin'), { recursive: true });
  mkdirSync(join(fixture, 'infra'), { recursive: true });
  mkdirSync(join(fixture, 'scripts'), { recursive: true });
  write(join(fixture, 'trace'), '');
  for (const file of ['dev-all.mjs', 'dev-dashboard-log.mjs', 'dev-dashboard-state.mjs', 'provision-common.mjs']) {
    copyFileSync(new URL(`../${file}`, import.meta.url), join(fixture, 'infra', file));
  }
  const shared = join(fixture, 'packages/provisioning/src');
  mkdirSync(shared, { recursive: true });
  copyFileSync(new URL('../../packages/provisioning/src/broker-origin.js', import.meta.url), join(shared, 'broker-origin.js'));
  write(join(root, slug, 'state.json'), JSON.stringify({
    ready: true, image: 'gaia-tenant:local', project, port: 41000,
    origin: `https://${slug}.${suffix}:41000`,
  }));
  write(join(fixture, 'bin', 'docker'), `#!/usr/bin/env node
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
appendFileSync(join(process.env.GAIA_TEST_FIXTURE, 'trace'), 'docker ' + process.argv[2] + '\\n');
const args = process.argv.slice(2);
if (args[0] === 'build') console.log('sha256:' + 'a'.repeat(64));
else if (args[0] === 'tag') {}
else if (args[0] === 'ps') {
  const project = process.env.GAIA_TEST_PROJECT;
  for (const service of ['gateway', 'backend', 'web', 'postgres']) {
    console.log(JSON.stringify([project, service, 'b'.repeat(64), 'running', 'Up 1 second']));
  }
}
`, 0o700);
  write(join(fixture, 'infra', 'dev-tenants-lifecycle.mjs'), `import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
const trace = (event) => appendFileSync(join(process.env.GAIA_TEST_FIXTURE, 'trace'), event + '\\n');
export async function servingTenantUrls() { return []; }
export async function pauseTenants(root, tenantSuffix) { trace('pause ' + tenantSuffix); }
export async function resumeTenants(root, signal) {
  trace('resume-start');
  if (process.env.GAIA_TEST_RESUME_HANG) {
    await new Promise((done) => signal.addEventListener('abort', done, { once: true }));
  }
  trace('resume aborted=' + Boolean(signal?.aborted));
}
export async function recoverTenants(root, suffix, signal) {
  trace('recover ' + suffix);
  await resumeTenants(root, signal);
  return { ready: [], failures: [] };
}
`);
  write(join(fixture, 'infra', 'provision-local.mjs'), `import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const fixture = process.env.GAIA_TEST_FIXTURE;
const trace = (event) => appendFileSync(join(fixture, 'trace'), event + '\\n');
const slug = process.argv[3];
writeFileSync(join(fixture, 'worker.pid'), String(process.pid));
trace('worker ' + slug);
process.on('SIGTERM', () => { trace('worker-exit ' + slug); process.exit(0); });
setInterval(() => {}, 1000);
`);
  write(join(fixture, 'scripts', 'console.mjs'), `import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const fixture = process.env.GAIA_TEST_FIXTURE;
const trace = (event) => appendFileSync(join(fixture, 'trace'), event + '\\n');
writeFileSync(join(fixture, 'provider.pid'), String(process.pid));
process.on('SIGTERM', () => { trace('provider-exit'); process.exit(0); });
if (process.env.GAIA_TEST_PROVIDER === 'bind-failure') {
  trace('bind-failure');
  process.exit(1);
}
const announce = () => {
  trace('provider-ready');
  try { process.send?.({ type: 'gaia-provider-ready' }); } catch {}
};
setTimeout(announce, 30);
setTimeout(announce, 130); // A repeated readiness signal must stay idempotent.
setInterval(() => {}, 1000);
`);
  write(join(fixture, 'run.mjs'), `import { appendFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { devAll } from './infra/dev-all.mjs';
const fixture = process.env.GAIA_TEST_FIXTURE;
const trace = (event) => appendFileSync(join(fixture, 'trace'), event + '\\n');
const options = {
  dashboardDir: join(fixture, 'dashboard'),
  tenantSuffix: process.env.GAIA_TEST_SUFFIX,
  onReady: () => trace('onReady'),
  onStopping: () => trace('onStopping'),
};
if (process.env.GAIA_TEST_PREABORT) options.signal = AbortSignal.abort('stop');
else if (process.env.GAIA_TEST_SIGNAL) {
  const controller = new AbortController();
  options.signal = controller.signal;
  const poll = setInterval(() => {
    if (!existsSync(join(fixture, 'abort'))) return;
    clearInterval(poll);
    controller.abort();
  }, 20);
  poll.unref();
}
await devAll(join(fixture, 'tenants'), options);
`);
  const child = spawn(process.execPath, ['run.mjs'], {
    cwd: fixture,
    env: {
      ...process.env, GAIA_TEST_FIXTURE: fixture, GAIA_TEST_SUFFIX: suffix,
      GAIA_TEST_PROJECT: project, GAIA_TEST_PROVIDER: provider, GAIA_TEST_RESUME_HANG: resumeHang ? '1' : '',
      GAIA_TEST_PREABORT: preabort ? '1' : '', GAIA_TEST_SIGNAL: !preabort ? '1' : '',
      PATH: `${join(fixture, 'bin')}:${process.env.PATH}`,
    },
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
  });
  const messages = [];
  child.on('message', (message) => messages.push(message));
  const closed = once(child, 'close');
  const readTrace = () => readFileSync(join(fixture, 'trace'), 'utf8');
  t.after(async () => {
    write(join(fixture, 'abort'), '');
    for (const file of ['provider.pid', 'worker.pid']) {
      try { process.kill(Number(readFileSync(join(fixture, file), 'utf8')), 'SIGKILL'); } catch {}
    }
    child.kill('SIGKILL');
    await closed.catch(() => {});
    rmSync(fixture, { recursive: true, force: true });
  });
  return { child, closed, messages, readTrace, fixture };
}

test('a ready provider resumes paused tenants, reports readiness and pauses on quit', async (t) => {
  const { child, closed, messages, readTrace } = devAllFixture(t);
  await until(() => readTrace().includes('onReady'));
  await until(() => readTrace().includes(`worker ${slug}`));
  await until(() => readTrace().includes('resume aborted=false'));
  assert.equal(messages.filter(({ type }) => type === 'gaia-dev-ready').length, 1);

  child.kill('SIGTERM');
  await until(() => readTrace().includes(`pause ${suffix}`));
  const [code, exitSignal] = await closed;
  assert.deepEqual([code, exitSignal], [0, null]);
  const trace = readTrace();
  assert(trace.indexOf('provider-ready') < trace.indexOf(`recover ${suffix}`));
  assert(trace.includes(`recover ${suffix}`));
  assert(trace.indexOf('provider-ready') < trace.indexOf('docker build'));
  assert(trace.indexOf('provider-ready') < trace.indexOf('onReady'));
  assert(trace.indexOf('worker-exit') < trace.indexOf(`pause ${suffix}`),
    'tenants pause only after the dev worker is gone');
  assert.equal(messages.filter(({ type }) => type === 'gaia-dev-stopping').length, 1);
  // The duplicated provider readiness signal must not fire a second notification.
  assert.equal([...trace.matchAll(/onReady/g)].length, 1);
});

test('a provider that fails to bind leaves the tenants untouched and reports failure', async (t) => {
  const { child, closed, messages, readTrace } = devAllFixture(t, { provider: 'bind-failure' });
  const [code] = await closed;
  assert.equal(code, 1);
  const trace = readTrace();
  assert(trace.includes('onStopping'));
  assert(!trace.includes('provider-ready'));
  assert(!trace.includes('resume'));
  assert(!trace.includes('recover'));
  assert(!trace.includes('docker '));
  assert(!trace.includes(`pause ${suffix}`));
  assert(!messages.some(({ type }) => type === 'gaia-dev-ready'));
});

test('an already aborted parent signal stops devAll before any docker call', async (t) => {
  const { closed, messages, readTrace } = devAllFixture(t, { preabort: true });
  const [code] = await closed;
  assert.equal(code, 0);
  assert.equal(readTrace(), 'onStopping\n');
  assert.deepEqual(messages, [{ type: 'gaia-dev-stopping' }]);
});

test('an aborted parent signal during a resume stops cleanly and still pauses', async (t) => {
  const { child, closed, messages, readTrace, fixture } = devAllFixture(t, { resumeHang: true });
  await until(() => readTrace().includes('resume-start'));
  write(join(fixture, 'abort'), '');
  const [code] = await closed;
  const trace = readTrace();
  assert.equal(code, 0);
  assert(trace.includes('resume aborted=true'));
  assert(trace.includes(`pause ${suffix}`));
  assert(trace.indexOf('provider-exit') < trace.indexOf(`pause ${suffix}`),
    'tenants pause only after the provider console is gone');
  assert(messages.some(({ type }) => type === 'gaia-dev-stopping'));
});


test('a first provisioning command waits for the cold image without holding its tenant lock', async (t) => {
  const fixture = mkdtempSync(join(tmpdir(), 'gaia-cold-provision-'));
  const root = join(fixture, 'tenants');
  mkdirSync(root, { mode: 0o700 });
  const rootLock = join(root, '.lock');
  const holder = spawn('flock', ['-F', rootLock, 'sleep', '60'], { stdio: 'ignore' });
  const holderDone = once(holder, 'close');
  t.after(async () => {
    holder.kill();
    await holderDone;
    rmSync(fixture, { recursive: true, force: true });
  });
  await until(() => spawnSync('flock', ['-n', rootLock, 'true']).status === 1);
  const script = join(fixture, 'provision.mjs');
  write(script, `import { run } from ${JSON.stringify(new URL('../provision-common.mjs', import.meta.url).href)};
await run(import.meta.url, ${JSON.stringify(root)}, {
  provision(root, slug) { console.log(JSON.stringify({slug})); }
}, { perSlug: true, rootLockedOperations: ['provision'], waitForLocalImage: true });
`);
  const child = spawn(process.execPath, [script], { stdio: ['pipe', 'pipe', 'pipe'] });
  const done = once(child, 'close');
  t.after(async () => { child.kill(); await done; });
  let output = '', errors = '';
  child.stdout.on('data', chunk => { output += chunk; });
  child.stderr.on('data', chunk => { errors += chunk; });
  child.stdin.end(JSON.stringify({ slug }));
  // The old provisioner acquires this lock before blocking on the build's
  // root lock. The managed first request must leave it available.
  await sleep(500);
  assert.equal(spawnSync('flock', ['-n', join(root, `.${slug}.lock`), 'true']).status, 0);
  assert.equal(output, '');
  holder.kill();
  assert.deepEqual(await done, [0, null], errors);
  assert.deepEqual(JSON.parse(output), { slug });
});
