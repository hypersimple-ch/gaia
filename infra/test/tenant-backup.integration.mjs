import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const runner = fileURLToPath(new URL('../tenant-backup.sh', import.meta.url));
const image = 'postgres:17-alpine';
function docker(args, { fail = false, input } = {}) {
  const result = spawnSync('docker', args, { encoding: 'utf8', input, timeout: 30_000 });
  if (result.error) throw result.error;
  if (fail) assert.notEqual(result.status, 0, result.stdout);
  else assert.equal(result.status, 0, result.stderr);
  return (fail ? result.stderr : result.stdout).trim();
}

test('tenant retention, archive cleanup and rollback-safe restore against two real databases', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'gaia-backup-test-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const tenant = (slug, secret) => {
    const path = mkdtempSync(join(root, `${slug}-`));
    chmodSync(path, 0o700);
    const id = docker(['run', '--detach', '--rm', '--pull=never', '--env', 'POSTGRES_USER=gaia',
      '--env', 'POSTGRES_PASSWORD=fixture', '--mount', `type=bind,src=${path},dst=/archives`,
      '--mount', `type=bind,src=${runner},dst=/runner.sh,readonly`, image]);
    t.after(() => docker(['stop', id]));
    docker(['exec', id, 'sh', '-c', 'for i in $(seq 1 100); do pg_isready -h 127.0.0.1 -U gaia && exit; sleep .1; done; exit 1']);
    const query = (sql) => docker(['exec', '-i', id, 'psql', '-XAt', '-v', 'ON_ERROR_STOP=1', '-U', 'gaia'], { input: sql });
    const run = (args, options) => docker(['exec', '--user', `${process.getuid()}:${process.getgid()}`,
      '-e', 'PGUSER=gaia', '-e', 'PGDATABASE=gaia',
      '-e', 'GAIA_BACKUP_DIR=/archives', '-e', `PROVISION_SECRET=${secret.repeat(64)}`, id, 'bash', '/runner.sh', ...args], options);
    const dump = () => {
      const result = spawnSync('docker', ['exec', id, 'pg_dump', '-U', 'gaia', '-Fc', '-n', 'public', 'gaia'], { timeout: 30_000 });
      assert.equal(result.status, 0, result.stderr?.toString());
      return result.stdout;
    };
    return { path, query, run, dump };
  };
  const a = tenant('first', 'a');
  const b = tenant('second', 'b');
  const files = (tenant) => readdirSync(tenant.path).filter((name) => name.endsWith('.dump'));
  for (const tenant of [a, b]) {
    tenant.query(`CREATE TABLE public.gaia_schema_migration (version integer PRIMARY KEY);
      INSERT INTO public.gaia_schema_migration VALUES (2);
      CREATE TABLE public.fixture_marker (value text NOT NULL);
      CREATE TABLE public.session (id text PRIMARY KEY);`);
    assert.match(tenant.run(['backup'], { fail: true }), /migration/i);
    assert.deepEqual(files(tenant), []);
    tenant.query(`CREATE TABLE public.gaia_admin_event (occurred_at timestamptz NOT NULL, target_email text NOT NULL);
      CREATE TABLE public.gaia_invitation (expires_at timestamptz NOT NULL);
      CREATE TABLE public.gaia_workspace (invitation_expires_at timestamptz NOT NULL, invitation_consumed_at timestamptz);
      INSERT INTO public.gaia_invitation VALUES (now() + interval '1 day');
      INSERT INTO public.gaia_workspace VALUES (now() + interval '1 day', NULL);
      INSERT INTO public.gaia_schema_migration VALUES (3);`);
  }
  a.query(`INSERT INTO public.gaia_admin_event VALUES
    (now() - interval '2161 hours', 'expired-before'),
    (now() - interval '2159 hours', 'near-cutoff'),
    (now(), 'recent');
    INSERT INTO public.fixture_marker VALUES ('first');
    INSERT INTO public.session VALUES ('old-session');`);
  b.query(`INSERT INTO public.gaia_admin_event VALUES (now() - interval '2161 hours', 'second-only');
    INSERT INTO public.fixture_marker VALUES ('second');`);
  a.run(['backup']);
  assert.equal(a.query('SELECT string_agg(target_email, \' \' ORDER BY target_email) FROM public.gaia_admin_event;'), 'near-cutoff recent');
  assert.equal(b.query('SELECT target_email FROM public.gaia_admin_event;'), 'second-only');
  const [archive] = files(a);
  assert.ok(archive);
  assert.equal(a.run(['status']), archive);
  a.run(['backup']);
  assert.deepEqual(files(a), [archive]);
  a.query(`INSERT INTO public.fixture_marker VALUES ('keep-until-restore');`);
  const [prefix, timestamp] = archive.split('/').at(-1).match(/^(.+-)([0-9]{10})\.dump$/).slice(1);
  const stale = `${prefix}${Number(timestamp) - 31 * 86400}.dump`;
  renameSync(join(a.path, archive), join(a.path, stale));
  assert.match(a.run(['restore', stale], { fail: true }), /expir/i);
  assert.equal(a.query('SELECT count(*) FROM public.fixture_marker;'), '2');
  a.run(['backup']);
  assert.equal(files(a).includes(stale), false);
  const [latest] = files(a);
  const renamed = latest.replace(/^[a-f0-9]+-/, `${b.run(['namespace'])}-`);
  renameSync(join(a.path, latest), join(b.path, renamed));
  assert.match(b.run(['restore', renamed], { fail: true }), /tenant/i);
  assert.equal(b.query('SELECT value FROM public.fixture_marker;'), 'second');
  renameSync(join(b.path, renamed), join(a.path, latest));
  const archivePath = join(a.path, latest);
  const original = readFileSync(archivePath);
  const header = original.subarray(0, original.indexOf(10) + 1);
  writeFileSync(archivePath, Buffer.concat([header, Buffer.from('invalid archive')]));
  a.run(['restore', latest], { fail: true });
  assert.equal(a.query('SELECT count(*) FROM public.fixture_marker;'), '2');
  writeFileSync(archivePath, original);
  a.query(`INSERT INTO public.fixture_marker VALUES ('not-in-backup');`);
  a.run(['restore', latest]);
  assert.equal(a.query('SELECT count(*) FROM public.fixture_marker;'), '2');
  assert.equal(a.query('SELECT count(*) FROM public.session;'), '0');
  const inviteCounts = (tenant) => tenant.query(`
    SELECT count(*), count(*) FILTER (WHERE expires_at > now()) FROM public.gaia_invitation;
    SELECT count(*), count(*) FILTER (WHERE invitation_expires_at > now()) FROM public.gaia_workspace;`);
  assert.equal(inviteCounts(a), '1|0\n1|0');
  assert.equal(inviteCounts(b), '1|1\n1|1');
  // Historical snapshot fixture: this row has expired since the snapshot's effective capture.
  a.query(`INSERT INTO public.gaia_admin_event VALUES (now() - interval '2161 hours', 'expired-since-backup');
    INSERT INTO public.session VALUES ('historical-session');`);
  writeFileSync(archivePath, Buffer.concat([header, a.dump()]));
  a.query(`DELETE FROM public.gaia_admin_event; DELETE FROM public.fixture_marker;`);
  a.run(['restore', latest]);
  assert.equal(a.query('SELECT string_agg(target_email, \' \' ORDER BY target_email) FROM public.gaia_admin_event;'), 'near-cutoff recent');
  assert.equal(a.query('SELECT count(*) FROM public.fixture_marker;'), '2');
  assert.equal(a.query('SELECT count(*) FROM public.session;'), '0');
  assert.equal(b.query('SELECT target_email FROM public.gaia_admin_event;'), 'second-only');
});
