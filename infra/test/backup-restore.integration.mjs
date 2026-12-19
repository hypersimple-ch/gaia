import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request as httpsRequest } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const server = fileURLToPath(new URL('../../apps/backend/dist/server.js', import.meta.url));
const caddyfile = fileURLToPath(new URL('../Caddyfile', import.meta.url));
const exporter = fileURLToPath(new URL('../export-tenant-backup.sh', import.meta.url));
const backupAgent = fileURLToPath(new URL('../backup-agent.py', import.meta.url));
const password = 'backup-restore-test-only';

function docker(args, { input, fail = false } = {}) {
  const result = spawnSync('docker', args, { input, timeout: 30_000 });
  if (result.error) throw result.error;
  if (fail) {
    assert.notEqual(result.status, 0);
    return { status: result.status, stderr: result.stderr.toString() };
  }
  assert.equal(result.status, 0, result.stderr.toString());
  return result.stdout;
}

function sha256Hex(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

function generateAgeKeypair() {
  const out = execFileSync('age-keygen', [], { encoding: 'utf8' });
  return {
    recipient: /^#\s*public key:\s*(age1[0-9a-z]+)\s*$/m.exec(out)[1],
    identity: /^(AGE-SECRET-KEY-1[0-9A-Z]+)\s*$/m.exec(out)[1],
  };
}

function createTlsCert(dir, host) {
  const keyPath = join(dir, 'tenant.key');
  const certPath = join(dir, 'tenant.crt');
  execFileSync('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes',
    '-keyout', keyPath, '-out', certPath, '-days', '1',
    '-subj', `/CN=${host}`,
    '-addext', `subjectAltName=DNS:${host},IP:127.0.0.1`,
  ], { stdio: 'ignore' });
  chmodSync(keyPath, 0o644);
  chmodSync(certPath, 0o644);
  return { keyPath, certPath, cert: readFileSync(certPath) };
}

async function startBackend(t, url, port = '0') {
  const child = spawn(process.execPath, [server], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      PORT: String(port),
      PUBLIC_ORIGIN: 'https://backup.localhost',
      DATABASE_URL: url,
      BETTER_AUTH_SECRET: 'backup-restore-test-only-secret-not-for-production',
      PROVISION_SECRET: password,
    },
  });
  const closed = new Promise((resolve) => child.once('close', resolve));
  const stop = async () => { child.kill('SIGTERM'); await closed; };
  t.after(stop);
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  const listeningPort = await new Promise((resolve, reject) => {
    const lines = createInterface({ input: child.stdout });
    child.once('error', reject);
    child.once('close', (code) => reject(new Error(`Backend exited (${code}): ${stderr}`)));
    lines.on('line', (line) => {
      const match = /^Gaia backend listening on port (\d+)/.exec(line);
      if (match) resolve(Number(match[1]));
    });
  });
  return { stop, port: listeningPort };
}

function httpsCall({ port, host, ca, method = 'GET', path, headers = {} }) {
  return new Promise((resolve, reject) => {
    const req = httpsRequest({
      hostname: host,
      port,
      path,
      method,
      headers,
      ca,
      rejectUnauthorized: true,
      family: 4,
      lookup: (_h, _opts, cb) => cb(null, '127.0.0.1', 4),
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve({
        status: res.statusCode ?? 0,
        headers: res.headers,
        body: Buffer.concat(chunks),
      }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('full end-to-end backup through Caddy + Unix socket agent and isolated restore into fresh PostgreSQL', { timeout: 90_000 }, async (t) => {
  const work = mkdtempSync(join(tmpdir(), 'gaia-backup-restore-int-'));
  t.after(() => rmSync(work, { recursive: true, force: true }));

  // 1. Start source PostgreSQL 17 and initialize schema via backend.
  const pg1 = docker([
    'run', '--detach', '--rm', '--pull=never', '-p', '127.0.0.1::5432',
    '-e', 'POSTGRES_USER=gaia', '-e', `POSTGRES_PASSWORD=${password}`, 'postgres:17-alpine',
  ]).toString().trim();
  t.after(() => docker(['stop', pg1]));
  docker(['exec', pg1, 'sh', '-c', 'for i in $(seq 1 100); do pg_isready -h 127.0.0.1 -U gaia && exit; sleep .1; done; exit 1']);
  const pg1Addr = docker(['port', pg1, '5432']).toString().trim();
  const queryPg = (container, input, db = 'gaia') => docker(
    ['exec', '-i', container, 'psql', '-XAtq', '-v', 'ON_ERROR_STOP=1', '-U', 'gaia', '-d', db],
    { input },
  ).toString().trim();

  const backend1 = await startBackend(t, `postgresql://gaia:${password}@${pg1Addr}/gaia`, '4000');

  queryPg(pg1, `
    INSERT INTO public.gaia_workspace (name, color, admin_email, invitation_nonce)
    VALUES ('Espace Suisse SA', '#263E6C', 'admin@suisse.test', 'nonce-ch');

    INSERT INTO public.gaia_brand_logo (variant, name, media_type, content, sha256)
    VALUES ('logo', 'suisse.svg', 'image/svg+xml', convert_to('<svg xmlns="http://www.w3.org/2000/svg"/>', 'UTF8'), repeat('a', 64));

    INSERT INTO public."user" (id, name, email, "emailVerified", "createdAt", "updatedAt")
    VALUES ('user-ch-1', 'Marc', 'marc@suisse.test', true, now(), now());

    INSERT INTO public.session (id, "expiresAt", token, "createdAt", "updatedAt", "userId")
    VALUES ('sess-ch-1', now() + interval '1 day', 'ephemeral-session-token-must-not-export', now(), now(), 'user-ch-1');

    INSERT INTO public.gaia_feedback (user_id, email, page, message)
    VALUES ('user-ch-1', 'marc@suisse.test', 'chat', 'Feedback restaure');

    INSERT INTO gaia_journal.gaia_admin_event (actor_email, action, target_email)
    VALUES ('admin@suisse.test', 'invitation_created', 'journal-secret@suisse.test');

    INSERT INTO gaia_chat.model_attempt (id, trace, reported_model)
    VALUES ('22222222-2222-2222-2222-222222222222', '{"model":"swiss-llm"}'::jsonb, 'swiss-llm');

    INSERT INTO gaia_chat.gaia_thread_request (user_id, request_id, thread_id)
    VALUES ('user-ch-1', 'req-ch-1', 'thread-ch-1');

    INSERT INTO gaia_chat.mastra_threads (id, "resourceId", title, metadata, "createdAt", "updatedAt")
    VALUES ('thread-ch-1', 'user-ch-1', 'Conversation confidentielle CH', '{"gaiaRunStatus":"idle"}'::jsonb, now(), now());
  `);

  // 2. Start real backup-agent.py on Unix socket.
  const runDir = join(work, 'run');
  const tmpDir = join(work, 'tmp');
  mkdirSync(runDir, { mode: 0o700 });
  mkdirSync(tmpDir, { mode: 0o700 });
  const socketPath = join(runDir, 'agent.sock');
  const backupSecret = 'integration-backup-secret-0123456789';
  const keys = generateAgeKeypair();

  const agentProc = spawn('python3', [backupAgent], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      GAIA_BACKUP_SOCKET: socketPath,
      GAIA_BACKUP_TMPDIR: tmpDir,
      GAIA_BACKUP_SECRET: backupSecret,
      GAIA_BACKUP_AGE_RECIPIENT: keys.recipient,
      GAIA_BACKUP_DUMP_COMMAND: `docker exec -i -e PGDATABASE=gaia -e PGUSER=gaia ${pg1} bash -s < '${exporter}'`,
      GAIA_BACKUP_SCHEMA_COMMAND: `docker exec -i -e PGDATABASE=gaia -e PGUSER=gaia ${pg1} psql -XAtq -c "SELECT CASE WHEN EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = 'gaia_chat') THEN 'public,gaia_chat' ELSE 'public' END"`,
    },
  });
  let agentStderr = '';
  agentProc.stderr.on('data', (c) => { agentStderr += c.toString(); });
  t.after(() => { if (agentProc.exitCode === null) agentProc.kill('SIGTERM'); });
  for (let i = 0; i < 100 && !existsSync(socketPath); i += 1) {
    if (agentProc.exitCode !== null) throw new Error(`Agent exited early: ${agentStderr}`);
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.equal(existsSync(socketPath), true, `backup-agent socket missing: ${agentStderr}`);

  // 3. Start real caddy:2.11.4-alpine with real infra/Caddyfile and Unix socket mount.
  const tlsDir = join(work, 'tls');
  mkdirSync(tlsDir, { mode: 0o755 });
  const host = 'backup.localhost';
  const tls = createTlsCert(tlsDir, host);
  const siteCaddy = [
    'tls /etc/caddy/gaia-tls/tenant.crt /etc/caddy/gaia-tls/tenant.key',
    '',
    '@gaia_backup {',
    '\tpath /_gaia/backup',
    '}',
    'handle @gaia_backup {',
    '\treverse_proxy unix//run/gaia-backup/agent.sock',
    '}',
    '',
  ].join('\n');
  writeFileSync(join(tlsDir, 'site.caddy'), siteCaddy, { mode: 0o644 });

  const caddyId = docker([
    'run', '--detach', '--rm', '--pull=never',
    '-p', '127.0.0.1::443',
    '--add-host=backend:host-gateway',
    '-e', `TENANT_HOST=${host}`,
    '-v', `${caddyfile}:/etc/caddy/Caddyfile:ro`,
    '-v', `${tlsDir}:/etc/caddy/gaia-tls:ro`,
    '-v', `${runDir}:/run/gaia-backup`,
    'caddy:2.11.4-alpine',
  ]).toString().trim();
  t.after(() => docker(['stop', caddyId]));
  const caddyAddr = docker(['port', caddyId, '443']).toString().trim();
  const caddyPort = Number(caddyAddr.split(':').pop());

  // Wait for Caddy TLS + backend routing readiness.
  let brandingRes;
  for (let i = 0; i < 50; i += 1) {
    try {
      brandingRes = await httpsCall({ port: caddyPort, host, ca: tls.cert, path: '/api/branding' });
      if (brandingRes.status === 200) break;
    } catch {
      // Starting up
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.equal(brandingRes?.status, 200, 'Caddy should proxy /api/branding to backend');

  // 4. Verify routing, auth, and method rejection through Caddy.
  const getBackup = await httpsCall({
    port: caddyPort,
    host,
    ca: tls.cert,
    method: 'GET',
    path: '/_gaia/backup',
    headers: { authorization: `Bearer ${backupSecret}` },
  });
  assert.equal(getBackup.status, 405);

  const noAuth = await httpsCall({
    port: caddyPort,
    host,
    ca: tls.cert,
    method: 'POST',
    path: '/_gaia/backup',
  });
  assert.equal(noAuth.status, 401);

  const wrongAuth = await httpsCall({
    port: caddyPort,
    host,
    ca: tls.cert,
    method: 'POST',
    path: '/_gaia/backup',
    headers: { authorization: 'Bearer wrong-secret' },
  });
  assert.equal(wrongAuth.status, 401);

  // 5. Perform real encrypted backup through Caddy -> Unix socket -> export-tenant-backup.sh -> age.
  const backupRes = await httpsCall({
    port: caddyPort,
    host,
    ca: tls.cert,
    method: 'POST',
    path: '/_gaia/backup',
    headers: { authorization: `Bearer ${backupSecret}` },
  });
  assert.equal(backupRes.status, 200);
  assert.equal(backupRes.headers['content-type'], 'application/octet-stream');
  assert.match(backupRes.headers['x-gaia-backup-timestamp'] ?? '', /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  assert.equal(backupRes.headers['x-gaia-backup-cipher-sha256'], sha256Hex(backupRes.body));
  assert.equal(backupRes.headers['x-gaia-backup-schemas'], 'public,gaia_chat');
  assert.equal(backupRes.headers['x-gaia-backup-excluded'], 'gaia_journal,public.session');

  const keyFile = join(work, 'identity.txt');
  writeFileSync(keyFile, `${keys.identity}\n`, { mode: 0o600 });
  const plainDump = execFileSync('age', ['-d', '-i', keyFile], { input: backupRes.body });
  assert.equal(sha256Hex(plainDump), backupRes.headers['x-gaia-backup-plain-sha256']);
  assert.equal(String(plainDump.length), backupRes.headers['x-gaia-backup-plain-bytes']);

  await backend1.stop();

  // 6. Restore into a completely fresh PostgreSQL 17 instance and verify data & exclusions.
  const pg2 = docker([
    'run', '--detach', '--rm', '--pull=never', '-p', '127.0.0.1::5432',
    '-e', 'POSTGRES_USER=gaia', '-e', `POSTGRES_PASSWORD=${password}`, 'postgres:17-alpine',
  ]).toString().trim();
  t.after(() => docker(['stop', pg2]));
  docker(['exec', pg2, 'sh', '-c', 'for i in $(seq 1 100); do pg_isready -h 127.0.0.1 -U gaia && exit; sleep .1; done; exit 1']);
  const pg2Addr = docker(['port', pg2, '5432']).toString().trim();

  queryPg(pg2, 'DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS gaia_chat CASCADE; DROP SCHEMA IF EXISTS gaia_journal CASCADE;');
  docker(['exec', '-i', pg2, 'pg_restore', '--exit-on-error', '--no-owner', '--no-privileges', '-U', 'gaia', '-d', 'gaia'], {
    input: plainDump,
  });

  const backend2 = await startBackend(t, `postgresql://gaia:${password}@${pg2Addr}/gaia`, '0');
  assert.equal(queryPg(pg2, 'SELECT name FROM public.gaia_workspace;'), 'Espace Suisse SA');
  assert.equal(queryPg(pg2, "SELECT name || ' ' || octet_length(content) FROM public.gaia_brand_logo;"), 'suisse.svg 41');
  assert.equal(queryPg(pg2, 'SELECT message FROM public.gaia_feedback;'), 'Feedback restaure');
  assert.equal(queryPg(pg2, 'SELECT count(*) FROM public.session;'), '0');
  assert.equal(queryPg(pg2, 'SELECT title FROM gaia_chat.mastra_threads;'), 'Conversation confidentielle CH');
  assert.equal(queryPg(pg2, 'SELECT reported_model FROM gaia_chat.model_attempt;'), 'swiss-llm');
  assert.equal(queryPg(pg2, 'SELECT count(*) FROM gaia_journal.gaia_admin_event;'), '0');

  const restoredBranding = await fetch(`http://127.0.0.1:${backend2.port}/api/branding`);
  assert.equal(restoredBranding.status, 200);
});
