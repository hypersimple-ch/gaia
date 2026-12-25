import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

const slug = 'recette-test';
const suffix = 'wt-abc123.localhost';
const project = 'gaia-local-0123456789abcdef-recette-test';

async function until(check, attempts = 400) {
  for (let i = 0; i < attempts && !check(); i++) await sleep(25);
  assert(check(), 'timed out waiting for the fixture process');
}

function write(file, content, mode) {
  writeFileSync(file, content, ...(mode ? [{ mode }] : []));
}

function devBrokerFixture(t, { providerOrigin, extraEnv = {} }) {
  const fixture = mkdtempSync(join(tmpdir(), 'gaia-dev-broker-'));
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
const args = process.argv.slice(2);
if (args[0] === 'build') {
  console.log('sha256:' + 'a'.repeat(64));
} else if (args[0] === 'tag') {
} else if (args[0] === 'ps') {
  const project = process.env.GAIA_TEST_PROJECT;
  for (const service of ['gateway', 'backend', 'web', 'postgres']) {
    console.log(JSON.stringify([project, service, 'b'.repeat(64), 'running', 'Up 1 second']));
  }
}
`, 0o700);

  write(join(fixture, 'infra', 'dev-tenants-lifecycle.mjs'), `
export async function servingTenantUrls() { return []; }
export async function pauseTenants() {}
export async function recoverTenants() { return { ready: [], failures: [] }; }
`);

  write(join(fixture, 'scripts', 'console.mjs'), `import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
const fixture = process.env.GAIA_TEST_FIXTURE;
writeFileSync(join(fixture, 'provider.pid'), String(process.pid));
writeFileSync(join(fixture, 'console-env.json'), JSON.stringify({
  GAIA_GOOGLE_LOGIN_BROKER_ORIGIN: process.env.GAIA_GOOGLE_LOGIN_BROKER_ORIGIN ?? null,
  GOOGLE_LOGIN_CLIENT_SECRET: process.env.GOOGLE_LOGIN_CLIENT_SECRET ?? null,
  GOOGLE_TOOLS_CLIENT_SECRET: process.env.GOOGLE_TOOLS_CLIENT_SECRET ?? null,
}));
process.on('SIGTERM', () => process.exit(0));
process.send?.({ type: 'gaia-provider-ready' });
setInterval(() => {}, 1000);
`);

  write(join(fixture, 'infra', 'provision-local.mjs'), `import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const fixture = process.env.GAIA_TEST_FIXTURE;
writeFileSync(join(fixture, 'worker.pid'), String(process.pid));
writeFileSync(join(fixture, 'worker-env.json'), JSON.stringify({
  GAIA_DEV_GOOGLE_BROKER_ORIGIN: process.env.GAIA_DEV_GOOGLE_BROKER_ORIGIN ?? null,
  GAIA_GOOGLE_BROKER_TRANSPORT: process.env.GAIA_GOOGLE_BROKER_TRANSPORT ?? null,
  GOOGLE_LOGIN_CLIENT_SECRET: process.env.GOOGLE_LOGIN_CLIENT_SECRET ?? null,
  GOOGLE_TOOLS_CLIENT_SECRET: process.env.GOOGLE_TOOLS_CLIENT_SECRET ?? null,
}));
appendFileSync(join(fixture, 'trace'), 'worker\\n');
process.on('SIGTERM', () => process.exit(0));
setInterval(() => {}, 1000);
`);

  write(join(fixture, 'run.mjs'), `import { devAll } from './infra/dev-all.mjs';
await devAll(${JSON.stringify(root)}, {
  dashboardDir: ${JSON.stringify(join(fixture, 'dashboard'))},
  tenantSuffix: ${JSON.stringify(suffix)},
  providerOrigin: ${JSON.stringify(providerOrigin)},
});
`);

  const env = {
    ...process.env,
    GAIA_TEST_FIXTURE: fixture,
    GAIA_TEST_PROJECT: project,
    GOOGLE_LOGIN_CLIENT_SECRET: 'login-secret-value',
    GOOGLE_TOOLS_CLIENT_SECRET: 'tools-secret-value',
    GAIA_GOOGLE_BROKER_TRANSPORT: 'unix:/tmp/evil.sock',
    PATH: `${join(fixture, 'bin')}:${process.env.PATH}`,
    ...extraEnv,
  };
  if (!('GAIA_GOOGLE_LOGIN_BROKER_ORIGIN' in extraEnv)) delete env.GAIA_GOOGLE_LOGIN_BROKER_ORIGIN;

  const child = spawn(process.execPath, ['run.mjs'], {
    cwd: fixture,
    env,
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
  });
  const closed = once(child, 'close');
  const readTrace = () => readFileSync(join(fixture, 'trace'), 'utf8');
  t.after(async () => {
    for (const file of ['provider.pid', 'worker.pid']) {
      try { process.kill(Number(readFileSync(join(fixture, file), 'utf8')), 'SIGKILL'); } catch {}
    }
    child.kill('SIGKILL');
    await closed.catch(() => {});
    rmSync(fixture, { recursive: true, force: true });
  });
  return { child, closed, fixture, readTrace };
}

test('devAll injects providerOrigin dynamically without leaking secrets or shell transport overrides', async (t) => {
  const providerOrigin = 'http://console.wt-abc123.localhost:11782';
  const { child, closed, fixture, readTrace } = devBrokerFixture(t, { providerOrigin });
  await until(() => readTrace().includes('worker'));

  const consoleEnv = JSON.parse(readFileSync(join(fixture, 'console-env.json'), 'utf8'));
  assert.deepEqual(consoleEnv, {
    GAIA_GOOGLE_LOGIN_BROKER_ORIGIN: providerOrigin,
    GOOGLE_LOGIN_CLIENT_SECRET: 'login-secret-value',
    GOOGLE_TOOLS_CLIENT_SECRET: 'tools-secret-value',
  });

  const workerEnv = JSON.parse(readFileSync(join(fixture, 'worker-env.json'), 'utf8'));
  assert.equal(workerEnv.GAIA_DEV_GOOGLE_BROKER_ORIGIN, providerOrigin);
  assert.equal(workerEnv.GAIA_GOOGLE_BROKER_TRANSPORT, null);
  assert.equal(workerEnv.GOOGLE_LOGIN_CLIENT_SECRET, null);
  assert.equal(workerEnv.GOOGLE_TOOLS_CLIENT_SECRET, null);

  child.kill('SIGTERM');
  const [code, exitSignal] = await closed;
  assert.deepEqual([code, exitSignal], [0, null]);
});

test('devAll honors explicit GAIA_GOOGLE_LOGIN_BROKER_ORIGIN for console and worker', async (t) => {
  const explicitOrigin = 'https://tunnel.example.test';
  const { child, closed, fixture, readTrace } = devBrokerFixture(t, {
    providerOrigin: 'http://console.wt-abc123.localhost:11782',
    extraEnv: { GAIA_GOOGLE_LOGIN_BROKER_ORIGIN: explicitOrigin },
  });
  await until(() => readTrace().includes('worker'));

  const consoleEnv = JSON.parse(readFileSync(join(fixture, 'console-env.json'), 'utf8'));
  assert.equal(consoleEnv.GAIA_GOOGLE_LOGIN_BROKER_ORIGIN, explicitOrigin);

  const workerEnv = JSON.parse(readFileSync(join(fixture, 'worker-env.json'), 'utf8'));
  assert.equal(workerEnv.GAIA_DEV_GOOGLE_BROKER_ORIGIN, explicitOrigin);
  assert.equal(workerEnv.GAIA_GOOGLE_BROKER_TRANSPORT, null);

  child.kill('SIGTERM');
  const [code, exitSignal] = await closed;
  assert.deepEqual([code, exitSignal], [0, null]);
});
