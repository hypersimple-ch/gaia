import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:https';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync,
  rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { localEnv } from '../provision-common.mjs';

const googleKeys = ['GOOGLE_LOGIN_ENABLED', 'GOOGLE_LOGIN_CLIENT_ID', 'GOOGLE_LOGIN_CLIENT_SECRET'];

// Records every Compose invocation with the environment it would resolve the tenant from.
const fakeDocker = [
  "import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';",
  "const args = process.argv.slice(2);",
  "if (args[0] === 'compose') {",
  "  const env = Object.fromEntries(['GOOGLE_LOGIN_ENABLED', 'GOOGLE_LOGIN_CLIENT_ID', 'GOOGLE_LOGIN_CLIENT_SECRET']",
  "    .filter((key) => process.env[key] !== undefined).map((key) => [key, process.env[key]]));",
  "  appendFileSync(process.env.GAIA_TEST_INVOCATIONS, JSON.stringify({ args, env }) + '\\n');",
  "}",
  "if (args[0] === 'compose' && args.includes('ps')) console.log('web-container');",
].join('\n');

async function fixture(t) {
  const checkout = mkdtempSync(join(tmpdir(), 'gaia google-env-'));
  const infra = join(checkout, 'infra');
  mkdirSync(infra);
  const source = new URL('../', import.meta.url);
  for (const name of readdirSync(source)) {
    if (name.endsWith('.mjs') || name === 'tenant.compose.yaml' || name === 'Caddyfile') {
      copyFileSync(new URL(name, source), join(infra, name));
    }
  }
  const root = join(checkout, 'tenants');
  mkdirSync(root, { mode: 0o700 });
  const bin = join(checkout, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'docker'), '#!/bin/sh\nexec "$GAIA_TEST_NODE" "$GAIA_TEST_DOCKER" "$@"\n');
  chmodSync(join(bin, 'docker'), 0o755);
  writeFileSync(join(infra, 'fake-docker.mjs'), fakeDocker);
  const invocations = join(checkout, 'invocations.jsonl');
  writeFileSync(invocations, '');

  // The provisioner trusts only the CA of its state directory.
  const ca = join(root, 'ca.crt');
  const key = join(root, 'ca.key');
  const generated = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
    '-subj', '/CN=societe-a.localhost', '-addext', 'subjectAltName=DNS:societe-a.localhost',
    '-keyout', key, '-out', ca], { stdio: 'ignore' });
  assert.equal(generated.status, 0);
  const server = createServer({ key: readFileSync(key), cert: readFileSync(ca) }, (request, response) => {
    response.writeHead(200);
    response.end();
  });
  server.listen(0);
  await once(server, 'listening');
  t.after(() => new Promise((done) => server.close(done)));

  const slug = 'societe-a';
  const port = server.address().port;
  const state = { ready: true, image: 'gaia-tenant:local', project: `gaia-local-0123456789abcdef-${slug}`,
    port, origin: `https://${slug}.localhost:${port}`, databasePassword: 'db', authSecret: 'auth',
    provisionSecret: 'provision', directory: join(root, slug) };
  const path = join(root, slug);
  mkdirSync(path, { mode: 0o700 });
  writeFileSync(join(path, 'state.json'), JSON.stringify(state), { mode: 0o600 });
  writeFileSync(join(path, '.env'), localEnv(state), { mode: 0o600 });
  t.after(() => rmSync(checkout, { recursive: true, force: true }));

  const googleFile = join(path, 'google-login.env');
  // Async: a synchronous child would block this process and its HTTPS stub.
  const run = (operation, environment = {}) => new Promise((resolve) => {
    // Provisioning reads its slug from stdin, like the provider console does.
    const child = spawn(process.execPath, [join(infra, 'provision-local.mjs'),
      ...(operation === 'provision' ? [] : [operation, slug])], {
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, GAIA_LOCAL_STATE_DIR: root,
        GAIA_TEST_NODE: process.execPath, GAIA_TEST_DOCKER: join(infra, 'fake-docker.mjs'),
        GAIA_TEST_INVOCATIONS: invocations,
        ...Object.fromEntries(googleKeys.map((name) => [name, undefined])), ...environment },
    });
    let stderr = '';
    child.stdin.end(operation === 'provision' ? JSON.stringify({ slug }) : undefined);
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('close', (status) => resolve({ status, stderr }));
  });
  const composeCalls = () => readFileSync(invocations, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
  return { run, composeCalls, googleFile, path, state };
}

test('tenant Google settings come from a private per-tenant file that the controller shell never overrides and provisioning preserves', async (t) => {
  const f = await fixture(t);
  const settings = 'GOOGLE_LOGIN_ENABLED=true\nGOOGLE_LOGIN_CLIENT_ID=tenant-client\nGOOGLE_LOGIN_CLIENT_SECRET=tenant-secret\n';
  writeFileSync(f.googleFile, settings, { mode: 0o600 });
  const env = readFileSync(join(f.path, '.env'), 'utf8');

  const updated = await f.run('update-web', {
    GOOGLE_LOGIN_ENABLED: 'false', GOOGLE_LOGIN_CLIENT_ID: 'shell-client', GOOGLE_LOGIN_CLIENT_SECRET: 'shell-secret',
  });
  assert.equal(updated.status, 0, updated.stderr);
  const [ps, up] = f.composeCalls();
  assert.deepEqual([ps.env, up.env], [{}, {}]);
  const envFiles = (call) => call.args.flatMap((argument, index) => argument === '--env-file' ? [call.args[index + 1]] : []);
  assert.deepEqual(envFiles(up), [join(f.path, '.env'), f.googleFile]);
  assert.equal(readFileSync(f.googleFile, 'utf8'), settings);
  assert.equal(readFileSync(join(f.path, '.env'), 'utf8'), env);

  const provisioned = await f.run('provision', { GOOGLE_LOGIN_ENABLED: 'true' });
  assert.equal(provisioned.status, 0, provisioned.stderr);
  const recreated = f.composeCalls().find((call) => call.args.includes('up') && call.args.includes('-d') && !call.args.includes('--no-deps'));
  assert.deepEqual(recreated.env, {});
  assert.ok(envFiles(recreated).includes(f.googleFile));
  assert.equal(readFileSync(f.googleFile, 'utf8'), settings);
});

test('a tenant without Google settings deploys as before', async (t) => {
  const f = await fixture(t);
  const updated = await f.run('update-web', { GOOGLE_LOGIN_ENABLED: 'true' });
  assert.equal(updated.status, 0, updated.stderr);
  assert.ok(f.composeCalls().every((call) => !call.args.includes(join(f.path, 'google-login.env')) && call.args.includes('--env-file')));
  assert.ok(!existsSync(f.googleFile));
});

test('Google settings cannot replace the generated tenant variables or be world-readable', async (t) => {
  const f = await fixture(t);
  writeFileSync(f.googleFile, 'GOOGLE_LOGIN_ENABLED=true\nPOSTGRES_PASSWORD=replaced\n', { mode: 0o600 });
  const refused = await f.run('update-web');
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /google-login\.env/);
  assert.deepEqual(f.composeCalls(), []);

  writeFileSync(f.googleFile, 'GOOGLE_LOGIN_ENABLED=true\n', { mode: 0o600 });
  chmodSync(f.googleFile, 0o644);
  const exposed = await f.run('update-web');
  assert.equal(exposed.status, 1);
  assert.match(exposed.stderr, /google-login\.env/);
  assert.deepEqual(f.composeCalls(), []);
});
