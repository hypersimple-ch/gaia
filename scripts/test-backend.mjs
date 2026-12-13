import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { constants } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { requireLocalDocker } from './local-docker.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const backend = join(root, 'apps/backend');
const name = `gaia-backend-test-${randomUUID()}`;
let interrupted;
let active;
let created = false;

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    interrupted ??= signal;
    if (active?.pid) {
      try { process.kill(-active.pid, signal); }
      catch (error) { if (error.code !== 'ESRCH') throw error; }
    }
  });
}

function checkInterrupted() {
  if (interrupted) throw new Error(`Interrupted by ${interrupted}`);
}

function run(command, args, { cwd = root, capture = false, cancellable = false, env = process.env } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env, detached: true, stdio: ['ignore', capture ? 'pipe' : 'inherit', 'inherit'] });
    if (cancellable) active = child;
    let output = '';
    child.stdout?.on('data', chunk => { output += chunk; });
    child.once('error', error => {
      if (active === child) active = undefined;
      reject(error);
    });
    child.once('close', (code, signal) => {
      if (active === child) active = undefined;
      resolve({ code: code ?? 128 + constants.signals[signal], output: output.trim() });
    });
  });
}

async function checked(command, args, options) {
  const result = await run(command, args, options);
  if (result.code !== 0) throw new Error(`${command} ${args[0]} failed (${result.code})`);
  return result.output;
}

try {
  const selectors = process.argv.slice(2);
  // `--web` runs only the browser recipes of the chat and the catalogue, as the CI does: one at a time,
  // since each starts its own Next.js dev server in this checkout.
  const webRecipes = selectors.length === 1 && selectors[0] === '--web';
  const suites = selectors.length ? (await readdir(join(backend, 'test'))).filter(file => !file.startsWith('.') && file.endsWith('.test.mjs')).sort() : [];
  const selected = selectors.length === 1 && !webRecipes ? suites.find(file => file === `${selectors[0]}.test.mjs`) : undefined;
  if (selectors.length && !webRecipes && !selected) throw new Error(`Unknown backend suite selection: ${selectors.join(' ')}. Available: --web, ${suites.map(file => file.slice(0, -9)).join(', ')}`);
  requireLocalDocker(process.env);
  await checked('pnpm', ['--filter', '@gaia/backend...', 'run', 'build'], { cancellable: true });
  checkInterrupted();
  // Docker chooses a free loopback port atomically; the container and its anonymous volume belong only to this invocation.
  const password = randomUUID();
  await checked('docker', ['create', '--name', name, '-e', `POSTGRES_PASSWORD=${password}`, '-p', '127.0.0.1::5432', 'postgres:17-alpine'], { capture: true });
  created = true;
  checkInterrupted();
  await checked('docker', ['start', name], { capture: true });
  const deadline = Date.now() + 60_000;
  while (true) {
    checkInterrupted();
    const ready = await run('docker', ['exec', name, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres'], { capture: true });
    if (ready.code === 0) break;
    if (Date.now() >= deadline) throw new Error('PostgreSQL readiness timed out');
    await sleep(250);
  }
  const endpoint = await checked('docker', ['port', name, '5432/tcp'], { capture: true });
  if (!/^127\.0\.0\.1:\d+$/.test(endpoint)) throw new Error(`Unexpected PostgreSQL endpoint: ${endpoint}`);
  checkInterrupted();
  const databaseUrl = `postgresql://postgres:${password}@${endpoint}/postgres`;
  // The web recipes need `--web`, which runs them one at a time: an exported switch must not start them in parallel.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(PG[A-Z]+|DATABASE_URL|TEST_DATABASE_URL|NODE_TEST_CONTEXT|GAIA_CHAT_WEB_RECIPE|GAIA_CATALOGUE_WEB_RECIPE)$/.test(key)));
  env.TEST_DATABASE_URL = databaseUrl;
  if (webRecipes) Object.assign(env, { GAIA_CHAT_WEB_RECIPE: 'yes', GAIA_CATALOGUE_WEB_RECIPE: 'yes' });
  const [command, args] = webRecipes
    ? [process.execPath, ['--test', '--test-concurrency=1', '--test-name-pattern=^web\\b', ...suites.map(file => join('test', file))]]
    : selected ? [process.execPath, ['--test', join('test', selected)]] : ['pnpm', ['run', 'test']];
  process.exitCode = (await run(command, args, { cwd: backend, env, cancellable: true })).code;
} catch (error) {
  console.error(`Backend test setup failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  if (created) {
    try { await checked('docker', ['rm', '-f', '-v', name], { capture: true }); }
    catch (error) {
      console.error(`Backend test cleanup failed: ${error.message}`);
      process.exitCode ||= 1;
    }
  }
  if (interrupted) process.exitCode = interrupted === 'SIGINT' ? 130 : 143;
}
