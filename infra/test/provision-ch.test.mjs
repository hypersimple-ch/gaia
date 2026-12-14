import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const script = fileURLToPath(new URL('../provision-ch.mjs', import.meta.url));
const provider = fileURLToPath(new URL('./fake-openstack.mjs', import.meta.url));
const clock = new URL('./fake-clock.mjs', import.meta.url);
const zone = 'espaces.example.ch';
const origin = `https://societe-a.${zone}`;
const resource = 'gaia-0123456789abcdef01234567';
const project = '1'.repeat(32);
const vm = '11111111-1111-1111-1111-111111111111';
const other = '22222222-2222-2222-2222-222222222222';
const ip = '33333333-3333-3333-3333-333333333333';
const dns = '44444444-4444-4444-4444-444444444444';
const record = { id: dns, name: `${new URL(origin).hostname}.`, description: resource,
  type: 'A', status: 'ACTIVE', action: 'NONE', records: '192.0.2.1', ttl: 75 };

// The flock this process would run: /usr/bin/flock on Linux, wherever Homebrew's util-linux is linked on macOS.
function findFlock() {
  for (const directory of (process.env.PATH ?? '').split(delimiter)) {
    const candidate = resolve(directory, 'flock');
    if (statSync(candidate, { throwIfNoEntry: false })?.isFile()) return candidate;
  }
  throw Error('flock (util-linux) est introuvable dans le PATH : voir les prérequis du README, « Recette locale, données fictives ».');
}

function fixture(t, { state = {}, cloud = {} } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'gaia-ch-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const bin = join(root, 'bin');
  mkdirSync(bin);
  const fake = join(bin, 'openstack');
  writeFileSync(fake, '#!/bin/sh\nexec "$GAIA_TEST_NODE" "$GAIA_TEST_OPENSTACK" "$@"\n');
  chmodSync(fake, 0o755);
  // The provisioner's PATH stops at this directory and the system's: flock joins it, the rest of Homebrew does not.
  symlinkSync(findFlock(), join(bin, 'flock'));
  const stateFile = join(root, 'societe-a.json');
  const cloudFile = join(root, 'cloud.json');
  const clockFile = join(root, 'clock');
  writeFileSync(clockFile, '1000');
  if (state !== null) writeFileSync(stateFile, JSON.stringify({ region: 'dc3-a', project, origin,
    zone, zoneId: other, resource, server: vm, fip: ip, ready: true, ...state }));
  writeFileSync(cloudFile, JSON.stringify({ calls: [], records: [{ ...record }], dnsPolls: 2, zonePolls: 1,
    servers: [{ ID: vm, Name: resource, slug: 'societe-a' }],
    ips: [{ ID: ip, Description: resource }], ...cloud }));

  const cloudState = () => JSON.parse(readFileSync(cloudFile, 'utf8'));
  const changeCloud = (updates) => writeFileSync(cloudFile, JSON.stringify({ ...cloudState(), ...updates }));
  function run(args, env = {}) {
    const result = spawnSync(process.execPath, [script, ...args], {
      encoding: 'utf8', input: '{"slug":"societe-a"}', timeout: 15_000,
      env: {
        PATH: `${bin}:/usr/bin:/bin`, NODE_OPTIONS: `--import=${clock.href}`,
        GAIA_TEST_NODE: process.execPath, GAIA_TEST_OPENSTACK: provider,
        GAIA_TEST_CLOUD: cloudFile, GAIA_TEST_CLOCK: clockFile,
        GAIA_CH_STATE_DIR: root, GAIA_CH_PROJECT_ID: project, GAIA_CH_ALLOW_SPEND: 'yes',
        GAIA_CH_ZONE: zone, GAIA_TENANT_ORIGIN_SUFFIX: zone, GAIA_CH_ZONE_ID: other,
        GAIA_CH_NETWORK_ID: other, GAIA_CH_SECURITY_GROUP_ID: other, GAIA_CH_UBUNTU_IMAGE_ID: other,
        GAIA_CH_FLAVOR_ID: 'fixture', GAIA_CH_TENANT_IMAGE: `registry.example/gaia@sha256:${'a'.repeat(64)}`,
        ...env,
      },
    });
    if (result.error) throw result.error;
    return result;
  }
  return { run, reset: () => run(['reset', 'societe-a']), cloudState, changeCloud, stateFile };
}

const deleted = (calls, kind) => calls.filter(({ args }) => args.slice(0, kind.length).join(' ') === kind.join(' '));

for (const pending of [false, true]) {
  test(`reset verifies DNS absence and waits out its TTL (${pending ? 'deletion already pending' : 'new deletion'})`, (t) => {
    const f = fixture(t, { cloud: { records: [{ ...record, action: pending ? 'DELETE' : 'NONE' }],
      servers: [{ ID: vm, Name: 'renamed-tenant', slug: 'societe-a' }, { ID: other, Name: resource }] } });
    const result = f.reset();
    assert.equal(result.status, 0, result.stderr);
    const cloud = f.cloudState();
    assert.equal(deleted(cloud.calls, ['recordset', 'delete']).length, pending ? 0 : 1);
    assert.deepEqual(cloud.servers.map(({ ID }) => ID), [other]);
    const [{ time: release }] = deleted(cloud.calls, ['floating', 'ip', 'delete']);
    assert.ok(cloud.dnsPropagatedAt > cloud.dnsRemovedAt, 'Designate hid the row before zone propagation');
    assert.ok(release >= cloud.dnsPropagatedAt + 75_000, 'the old A answer may still be cached');
    assert.equal(existsSync(f.stateFile), false);
    const again = f.reset();
    assert.equal(again.status, 0, again.stderr);
    assert.deepEqual(f.cloudState().calls, cloud.calls);
  });
}

for (const stuck of ['recordset deletion', 'zone propagation']) {
  test(`reset leaves VM, IP and state intact when ${stuck} stalls`, (t) => {
    const f = fixture(t, { cloud: stuck === 'recordset deletion' ? { dnsPolls: null } : { zonePolls: null } });
    const result = f.reset();
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /DNS/);
    assert.equal(JSON.parse(readFileSync(f.stateFile)).deleting, true);
    assert.equal(f.cloudState().servers[0].ID, vm);
    assert.equal(f.cloudState().ips[0].ID, ip);
  });
}

test('reset preserves state on a Nova lookup failure and resumes once absence is confirmed', (t) => {
  const f = fixture(t, { cloud: { servers: [], fail: ['server list'] } });
  const result = f.reset();
  assert.equal(result.status, 1, result.stderr);
  assert.equal(JSON.parse(readFileSync(f.stateFile)).server, vm);
  assert.equal(f.cloudState().ips[0].ID, ip);
  f.changeCloud({ fail: [] });
  const priorDnsConfirmation = f.cloudState().dnsPropagatedAt;
  const resumed = f.reset();
  assert.equal(resumed.status, 0, resumed.stderr);
  assert.deepEqual(f.cloudState().ips, []);
  const [{ time: release }] = deleted(f.cloudState().calls, ['floating', 'ip', 'delete']);
  assert.ok(release >= priorDnsConfirmation + 75_000, 'rerun retains the TTL after Designate has hidden the row');
  assert.equal(existsSync(f.stateFile), false);
});

test('reset will not release the IP until Nova confirms VM deletion', (t) => {
  const f = fixture(t, { cloud: { keepServer: true } });
  const result = f.reset();
  assert.equal(result.status, 1, result.stderr);
  assert.equal(JSON.parse(readFileSync(f.stateFile)).server, vm);
  assert.equal(f.cloudState().ips[0].ID, ip);
  f.changeCloud({ keepServer: false });
  const resumed = f.reset();
  assert.equal(resumed.status, 0, resumed.stderr);
  assert.equal(existsSync(f.stateFile), false);
});

for (const owned of [true, false]) {
  test(`partial create without a saved UUID ${owned ? 'recovers the owned VM' : 'leaves an unverified VM untouched'}`, (t) => {
    const f = fixture(t, { state: { server: undefined, fip: undefined },
      cloud: { records: [], servers: [{ ID: vm, Name: resource, slug: owned ? 'societe-a' : 'societe-b' }] } });
    const result = f.reset();
    assert.equal(result.status, owned ? 0 : 1, result.stderr);
    assert.equal(f.cloudState().servers.some(({ ID }) => ID === vm), !owned);
    assert.equal(f.cloudState().ips.some(({ ID }) => ID === ip), !owned);
    assert.equal(existsSync(f.stateFile), !owned);
  });
}

for (const state of [null, {}]) {
  test(`provision refuses a suffix mismatch before OpenStack (${state ? 'resume' : 'create'})`, (t) => {
    const f = fixture(t, { state });
    const result = f.run([], { GAIA_TENANT_ORIGIN_SUFFIX: 'wrong.example.ch' });
    assert.equal(result.status, 1, result.stderr);
    assert.equal(result.stdout.trim(), '');
    assert.match(result.stderr, /GAIA_CH_ZONE.*GAIA_TENANT_ORIGIN_SUFFIX/);
    assert.deepEqual(f.cloudState().calls, []);
  });
}

test('reset deletes state.previousServer too before releasing the floating IP', (t) => {
  const prevVm = '55555555-5555-5555-5555-555555555555';
  const f = fixture(t, {
    state: { previousServer: prevVm },
    cloud: {
      servers: [
        { ID: vm, Name: `${resource}-restore-abcd`, slug: 'societe-a' },
        { ID: prevVm, Name: resource, slug: 'societe-a' },
        { ID: other, Name: 'unrelated-vm', slug: 'societe-b' },
      ],
    },
  });
  const result = f.reset();
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(f.cloudState().servers.map(({ ID }) => ID), [other]);
  assert.deepEqual(f.cloudState().ips, []);
  assert.equal(existsSync(f.stateFile), false);
});

test('reset deletes state.pendingRestoreServer too before releasing the floating IP', (t) => {
  const pendingVm = '66666666-6666-6666-6666-666666666666';
  const f = fixture(t, {
    state: { pendingRestoreServer: pendingVm },
    cloud: {
      servers: [
        { ID: vm, Name: resource, slug: 'societe-a' },
        { ID: pendingVm, Name: `${resource}-restore-efgh`, slug: 'societe-a' },
        { ID: other, Name: 'unrelated-vm', slug: 'societe-b' },
      ],
    },
  });
  const result = f.reset();
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(f.cloudState().servers.map(({ ID }) => ID), [other]);
  assert.deepEqual(f.cloudState().ips, []);
  assert.equal(existsSync(f.stateFile), false);
});

test('reset tolerates transient Nova server list lag after server delete --wait', (t) => {
  const f = fixture(t, { cloud: { deleteLag: 2 } });
  const result = f.reset();
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(f.cloudState().servers, []);
  assert.deepEqual(f.cloudState().ips, []);
  assert.equal(existsSync(f.stateFile), false);
});

async function sampleBackupState() {
  const { ensureBackupIdentity, cloudConfig } = await import('../ch-common.mjs');
  const state = await ensureBackupIdentity({
    region: 'dc3-a',
    project,
    origin,
    zone,
    zoneId: other,
    resource,
    image: `registry.example/gaia@sha256:${'a'.repeat(64)}`,
    databasePassword: 'db-pw',
    authSecret: 'auth-sec',
    provisionSecret: 'prov-sec',
  });
  return { state, cloudConfig };
}

function extractWriteFile(cfg, targetPath) {
  const escaped = targetPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = cfg.match(new RegExp(`- path: ${escaped}\\n    permissions: '[^']+'\\n    encoding: b64\\n    content: ([A-Za-z0-9+/=]+)`));
  assert.ok(match, `expected write_files entry for ${targetPath}`);
  return Buffer.from(match[1], 'base64').toString('utf8');
}

test('ch-common generates backup identity and cloudConfig includes backup agent and restore bootstrap without cloud secrets', async () => {
  const { state, cloudConfig } = await sampleBackupState();
  assert.match(state.backupSecret, /^[a-f0-9]{64}$/);
  assert.match(state.backupAgeRecipient, /^age1[0-9a-z]+$/);
  assert.match(state.backupAgeIdentity, /^AGE-SECRET-KEY-1[0-9A-Z]+$/);
  assert.equal(state.backupBucket, `gaia-backup-${resource}`);

  const cfg = cloudConfig(state);
  assert.match(cfg, /- path: \/opt\/gaia\/backup-agent\.py\n    permissions: '0700'/);
  assert.match(cfg, /- path: \/opt\/gaia\/export-tenant-backup\.sh\n    permissions: '0700'/);
  assert.match(cfg, /- path: \/opt\/gaia\/backup-agent\.env\n    permissions: '0600'/);
  assert.match(cfg, /\/etc\/systemd\/system\/gaia-backup-agent\.service/);
  assert.match(cfg, /\/run\/gaia-backup/);
  assert.doesNotMatch(cfg, new RegExp(state.backupAgeIdentity));

  const restoreCfg = cloudConfig(state, {
    restore: {
      url: 'https://s3.pub1.infomaniak.cloud/bucket/restore/one.pgdump.age?X-Amz-Signature=deadbeef',
      cipherSha256: 'c'.repeat(64),
      plainSha256: 'd'.repeat(64),
      ageIdentity: 'AGE-SECRET-KEY-1EPHEMERALTESTKEY',
    },
  });
  assert.match(restoreCfg, /- path: \/opt\/gaia\/restore\.env\n    permissions: '0600'/);
  assert.match(restoreCfg, /- path: \/opt\/gaia\/restore\.sh\n    permissions: '0700'/);
  assert.match(restoreCfg, /GAIA_RESTORE_READY/);
  assert.match(restoreCfg, /GAIA_RESTORE_FAILED/);
});

test('restore.env quotes values so bash source preserves presigned URLs containing &', async (t) => {
  const { state, cloudConfig } = await sampleBackupState();
  const presignedUrl = 'https://s3.pub1.infomaniak.cloud/bucket/restore/one.pgdump.age?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=foo/bar&X-Amz-Signature=deadbeef';
  const restoreCfg = cloudConfig(state, {
    restore: {
      url: presignedUrl,
      cipherSha256: 'c'.repeat(64),
      plainSha256: 'd'.repeat(64),
      ageIdentity: 'AGE-SECRET-KEY-1EPHEMERALTESTKEY',
    },
  });
  const restoreEnvContent = extractWriteFile(restoreCfg, '/opt/gaia/restore.env');
  const dir = mkdtempSync(join(tmpdir(), 'gaia-restore-env-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const envFile = join(dir, 'restore.env');
  writeFileSync(envFile, restoreEnvContent);

  const res = spawnSync('bash', ['-c', 'set -a; source "$1"; printf "%s" "$GAIA_RESTORE_URL"', 'bash', envFile], {
    encoding: 'utf8',
  });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout, presignedUrl);
});

test('restore bootstrap guards /dev/console writes so a console error cannot fail the restore or ERR trap', async () => {
  const { state, cloudConfig } = await sampleBackupState();
  const restoreCfg = cloudConfig(state, {
    restore: {
      url: 'https://s3.pub1.infomaniak.cloud/bucket/restore/one.pgdump.age?X-Amz-Signature=deadbeef',
      cipherSha256: 'c'.repeat(64),
      plainSha256: 'd'.repeat(64),
      ageIdentity: 'AGE-SECRET-KEY-1EPHEMERALTESTKEY',
    },
  });
  const cmdMatch = restoreCfg.match(/  - \[ bash, -c, (".+") \]/);
  assert.ok(cmdMatch, 'expected bash runcmd in restore cloudConfig');
  const bootstrap = JSON.parse(cmdMatch[1]);
  assert.doesNotMatch(bootstrap, /tee \/dev\/console/);
  assert.match(bootstrap, /trap 'echo GAIA_RESTORE_FAILED; echo GAIA_RESTORE_FAILED > \/dev\/console 2>\/dev\/null \|\| true' ERR/);
  assert.match(bootstrap, /if \[ "\$ready" -ne 1 \]; then\n  echo GAIA_RESTORE_FAILED; echo GAIA_RESTORE_FAILED > \/dev\/console 2>\/dev\/null \|\| true/);
  assert.match(bootstrap, /echo GAIA_RESTORE_READY; echo GAIA_RESTORE_READY > \/dev\/console 2>\/dev\/null \|\| true/);
});

test('gaia-backup-agent.service preserves /run/gaia-backup across restarts and configures tmpfiles.d', async () => {
  const { state, cloudConfig } = await sampleBackupState();
  const cfg = cloudConfig(state);
  const unit = extractWriteFile(cfg, '/etc/systemd/system/gaia-backup-agent.service');
  assert.doesNotMatch(unit, /RuntimeDirectory=/);
  assert.doesNotMatch(unit, /RuntimeDirectoryMode=/);
  assert.match(unit, /^ExecStartPre=\/bin\/mkdir -p \/run\/gaia-backup$/m);
  assert.match(unit, /^ExecStartPre=\/bin\/chmod 0700 \/run\/gaia-backup$/m);

  assert.match(cfg, /- path: \/etc\/tmpfiles\.d\/gaia-backup\.conf\n    permissions: '0644'/);
  const tmpfiles = extractWriteFile(cfg, '/etc/tmpfiles.d/gaia-backup.conf');
  assert.equal(tmpfiles, 'd /run/gaia-backup 0700 root root -\n');
});

test('provision generates backup metadata in state and cloud-init user-data without OpenStack/S3 secrets', (t) => {
  const f = fixture(t, {
    state: null,
    cloud: { records: [], servers: [], ips: [], zonePolls: 0 },
  });
  const result = f.run([]);
  // Stops at waitForDns because espaces.example.ch has no real DNS, after saving state & creating the VM.
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Attente DNS dépassée/);
  const saved = JSON.parse(readFileSync(f.stateFile, 'utf8'));
  assert.match(saved.backupSecret, /^[a-f0-9]{64}$/);
  assert.match(saved.backupAgeRecipient, /^age1[0-9a-z]+$/);
  assert.match(saved.backupAgeIdentity, /^AGE-SECRET-KEY-1[0-9A-Z]+$/);
  assert.equal(saved.backupBucket, `gaia-backup-${saved.resource}`);
  const cloud = f.cloudState();
  assert.equal(cloud.createdUserData.length, 1);
  const userData = cloud.createdUserData[0].userData;
  assert.match(userData, /\/opt\/gaia\/backup-agent\.py/);
  assert.match(userData, /\/opt\/gaia\/backup-agent\.env/);
  assert.doesNotMatch(userData, new RegExp(saved.backupAgeIdentity));
  // Ensure waitForDns checked zone status before calling resolve4
  const zoneShowCount = cloud.calls.filter(({ args }) => args[0] === 'zone' && args[1] === 'show').length;
  assert.ok(zoneShowCount >= 2, 'waitForDns must poll zone show until ACTIVE/NONE');
});
