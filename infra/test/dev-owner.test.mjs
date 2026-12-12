import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, existsSync, linkSync, lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync,
  unlinkSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';
import { acquireDevOwner } from '../dev-owner.mjs';
import { acquireLock, devOwnerPaths } from '../dev-worktree.mjs';
import { spawnInTerminal } from './terminal.mjs';

const runtimeEntries = new Set();
after(() => {
  for (const path of runtimeEntries) rmSync(path, { force: true });
});

const options = {
  status: async () => ({ phase: 'running', consoleUrl: 'http://localhost:3100/',
    tenantUrls: ['https://fixture.localhost:23100/'] }),
  stop() { throw new Error('unexpected stop'); },
};

function checkout(t) {
  // An owner reports its canonical checkout, and macOS reaches its temporary directory through a link.
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'gaia-owner-test-')));
  const { socket, owner, launch } = devOwnerPaths(root);
  for (const path of [socket, owner, launch]) runtimeEntries.add(path);
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function launch(t, root, { restart = false, tty = false } = {}) {
  const args = [process.execPath, '--input-type=module', '-e', `
    import { acquireDevOwner } from ${JSON.stringify(new URL('../dev-owner.mjs', import.meta.url).href)};
    try {
      const owner = await acquireDevOwner(process.argv[1], { restart: process.argv[2] === 'true' });
      console.log('ACQUIRED');
      await owner.close(true);
    } catch (error) {
      console.error(error.message);
      process.exitCode = error.exitCode ?? 1;
    }
  `, root, String(restart)];
  const child = tty ? spawnInTerminal(args) : spawn(args[0], args.slice(1), { stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill(); });
  let output = '';
  const prompt = Promise.withResolvers();
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (data) => {
    output += data;
    if (output.includes('Arrêter et redémarrer ce worktree ? [o/N]')) prompt.resolve(output);
  });
  const result = once(child, 'close').then(([code]) => {
    prompt.resolve(output);
    return { code, output };
  });
  return {
    result,
    async answer(answer) {
      const text = await prompt.promise;
      assert.match(text, /Arrêter et redémarrer ce worktree \? \[o\/N\]/);
      child.stdin.write(answer);
    },
    prompt: prompt.promise,
  };
}

async function control(path, method = 'GET', route = '/status') {
  return new Promise((resolve, reject) => {
    const client = request({ socketPath: path, method, path: route, agent: false }, async (response) => {
      try {
        let body = '';
        for await (const data of response) body += data;
        resolve({ code: response.statusCode, data: JSON.parse(body) });
      } catch (error) { reject(error); }
    });
    client.once('error', reject);
    client.end();
  });
}

test('a noninteractive duplicate identifies the canonical owner without stopping it', async (t) => {
  const root = checkout(t);
  const alias = join(checkout(t), 'alias');
  symlinkSync(root, alias);
  let stopped = false;
  const owner = await acquireDevOwner(root, { ...options, stop() { stopped = true; } });
  t.after(() => owner.close(true));
  const duplicate = await launch(t, alias).result;
  assert.equal(duplicate.code, 75, duplicate.output);
  assert.ok(duplicate.output.includes(root), duplicate.output);
  assert.ok(duplicate.output.includes(`PID : ${process.pid}`), duplicate.output);
  assert.match(duplicate.output, /http:\/\/localhost:3100/);
  assert.match(duplicate.output, /https:\/\/fixture\.localhost:23100/);
  assert.match(duplicate.output, /pnpm dev --restart/);
  assert.equal(stopped, false);
});

test('declining, Enter, EOF and Ctrl-C all leave the current owner running', { timeout: 8_000 }, async (t) => {
  const root = checkout(t);
  const { socket } = devOwnerPaths(root);
  let calls = 0;
  const owner = await acquireDevOwner(root, { ...options, stop() { calls++; } });
  t.after(() => owner.close(true));
  const { data: { launchId } } = await control(socket);
  for (const answer of ['non\n', '\n', '\x04', '\x03']) {
    const duplicate = launch(t, root, { tty: true });
    await duplicate.answer(answer);
    const { code, output } = await duplicate.result;
    assert.equal(code, 0, output);
    assert.ok(output.indexOf(root) < output.indexOf('Arrêter et redémarrer'), output);
    assert.doesNotMatch(output, /ACQUIRED/);
    assert.equal((await control(socket)).data.launchId, launchId);
  }
  assert.equal(calls, 0);
});

test('affirmative consent restarts only the observed checkout after cleanup', { timeout: 8_000 }, async (t) => {
  const root = checkout(t);
  const other = checkout(t);
  const startedStopping = Promise.withResolvers();
  let calls = 0;
  const owner = await acquireDevOwner(root, { ...options, stop() { calls++; startedStopping.resolve(); } });
  const independent = await acquireDevOwner(other, options);
  t.after(() => Promise.all([owner.close(true), independent.close(true)]));
  const socket = devOwnerPaths(root).socket;
  const { data: old } = await control(socket);
  const { data: neighbor } = await control(devOwnerPaths(other).socket);
  const contender = launch(t, root, { tty: true });
  await contender.answer(' OuI \n');
  await startedStopping.promise;
  const racing = await launch(t, root, { restart: true }).result;
  assert.equal(racing.code, 75, racing.output);
  assert.match(racing.output, /Un autre lancement/);
  assert.equal((await control(socket)).data.phase, 'stopping');
  assert.equal((await control(socket, 'POST', `/restart/${old.launchId}`)).code, 409);
  assert.equal(calls, 1);
  await owner.close(true);
  const { code, output } = await contender.result;
  assert.equal(code, 0, output);
  assert.match(output, /ACQUIRED/);
  assert.equal((await control(devOwnerPaths(other).socket)).data.launchId, neighbor.launchId);
});

test('stale consent does not acquire an idle checkout or stop a later owner', { timeout: 8_000 }, async (t) => {
  const root = checkout(t);
  const { socket } = devOwnerPaths(root);
  const first = await acquireDevOwner(root, options);
  t.after(() => first.close(true));
  const { data: original } = await control(socket);
  const contender = launch(t, root, { tty: true });
  await contender.prompt;
  const racing = await launch(t, root, { restart: true }).result;
  assert.equal(racing.code, 75, racing.output);
  assert.match(racing.output, /Un autre lancement/);
  await first.close(true);
  await contender.answer('y\n');
  const { code, output } = await contender.result;
  assert.equal(code, 75, output);
  assert.match(output, /a changé/);
  assert.doesNotMatch(output, /ACQUIRED/);
  let stopped = false;
  const replacement = await acquireDevOwner(root, { ...options, stop() { stopped = true; } });
  t.after(() => replacement.close(true));
  assert.notEqual((await control(socket)).data.launchId, original.launchId);
  assert.equal((await control(socket, 'POST', `/restart/${original.launchId}`)).code, 409);
  assert.equal(stopped, false);
});

test('--restart replaces an initializing owner without prompting', { timeout: 8_000 }, async (t) => {
  const root = checkout(t);
  const stopping = Promise.withResolvers();
  const owner = await acquireDevOwner(root, {
    status: async () => ({ phase: 'starting', consoleUrl: null, tenantUrls: null }),
    stop() { stopping.resolve(); },
  });
  t.after(() => owner.close(true));
  const contender = launch(t, root, { restart: true });
  await stopping.promise;
  await owner.close(true);
  const { code, output } = await contender.result;
  assert.equal(code, 0, output);
  assert.match(output, /phase : starting/);
  assert.match(output, /ACQUIRED/);
  assert.doesNotMatch(output, /Arrêter et redémarrer/);
});

test('--restart does not acquire ownership when the old owner reports failed cleanup', { timeout: 8_000 }, async (t) => {
  const root = checkout(t);
  const stopping = Promise.withResolvers();
  const owner = await acquireDevOwner(root, { ...options, stop() { stopping.resolve(); } });
  t.after(() => owner.close(false));
  const contender = launch(t, root, { restart: true });
  await stopping.promise;
  await owner.close(false);
  const { code, output } = await contender.result;
  assert.equal(code, 75, output);
  assert.match(output, /a échoué/);
  assert.doesNotMatch(output, /ACQUIRED/);
  const fresh = await launch(t, root, { restart: true }).result;
  assert.equal(fresh.code, 0, fresh.output);
  assert.match(fresh.output, /ACQUIRED/);
});

test('unavailable runtime details are reported as unknown without leaking credentials', async (t) => {
  const root = checkout(t);
  const owner = await acquireDevOwner(root, {
    ...options,
    status: async () => ({ phase: 'starting', consoleUrl: 'http://admin:secret@localhost:3100', tenantUrls: null }),
  });
  t.after(() => owner.close(true));
  const { code, output } = await launch(t, root).result;
  assert.equal(code, 75, output);
  assert.match(output, /phase : starting/);
  assert.match(output, /Console : non disponible/);
  assert.match(output, /inconnu/);
  assert.doesNotMatch(output, /secret/);
});

test('unsafe lock and socket paths fail closed without replacing files', async (t) => {
  const root = checkout(t);
  const paths = devOwnerPaths(root);
  const target = join(root, 'sentinel');
  writeFileSync(target, 'keep', { mode: 0o600 });
  linkSync(target, paths.owner);
  await assert.rejects(acquireDevOwner(root, options), { exitCode: 75, message: /Verrou.*non sûr/ });
  assert.equal(lstatSync(paths.owner).ino, lstatSync(target).ino);
  unlinkSync(paths.owner);
  symlinkSync(target, paths.socket);
  await assert.rejects(acquireDevOwner(root, options), { exitCode: 75, message: /Socket.*non sûr/ });
  assert.equal(lstatSync(paths.socket).isSymbolicLink(), true);
  assert.equal(readFileSync(target, 'utf8'), 'keep');
});

test('an unverifiable lock or live foreign socket is never taken over', async (t) => {
  const root = checkout(t);
  const paths = devOwnerPaths(root);
  const release = await acquireLock(paths.owner, true);
  t.after(release);
  await assert.rejects(acquireDevOwner(root, { ...options, restart: true }),
    { exitCode: 75, message: /Verrou.*sans propriétaire vérifiable/ });
  release();
  const foreign = createServer((req, res) => res.end(JSON.stringify({ foreign: true })));
  foreign.listen(paths.socket);
  await once(foreign, 'listening');
  t.after(() => new Promise((resolve) => foreign.close(resolve)));
  chmodSync(paths.socket, 0o600);
  await assert.rejects(acquireDevOwner(root, { ...options, restart: true }),
    { exitCode: 75, message: /Socket.*sans propriétaire vérifiable/ });
  assert.deepEqual(await control(paths.socket), { code: 200, data: { foreign: true } });
});

test('the lifetime lock holder can recover a socket left by a crashed owner', { timeout: 8_000 }, async (t) => {
  const root = checkout(t);
  const { socket } = devOwnerPaths(root);
  const child = spawn(process.execPath, ['--input-type=module', '-e', `
    import { createServer } from 'node:net';
    createServer().listen(process.argv[1], () => console.log('listening'));
  `, socket], { stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill(); });
  await once(child.stdout, 'data');
  const exited = once(child, 'close');
  child.kill('SIGKILL');
  await exited;
  assert.ok(lstatSync(socket).isSocket());
  const owner = await acquireDevOwner(root, options);
  t.after(() => owner.close(true));
  assert.equal((await control(socket)).data.checkout, root);
  assert.equal(lstatSync(socket).mode & 0o777, 0o600);
  await owner.close(true);
  assert.equal(existsSync(socket), false);
});
