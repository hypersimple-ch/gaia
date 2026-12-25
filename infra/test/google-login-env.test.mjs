import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:https';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync,
  rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { localGoogleBrokerSocketDir } from '../../packages/provisioning/src/broker-origin.js';
import { localEnv } from '../provision-common.mjs';

const googleKeys = ['GOOGLE_LOGIN_ENABLED', 'GOOGLE_LOGIN_CLIENT_ID', 'GOOGLE_LOGIN_CLIENT_SECRET',
  'GAIA_GOOGLE_LOGIN_BROKER_ORIGIN', 'GAIA_GOOGLE_BROKER_TRANSPORT'];

// Records every Compose invocation with the environment it would resolve the tenant from.
const fakeDocker = [
  "import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';",
  "const args = process.argv.slice(2);",
  "if (args[0] === 'compose') {",
  `  const env = Object.fromEntries(${JSON.stringify(googleKeys)}`,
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
  const shared = join(checkout, 'packages/provisioning/src');
  mkdirSync(shared, { recursive: true });
  copyFileSync(new URL('../../packages/provisioning/src/broker-origin.js', import.meta.url), join(shared, 'broker-origin.js'));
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

test('provisioning passes only the shared broker origin and never uses legacy tenant OAuth credentials', async (t) => {
  const f = await fixture(t);
  const legacy = 'GOOGLE_LOGIN_ENABLED=true\nGOOGLE_LOGIN_CLIENT_ID=tenant-client\nGOOGLE_LOGIN_CLIENT_SECRET=tenant-secret\nPOSTGRES_PASSWORD=replaced\n';
  writeFileSync(f.googleFile, legacy, { mode: 0o600 });
  const brokerOrigin = 'https://gaia.example.test';
  const result = await f.run('provision', {
    GAIA_GOOGLE_LOGIN_BROKER_ORIGIN: brokerOrigin,
    GOOGLE_LOGIN_ENABLED: 'true', GOOGLE_LOGIN_CLIENT_ID: 'shell-client', GOOGLE_LOGIN_CLIENT_SECRET: 'shell-secret',
  });
  assert.equal(result.status, 0, result.stderr);
  const recreated = f.composeCalls().find((call) => call.args.includes('up') && call.args.includes('-d'));
  assert.deepEqual(recreated.env, {});
  assert.deepEqual(recreated.args.flatMap((argument, index) => argument === '--env-file' ? [recreated.args[index + 1]] : []), [join(f.path, '.env')]);
  assert.equal(readFileSync(f.googleFile, 'utf8'), legacy);
  assert.equal(readFileSync(join(f.path, '.env'), 'utf8'), localEnv({ ...f.state, googleLoginBrokerOrigin: brokerOrigin }));
  assert.equal(readFileSync(join(f.path, 'local.yaml'), 'utf8').includes('GAIA_GOOGLE_BROKER_TRANSPORT'), false);
  const again = await f.run('provision');
  assert.equal(again.status, 0, again.stderr);
  assert.equal(JSON.parse(readFileSync(join(f.path, 'state.json'), 'utf8')).googleLoginBrokerOrigin, brokerOrigin);
});

test('local HTTP broker origin wires local transport into local.yaml while scrubbing shell overrides', async (t) => {
  const f = await fixture(t);
  const localOrigin = 'http://localhost:41999';
  const uid = process.getuid();
  const socketDir = process.platform === 'linux' ? localGoogleBrokerSocketDir(localOrigin, uid) : undefined;
  const existed = socketDir ? existsSync(socketDir) : false;
  if (socketDir && !existed) t.after(() => rmSync(socketDir, { recursive: true, force: true }));
  const result = await f.run('provision', {
    GAIA_GOOGLE_LOGIN_BROKER_ORIGIN: localOrigin,
    GAIA_GOOGLE_BROKER_TRANSPORT: 'unix:/tmp/evil.sock',
  });
  assert.equal(result.status, 0, result.stderr);
  const recreated = f.composeCalls().find((call) => call.args.includes('up') && call.args.includes('-d'));
  assert.deepEqual(recreated.env, {});
  const localYaml = readFileSync(join(f.path, 'local.yaml'), 'utf8');
  if (process.platform === 'linux') {
    assert.match(localYaml, /GAIA_GOOGLE_BROKER_TRANSPORT: unix:\/run\/gaia-google-broker\/broker\.sock/);
    assert.match(localYaml, /create_host_path: false/);
    assert.match(localYaml, /group_add:/);
    assert.ok(localYaml.includes(`source: ${socketDir}`));
    assert.equal(statSync(`/tmp/gaia-local-${uid}`).mode & 0o777, 0o700);
    assert.equal(statSync(socketDir).mode & 0o777, 0o750);
  } else {
    assert.match(localYaml, /GAIA_GOOGLE_BROKER_TRANSPORT: http:\/\/host\.docker\.internal:41999/);
  }
});
