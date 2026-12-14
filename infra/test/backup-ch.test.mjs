import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../backup-ch.mjs', import.meta.url));
const provider = fileURLToPath(new URL('./fake-openstack.mjs', import.meta.url));
const clock = new URL('./fake-clock.mjs', import.meta.url);

const project = '1'.repeat(32);
const zone = 'espaces.example.ch';
const otherUuid = '22222222-2222-2222-2222-222222222222';
const S3_ACCESS = 'fake-ec2-access';
const S3_SECRET = 'fake-ec2-secret';

// Real pg_dump --format=custom fixtures produced against PostgreSQL 17.
const CLEAN_PGDUMP = Buffer.from(
  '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',
  'base64',
);
const JOURNAL_PGDUMP = Buffer.from(
  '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',
  'base64',
);
const SESSION_PGDUMP = Buffer.from(
  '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',
  'base64',
);

function findFlock() {
  for (const directory of (process.env.PATH ?? '').split(delimiter)) {
    const candidate = resolve(directory, 'flock');
    if (statSync(candidate, { throwIfNoEntry: false })?.isFile()) return candidate;
  }
  throw new Error('flock not found');
}

function sha256Hex(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function generateAgeKeypair() {
  const out = execFileSync('age-keygen', [], { encoding: 'utf8' });
  return {
    recipient: /^#\s*public key:\s*(age1[0-9a-z]+)\s*$/m.exec(out)[1],
    identity: /^(AGE-SECRET-KEY-1[0-9A-Z]+)\s*$/m.exec(out)[1],
  };
}

function encryptAge(recipient, plainBuffer) {
  return execFileSync('age', ['-r', recipient], { input: plainBuffer });
}

function createSelfSignedCert(dir) {
  const key = join(dir, 'tls.key');
  const cert = join(dir, 'tls.crt');
  execFileSync('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes',
    '-keyout', key, '-out', cert, '-days', '1',
    '-subj', '/CN=127.0.0.1',
    '-addext', 'subjectAltName=IP:127.0.0.1,DNS:localhost',
  ], { stdio: 'ignore' });
  return { key: readFileSync(key), cert: readFileSync(cert), certPath: cert };
}

async function startMockS3(t) {
  const buckets = new Map();
  const requests = [];
  const xmlEscape = (v) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const rfc3986 = (v) => encodeURIComponent(v).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  const hmac = (k, d) => createHmac('sha256', k).update(d).digest();

  function verifySigV4(req, bodyBuffer) {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const rawQuery = url.search.startsWith('?') ? url.search.slice(1) : '';
    const queryPairs = rawQuery ? rawQuery.split('&').map((part) => {
      const idx = part.indexOf('=');
      return idx === -1 ? [decodeURIComponent(part), ''] : [decodeURIComponent(part.slice(0, idx)), decodeURIComponent(part.slice(idx + 1))];
    }) : [];
    const authHeader = req.headers.authorization;
    let credential;
    let amzDate;
    let signedHeadersList;
    let providedSig;
    let payloadHash;
    let canonicalPairs = queryPairs;
    if (authHeader) {
      const m = /^AWS4-HMAC-SHA256 Credential=([^,]+),\s*SignedHeaders=([^,]+),\s*Signature=([0-9a-f]{64})$/.exec(authHeader);
      if (!m) return false;
      [, credential, signedHeadersList, providedSig] = m;
      amzDate = req.headers['x-amz-date'];
      payloadHash = req.headers['x-amz-content-sha256'];
      if (payloadHash !== sha256Hex(bodyBuffer)) return false;
    } else {
      const map = new Map(queryPairs);
      if (map.get('X-Amz-Algorithm') !== 'AWS4-HMAC-SHA256') return false;
      credential = map.get('X-Amz-Credential');
      amzDate = map.get('X-Amz-Date');
      signedHeadersList = map.get('X-Amz-SignedHeaders');
      providedSig = map.get('X-Amz-Signature');
      payloadHash = 'UNSIGNED-PAYLOAD';
      canonicalPairs = queryPairs.filter(([k]) => k !== 'X-Amz-Signature');
    }
    const parts = credential?.split('/');
    if (!parts || parts[0] !== S3_ACCESS) return false;
    const [, dateStamp, signingRegion] = parts;
    const canonicalQuery = canonicalPairs
      .map(([k, v]) => [rfc3986(k), rfc3986(v)])
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0))
      .map(([k, v]) => `${k}=${v}`).join('&');
    const canonicalHeaders = signedHeadersList.split(';')
      .map((h) => `${h}:${String(req.headers[h] ?? '').trim().replace(/\s+/g, ' ')}\n`).join('');
    const canonicalRequest = [req.method, url.pathname, canonicalQuery, canonicalHeaders, signedHeadersList, payloadHash].join('\n');
    const scope = `${dateStamp}/${signingRegion}/s3/aws4_request`;
    const stringToSign = `AWS4-HMAC-SHA256\n${amzDate}\n${scope}\n${sha256Hex(canonicalRequest)}`;
    const kSigning = hmac(hmac(hmac(hmac(`AWS4${S3_SECRET}`, dateStamp), signingRegion), 's3'), 'aws4_request');
    return createHmac('sha256', kSigning).update(stringToSign).digest('hex') === providedSig;
  }

  const server = createHttpServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const url = new URL(req.url, `http://${req.headers.host}`);
    requests.push({ method: req.method, path: url.pathname, search: url.search });
    if (!verifySigV4(req, body)) {
      res.writeHead(403, { 'content-type': 'application/xml' });
      res.end('<Error><Code>SignatureDoesNotMatch</Code></Error>');
      return;
    }
    const trimmed = url.pathname.replace(/^\/+/, '');
    const slash = trimmed.indexOf('/');
    const bucket = slash === -1 ? decodeURIComponent(trimmed) : decodeURIComponent(trimmed.slice(0, slash));
    const key = slash === -1 ? '' : trimmed.slice(slash + 1).split('/').map(decodeURIComponent).join('/');
    const store = buckets.get(bucket);
    const params = url.searchParams;
    if (!key) {
      if (req.method === 'HEAD') return res.writeHead(store ? 200 : 404).end();
      if (req.method === 'PUT' && params.has('lifecycle')) {
        store.lifecycleXml = body.toString('utf8');
        return res.writeHead(200).end();
      }
      if (req.method === 'GET' && params.has('lifecycle')) {
        res.writeHead(200, { 'content-type': 'application/xml' });
        return res.end(store.lifecycleXml);
      }
      if (req.method === 'PUT') {
        if (store) {
          res.writeHead(409, { 'content-type': 'application/xml' });
          return res.end('<Error><Code>BucketAlreadyOwnedByYou</Code></Error>');
        }
        buckets.set(bucket, { objects: new Map(), lifecycleXml: undefined });
        return res.writeHead(200).end();
      }
      if (req.method === 'GET' && params.get('list-type') === '2') {
        if (!store) return res.writeHead(404).end('<Error><Code>NoSuchBucket</Code></Error>');
        const prefix = params.get('prefix') ?? '';
        const items = [...store.objects.entries()].filter(([k]) => k.startsWith(prefix));
        const contents = items.map(([k, v]) => `<Contents><Key>${xmlEscape(k)}</Key><LastModified>2026-12-13T12:00:00.000Z</LastModified><Size>${v.body.length}</Size></Contents>`).join('');
        res.writeHead(200, { 'content-type': 'application/xml' });
        return res.end(`<ListBucketResult><IsTruncated>false</IsTruncated>${contents}</ListBucketResult>`);
      }
      if (req.method === 'GET' && params.has('versions')) {
        res.writeHead(200, { 'content-type': 'application/xml' });
        return res.end('<ListVersionsResult><IsTruncated>false</IsTruncated></ListVersionsResult>');
      }
      if (req.method === 'DELETE') {
        if (!store) return res.writeHead(404).end();
        if (store.objects.size > 0) return res.writeHead(409).end('<Error><Code>BucketNotEmpty</Code></Error>');
        buckets.delete(bucket);
        return res.writeHead(204).end();
      }
    }
    if (!store) return res.writeHead(404).end('<Error><Code>NoSuchBucket</Code></Error>');
    if (req.method === 'PUT') {
      store.objects.set(key, { body, contentType: req.headers['content-type'] || 'application/octet-stream' });
      return res.writeHead(200).end();
    }
    if (req.method === 'GET') {
      const obj = store.objects.get(key);
      if (!obj) return res.writeHead(404).end('<Error><Code>NoSuchKey</Code></Error>');
      res.writeHead(200, { 'content-type': obj.contentType });
      return res.end(obj.body);
    }
    if (req.method === 'DELETE') {
      store.objects.delete(key);
      return res.writeHead(204).end();
    }
    res.writeHead(405).end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  return { endpoint: `http://127.0.0.1:${server.address().port}`, buckets, requests };
}

async function startMockTenantHttps(t, { cert, key, backupSecret, onBackup }) {
  const server = createHttpsServer({ cert, key }, (req, res) => {
    if (req.method === 'POST' && req.url === '/_gaia/backup') {
      if (req.headers.authorization !== `Bearer ${backupSecret}`) {
        return res.writeHead(401).end();
      }
      return onBackup(req, res);
    }
    if (req.method === 'GET' && req.url === '/api/branding') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end('{"name":"Test"}');
    }
    if (req.method === 'GET' && req.url === '/') {
      res.writeHead(200, { 'content-type': 'text/html' });
      return res.end('<html>ok</html>');
    }
    res.writeHead(404).end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  return `https://127.0.0.1:${server.address().port}`;
}

async function setupFixture(t, { dumpBuffer = CLEAN_PGDUMP, mutateHeaders, ec2Credentials = [], consoleLog } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'gaia-backup-ch-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const bin = join(root, 'bin');
  mkdirSync(bin);
  const fakeOs = join(bin, 'openstack');
  writeFileSync(fakeOs, '#!/bin/sh\nexec "$GAIA_TEST_NODE" "$GAIA_TEST_OPENSTACK" "$@"\n');
  chmodSync(fakeOs, 0o755);
  symlinkSync(findFlock(), join(bin, 'flock'));

  const tls = createSelfSignedCert(root);
  const s3 = await startMockS3(t);
  const keys = generateAgeKeypair();
  const backupSecret = 'backup-secret-a'.padEnd(64, '0');

  const origin = await startMockTenantHttps(t, {
    cert: tls.cert,
    key: tls.key,
    backupSecret,
    onBackup(_req, res) {
      const cipher = encryptAge(keys.recipient, dumpBuffer);
      const headers = {
        'content-type': 'application/octet-stream',
        'x-gaia-backup-timestamp': new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
        'x-gaia-backup-plain-sha256': sha256Hex(dumpBuffer),
        'x-gaia-backup-cipher-sha256': sha256Hex(cipher),
        'x-gaia-backup-plain-bytes': String(dumpBuffer.length),
        'x-gaia-backup-schemas': 'public,gaia_chat',
        'x-gaia-backup-excluded': 'gaia_journal,public.session',
        ...(mutateHeaders ? mutateHeaders(cipher) : {}),
      };
      res.writeHead(200, headers);
      res.end(cipher);
    },
  });

  const resource = 'gaia-0123456789abcdef01234567';
  const vm = '11111111-1111-1111-1111-111111111111';
  const fip = '33333333-3333-3333-3333-333333333333';
  const state = {
    region: 'dc3-a',
    project,
    origin,
    zone,
    zoneId: otherUuid,
    network: otherUuid,
    securityGroup: otherUuid,
    bootImage: otherUuid,
    flavor: 'fixture',
    image: `registry.example/gaia@sha256:${'a'.repeat(64)}`,
    resource,
    server: vm,
    fip,
    databasePassword: 'db-pw',
    authSecret: 'auth-sec',
    provisionSecret: 'prov-sec',
    backupSecret,
    backupAgeIdentity: keys.identity,
    backupAgeRecipient: keys.recipient,
    backupBucket: `gaia-backup-${resource}`,
    ready: true,
  };
  const statePath = join(root, 'societe-a.json');
  writeFileSync(statePath, JSON.stringify(state));

  const cloudFile = join(root, 'cloud.json');
  const clockFile = join(root, 'clock');
  writeFileSync(clockFile, String(Date.now()));
  writeFileSync(cloudFile, JSON.stringify({
    calls: [],
    records: [],
    servers: [{ ID: vm, Name: resource, slug: 'societe-a', portId: 'port-old' }],
    ips: [{ ID: fip, Description: resource, port_id: 'port-old', floating_ip_address: '192.0.2.1' }],
    ec2Credentials,
    consoleLog,
  }));

  function runCli(args, env = {}) {
    return new Promise((resolvePromise, rejectPromise) => {
      const child = spawn(process.execPath, [script, ...args], {
        stdio: ['ignore', 'pipe', 'pipe'],
        env: {
          ...process.env,
          PATH: `${bin}:${process.env.PATH}`,
          NODE_OPTIONS: `--import=${clock.href}`,
          NODE_EXTRA_CA_CERTS: tls.certPath,
          GAIA_TEST_NODE: process.execPath,
          GAIA_TEST_OPENSTACK: provider,
          GAIA_TEST_CLOUD: cloudFile,
          GAIA_TEST_CLOCK: clockFile,
          GAIA_CH_STATE_DIR: root,
          GAIA_CH_PROJECT_ID: project,
          GAIA_CH_REGION: 'dc3-a',
          GAIA_CH_S3_ENDPOINT: s3.endpoint,
          ...env,
        },
      });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (c) => { stdout += c.toString(); });
      child.stderr.on('data', (c) => { stderr += c.toString(); });
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        rejectPromise(new Error(`runCli timed out (${args.join(' ')}): ${stderr}`));
      }, 30_000);
      child.on('error', (err) => {
        clearTimeout(timer);
        rejectPromise(err);
      });
      child.on('close', (status) => {
        clearTimeout(timer);
        resolvePromise({ status, stdout, stderr });
      });
    });
  }

  return {
    root,
    statePath,
    cloudFile,
    clockFile,
    s3,
    state,
    vm,
    fip,
    runCli,
    readCloud: () => JSON.parse(readFileSync(cloudFile, 'utf8')),
    readState: () => JSON.parse(readFileSync(statePath, 'utf8')),
  };
}

test('backup-ch.mjs backup succeeds, ensures lifecycle <= 90d, creates EC2 creds without saving secrets, and sanitizes output', async (t) => {
  assert.notEqual(statSync(script).mode & 0o100, 0, 'backup-ch.mjs must be executable by owner');
  const f = await setupFixture(t, { ec2Credentials: [] });
  const res = await f.runCli(['backup', 'societe-a'], { GAIA_CH_BACKUP_RETENTION_DAYS: '45' });
  assert.equal(res.status, 0, res.stderr);
  const summary = JSON.parse(res.stdout);
  assert.equal(summary.slug, 'societe-a');
  assert.equal(summary.retentionDays, 45);
  assert.equal(summary.bucket, f.state.backupBucket);
  assert.doesNotMatch(res.stdout, new RegExp(S3_SECRET));
  assert.doesNotMatch(res.stdout, new RegExp(f.state.backupSecret));
  assert.doesNotMatch(res.stdout, new RegExp(f.state.backupAgeIdentity));

  const bucket = f.s3.buckets.get(f.state.backupBucket);
  assert.ok(bucket);
  assert.match(bucket.lifecycleXml, /<ID>expire-gaia-backups<\/ID>[\s\S]*<Days>45<\/Days>/);
  const keys = [...bucket.objects.keys()];
  assert.equal(keys.filter((k) => k.endsWith('.pgdump.age')).length, 1);
  assert.equal(keys.filter((k) => k.endsWith('.meta.json')).length, 1);
  assert.equal(f.readCloud().ec2Credentials.length, 1);
  assert.equal(f.readState().s3SecretKey, undefined);
});

for (const bad of [
  { label: 'gaia_journal', dumpBuffer: JOURNAL_PGDUMP, match: /gaia_journal|gaia_admin_event/i },
  { label: 'public.session data', dumpBuffer: SESSION_PGDUMP, match: /session/i },
  { label: 'cipher checksum mismatch', mutateHeaders: () => ({ 'x-gaia-backup-cipher-sha256': '0'.repeat(64) }), match: /sha256|checksum|intégrité/i },
]) {
  test(`backup-ch.mjs rejects ${bad.label} and uploads nothing to S3`, async (t) => {
    const f = await setupFixture(t, {
      ec2Credentials: [{ access: S3_ACCESS, secret: S3_SECRET, tenant_id: project }],
      dumpBuffer: bad.dumpBuffer ?? CLEAN_PGDUMP,
      mutateHeaders: bad.mutateHeaders,
    });
    const res = await f.runCli(['backup', 'societe-a']);
    assert.equal(res.status, 1);
    assert.match(res.stderr, bad.match);
    const bucket = f.s3.buckets.get(f.state.backupBucket);
    assert.equal(bucket ? bucket.objects.size : 0, 0);
  });
}

test('backup-ch.mjs list and verify enforce RPO <= 24h', async (t) => {
  const f = await setupFixture(t, {
    ec2Credentials: [{ access: S3_ACCESS, secret: S3_SECRET, tenant_id: project }],
  });
  const backupRes = await f.runCli(['backup', 'societe-a']);
  assert.equal(backupRes.status, 0, backupRes.stderr);

  const listRes = await f.runCli(['list', 'societe-a']);
  assert.equal(listRes.status, 0, listRes.stderr);
  const listed = JSON.parse(listRes.stdout);
  assert.equal(listed.backups.length, 1);
  assert.equal(listed.backups[0].withinRpo24h, true);

  const verifyOk = await f.runCli(['verify', 'societe-a']);
  assert.equal(verifyOk.status, 0, verifyOk.stderr);
  assert.equal(JSON.parse(verifyOk.stdout).withinRpo24h, true);

  // Advance simulated clock by 25 hours -> RPO > 24h must fail verify.
  writeFileSync(f.clockFile, String(Number(readFileSync(f.clockFile, 'utf8')) + 25 * 3600 * 1000));
  const verifyStale = await f.runCli(['verify', 'societe-a']);
  assert.equal(verifyStale.status, 1);
  assert.match(verifyStale.stderr, /24|RPO/i);
});

test('backup-ch.mjs restore replaces VM cleanly, cleans staging & old VM, and leaves sibling tenant untouched', async (t) => {
  const f = await setupFixture(t, {
    ec2Credentials: [{ access: S3_ACCESS, secret: S3_SECRET, tenant_id: project }],
    consoleLog: 'cloud-init booting...\nGAIA_RESTORE_READY\n',
  });
  const siblingUuid = '99999999-9999-9999-9999-999999999999';
  const siblingStatePath = join(f.root, 'societe-b.json');
  const siblingState = { ...f.state, resource: 'gaia-fedcba9876543210fedcba98', server: siblingUuid, ready: true };
  writeFileSync(siblingStatePath, JSON.stringify(siblingState));
  const cloud = f.readCloud();
  cloud.servers.push({ ID: siblingUuid, Name: siblingState.resource, slug: 'societe-b', portId: 'port-b' });
  writeFileSync(f.cloudFile, JSON.stringify(cloud));

  assert.equal((await f.runCli(['backup', 'societe-a'])).status, 0);

  const blocked = await f.runCli(['restore', 'societe-a']);
  assert.equal(blocked.status, 1);
  assert.match(blocked.stderr, /GAIA_CH_ALLOW_SPEND/);

  const res = await f.runCli(['restore', 'societe-a'], { GAIA_CH_ALLOW_SPEND: 'yes' });
  assert.equal(res.status, 0, res.stderr);
  const summary = JSON.parse(res.stdout);
  assert.equal(summary.slug, 'societe-a');
  assert.equal(summary.previousServer, f.vm);
  assert.notEqual(summary.server, f.vm);
  assert.equal(summary.withinRpo24h, true);

  const finalState = f.readState();
  assert.equal(finalState.server, summary.server);
  assert.equal(finalState.previousServer, undefined);
  assert.notEqual(finalState.backupSecret, f.state.backupSecret);
  assert.ok(finalState.lastRestoredAt);

  // Staging object removed, original backup retained
  const keys = [...f.s3.buckets.get(f.state.backupBucket).objects.keys()];
  assert.equal(keys.some((k) => k.startsWith('restore/')), false);
  assert.equal(keys.filter((k) => k.startsWith('backups/') && k.endsWith('.pgdump.age')).length, 1);

  // Old VM stopped before cutover check and deleted afterwards; replacement + sibling VM remain
  const calls = f.readCloud().calls.map(({ args }) => args.slice(0, 2).join(' '));
  assert.ok(calls.includes('server stop'), 'old VM must be stopped before HTTPS readiness check');
  const remainingServers = f.readCloud().servers.map((s) => s.ID);
  assert.equal(remainingServers.includes(f.vm), false);
  assert.equal(remainingServers.includes(summary.server), true);
  assert.equal(remainingServers.includes(siblingUuid), true);
  assert.equal(readFileSync(siblingStatePath, 'utf8'), JSON.stringify(siblingState));
});

test('backup-ch.mjs restore failure cleans replacement VM and staging object while preserving original VM and FIP', async (t) => {
  const newVmId = '77777777-7777-7777-7777-777777777777';
  const f = await setupFixture(t, {
    ec2Credentials: [{ access: S3_ACCESS, secret: S3_SECRET, tenant_id: project }],
    consoleLog: 'GAIA_RESTORE_FAILED\n',
  });
  const cloud = f.readCloud();
  cloud.nextServerId = newVmId;
  writeFileSync(f.cloudFile, JSON.stringify(cloud));

  assert.equal((await f.runCli(['backup', 'societe-a'])).status, 0);
  const res = await f.runCli(['restore', 'societe-a'], { GAIA_CH_ALLOW_SPEND: 'yes' });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /GAIA_RESTORE_FAILED|restauration/i);

  const afterCloud = f.readCloud();
  assert.deepEqual(afterCloud.servers.map((s) => s.ID), [f.vm]);
  assert.equal(afterCloud.ips[0].port_id, 'port-old');
  assert.equal(f.readState().server, f.vm);
  const keys = [...f.s3.buckets.get(f.state.backupBucket).objects.keys()];
  assert.equal(keys.some((k) => k.startsWith('restore/')), false);
});

test('backup-ch.mjs restore rolls back cleanly if floating ip set fails, keeping live state.server and state.backupSecret intact', async (t) => {
  const newVmId = '88888888-8888-8888-8888-888888888888';
  const f = await setupFixture(t, {
    ec2Credentials: [{ access: S3_ACCESS, secret: S3_SECRET, tenant_id: project }],
    consoleLog: 'GAIA_RESTORE_READY\n',
  });
  const cloud = f.readCloud();
  cloud.nextServerId = newVmId;
  cloud.fail = ['floating ip set'];
  writeFileSync(f.cloudFile, JSON.stringify(cloud));

  assert.equal((await f.runCli(['backup', 'societe-a'])).status, 0);
  const res = await f.runCli(['restore', 'societe-a'], { GAIA_CH_ALLOW_SPEND: 'yes' });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /floating ip set/i);

  const afterCloud = f.readCloud();
  assert.deepEqual(afterCloud.servers.map((s) => s.ID), [f.vm]);
  assert.equal(afterCloud.ips[0].port_id, 'port-old');

  const finalState = f.readState();
  assert.equal(finalState.server, f.vm);
  assert.equal(finalState.backupSecret, f.state.backupSecret);
  assert.equal(finalState.previousServer, undefined);
  assert.equal(finalState.pendingRestoreServer, undefined);

  const keys = [...f.s3.buckets.get(f.state.backupBucket).objects.keys()];
  assert.equal(keys.some((k) => k.startsWith('restore/')), false);
});

test('backup-ch.mjs backup-all processes ready tenants and exits 1 if any fails; purge requires --confirm-purge', async (t) => {
  const f = await setupFixture(t, {
    ec2Credentials: [{ access: S3_ACCESS, secret: S3_SECRET, tenant_id: project }],
  });
  // Add a second broken ready tenant
  writeFileSync(join(f.root, 'societe-broken.json'), JSON.stringify({
    ...f.state,
    origin: 'https://127.0.0.1:1',
    resource: 'gaia-aaaaaaaaaaaaaaaaaaaaaaaa',
    backupBucket: 'gaia-backup-gaia-aaaaaaaaaaaaaaaaaaaaaaaa',
    ready: true,
  }));
  // Add a deleting tenant (should be skipped)
  writeFileSync(join(f.root, 'societe-deleting.json'), JSON.stringify({
    ...f.state,
    deleting: true,
    ready: true,
  }));

  const allRes = await f.runCli(['backup-all']);
  assert.equal(allRes.status, 1);
  const allJson = JSON.parse(allRes.stdout);
  assert.equal(allJson.succeeded, 1);
  assert.equal(allJson.failed, 1);

  const purgeWithoutFlag = await f.runCli(['purge', 'societe-a']);
  assert.equal(purgeWithoutFlag.status, 1);
  assert.match(purgeWithoutFlag.stderr, /--confirm-purge/);
  assert.equal(f.s3.buckets.has(f.state.backupBucket), true);

  const purgeOk = await f.runCli(['purge', 'societe-a', '--confirm-purge']);
  assert.equal(purgeOk.status, 0, purgeOk.stderr);
  assert.equal(JSON.parse(purgeOk.stdout).purged, true);
  assert.equal(f.s3.buckets.has(f.state.backupBucket), false);
});
