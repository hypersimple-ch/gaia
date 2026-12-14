import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { connect as netConnect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const agentScript = fileURLToPath(new URL('../backup-agent.py', import.meta.url));

function generateAgeKeypair() {
  const out = execFileSync('age-keygen', [], { encoding: 'utf8' });
  const recipient = /^#\s*public key:\s*(age1[0-9a-z]+)\s*$/m.exec(out)?.[1];
  const identity = /^(AGE-SECRET-KEY-1[0-9A-Z]+)\s*$/m.exec(out)?.[1];
  if (!recipient || !identity) throw new Error('Failed to parse age-keygen output');
  return { recipient, identity };
}

function sha256Hex(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function unixRequest(socketPath, { method = 'POST', path = '/_gaia/backup', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ socketPath, path, method, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end();
  });
}

async function startAgent(t, { secret = 'top-secret-token', recipient, dumpCommand, schemaCommand, extraEnv = {} }) {
  const dir = mkdtempSync(join(tmpdir(), 'gaia-agent-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const sockDir = join(dir, 'run');
  const tmpDir = join(dir, 'tmp');
  mkdirSync(sockDir, { mode: 0o700 });
  mkdirSync(tmpDir, { mode: 0o700 });
  const socketPath = join(sockDir, 'agent.sock');
  // Create a stale socket file to verify startup cleanup.
  writeFileSync(socketPath, 'stale');

  const child = spawn('python3', [agentScript], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      GAIA_BACKUP_SOCKET: socketPath,
      GAIA_BACKUP_TMPDIR: tmpDir,
      GAIA_BACKUP_SECRET: secret,
      GAIA_BACKUP_AGE_RECIPIENT: recipient,
      ...(dumpCommand ? { GAIA_BACKUP_DUMP_COMMAND: dumpCommand } : {}),
      ...(schemaCommand ? { GAIA_BACKUP_SCHEMA_COMMAND: schemaCommand } : {}),
      ...extraEnv,
    },
  });
  let stderr = '';
  child.stderr.on('data', (c) => { stderr += c.toString(); });
  t.after(() => {
    if (child.exitCode === null) child.kill('SIGTERM');
  });

  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Agent exited early (${child.exitCode}): ${stderr}`);
    if (existsSync(socketPath)) {
      try {
        const res = await unixRequest(socketPath, { method: 'GET', path: '/healthz' });
        if (res.status === 404) break;
      } catch {
        // Not listening yet
      }
    }
    await new Promise((r) => setTimeout(r, 25));
  }
  if (!existsSync(socketPath)) throw new Error(`Agent did not create socket: ${stderr}`);
  return { socketPath, tmpDir, child, dir, getStderr: () => stderr };
}

test('backup-agent.py enforces Unix socket permissions, routing, auth, encryption, headers, and temp cleanup', async (t) => {
  assert.notEqual(statSync(agentScript).mode & 0o100, 0, 'backup-agent.py must be executable by owner');

  const { recipient, identity } = generateAgeKeypair();
  const payload = 'PGDMP-fake-custom-dump-payload-\nline2\n';
  const work = mkdtempSync(join(tmpdir(), 'gaia-agent-payload-'));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const payloadPath = join(work, 'payload.bin');
  writeFileSync(payloadPath, payload);

  const { socketPath, tmpDir } = await startAgent(t, {
    secret: 'agent-secret-123',
    recipient,
    dumpCommand: `cat "${payloadPath}"`,
    schemaCommand: 'printf "public,gaia_chat"',
  });

  const mode = statSync(socketPath).mode & 0o777;
  assert.equal(mode, 0o600, `unexpected socket mode ${mode.toString(8)}`);

  // Routing and auth checks
  const notFound = await unixRequest(socketPath, { method: 'POST', path: '/other', headers: { authorization: 'Bearer agent-secret-123' } });
  assert.equal(notFound.status, 404);

  const wrongMethod = await unixRequest(socketPath, { method: 'GET', path: '/_gaia/backup', headers: { authorization: 'Bearer agent-secret-123' } });
  assert.equal(wrongMethod.status, 405);

  const noAuth = await unixRequest(socketPath, { method: 'POST', path: '/_gaia/backup' });
  assert.equal(noAuth.status, 401);

  const badAuth = await unixRequest(socketPath, { method: 'POST', path: '/_gaia/backup', headers: { authorization: 'Bearer wrong-token' } });
  assert.equal(badAuth.status, 401);

  // Valid backup request
  const ok = await unixRequest(socketPath, {
    method: 'POST',
    path: '/_gaia/backup',
    headers: { authorization: 'Bearer agent-secret-123' },
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers['content-type'], 'application/octet-stream');
  assert.match(ok.headers['x-gaia-backup-timestamp'] ?? '', /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  assert.equal(ok.headers['x-gaia-backup-plain-sha256'], sha256Hex(Buffer.from(payload)));
  assert.equal(ok.headers['x-gaia-backup-cipher-sha256'], sha256Hex(ok.body));
  assert.equal(ok.headers['x-gaia-backup-plain-bytes'], String(Buffer.byteLength(payload)));
  assert.equal(ok.headers['x-gaia-backup-schemas'], 'public,gaia_chat');
  assert.equal(ok.headers['x-gaia-backup-excluded'], 'gaia_journal,public.session');

  const keyFile = join(work, 'id.txt');
  writeFileSync(keyFile, `${identity}\n`);
  chmodSync(keyFile, 0o600);
  const decrypted = execFileSync('age', ['-d', '-i', keyFile], { input: ok.body, encoding: 'utf8' });
  assert.equal(decrypted, payload);

  // Temp directory must be empty after request completes
  assert.deepEqual(readdirSync(tmpDir), []);
});

test('backup-agent.py returns 409 when a backup is already running', async (t) => {
  const { recipient } = generateAgeKeypair();
  const { socketPath } = await startAgent(t, {
    secret: 'lock-secret',
    recipient,
    dumpCommand: 'sleep 0.6 && printf "done"',
  });

  const first = unixRequest(socketPath, {
    method: 'POST',
    path: '/_gaia/backup',
    headers: { authorization: 'Bearer lock-secret' },
  });
  await new Promise((r) => setTimeout(r, 100));
  const second = await unixRequest(socketPath, {
    method: 'POST',
    path: '/_gaia/backup',
    headers: { authorization: 'Bearer lock-secret' },
  });
  assert.equal(second.status, 409);
  assert.equal((await first).status, 200);
});

test('backup-agent.py returns 500 before headers on dump failure and handles mid-stream client disconnect cleanly', async (t) => {
  const { recipient } = generateAgeKeypair();
  const work = mkdtempSync(join(tmpdir(), 'gaia-agent-err-'));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const largePayloadPath = join(work, 'large.bin');
  writeFileSync(largePayloadPath, randomBytes(4 * 1024 * 1024));
  const failFlagPath = join(work, 'fail');
  writeFileSync(failFlagPath, '1');

  const { socketPath, tmpDir, getStderr } = await startAgent(t, {
    secret: 'err-secret',
    recipient,
    dumpCommand: `if [ -f "${failFlagPath}" ]; then exit 2; fi; cat "${largePayloadPath}"`,
    schemaCommand: 'printf "public"',
  });

  // Pre-header failure returns 500
  const failed = await unixRequest(socketPath, {
    method: 'POST',
    path: '/_gaia/backup',
    headers: { authorization: 'Bearer err-secret' },
  });
  assert.equal(failed.status, 500);
  assert.equal(failed.body.toString('utf8'), 'Backup failed\n');
  assert.deepEqual(readdirSync(tmpDir), []);

  // Remove failure flag so next request streams 4 MB and client aborts right after 200 headers
  rmSync(failFlagPath);
  const headSeen = await new Promise((resolve, reject) => {
    const sock = netConnect(socketPath, () => {
      sock.write('POST /_gaia/backup HTTP/1.1\r\nHost: localhost\r\nAuthorization: Bearer err-secret\r\n\r\n');
    });
    let buf = '';
    sock.on('data', (chunk) => {
      buf += chunk.toString('latin1');
      if (buf.includes('\r\n\r\n')) {
        sock.destroy();
        resolve(buf);
      }
    });
    sock.on('error', reject);
  });
  assert.match(headSeen, /^HTTP\/1\.1 200 /);
  await new Promise((r) => setTimeout(r, 100));

  // No traceback from trying to send_text(500) on a broken pipe after headers were sent
  assert.doesNotMatch(getStderr(), /Traceback|BrokenPipeError|ConnectionResetError/);
  assert.deepEqual(readdirSync(tmpDir), []);

  // Subsequent request still succeeds (lock released, server healthy)
  const ok = await unixRequest(socketPath, {
    method: 'POST',
    path: '/_gaia/backup',
    headers: { authorization: 'Bearer err-secret' },
  });
  assert.equal(ok.status, 200);
});
