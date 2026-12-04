import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const server = fileURLToPath(new URL('../../apps/backend/dist/server.js', import.meta.url));
const exporter = new URL('../export-tenant-public.sh', import.meta.url);
const password = 'journal-test-only';

function docker(args, { input, fail = false } = {}) {
  const result = spawnSync('docker', args, { input, timeout: 30_000 });
  if (result.error) throw result.error;
  if (fail) {
    assert.notEqual(result.status, 0);
    return result.stderr.toString();
  }
  assert.equal(result.status, 0, result.stderr.toString());
  return result.stdout;
}

async function startBackend(t, url) {
  const child = spawn(process.execPath, [server], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: '0', PUBLIC_ORIGIN: 'https://journal.test', DATABASE_URL: url,
      BETTER_AUTH_SECRET: 'journal-test-only-secret-not-for-production', PROVISION_SECRET: password },
  });
  const closed = new Promise((resolve) => child.once('close', resolve));
  const stop = async () => { child.kill('SIGTERM'); await closed; };
  t.after(stop);
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  await new Promise((resolve, reject) => {
    const lines = createInterface({ input: child.stdout });
    child.once('error', reject);
    child.once('close', (code) => reject(new Error(`Backend exited (${code}): ${stderr}`)));
    lines.on('line', (line) => { if (line.startsWith('Gaia backend listening on port ')) resolve(); });
  });
  return stop;
}

test('backend startup purges expired events and the supported export excludes retained journal data', { timeout: 60_000 }, async (t) => {
  const id = docker(['run', '--detach', '--rm', '--pull=never', '-p', '127.0.0.1::5432',
    '-e', 'POSTGRES_USER=gaia', '-e', `POSTGRES_PASSWORD=${password}`, 'postgres:17-alpine']).toString().trim();
  t.after(() => docker(['stop', id]));
  docker(['exec', id, 'sh', '-c', 'for i in $(seq 1 100); do pg_isready -h 127.0.0.1 -U gaia && exit; sleep .1; done; exit 1']);
  const address = docker(['port', id, '5432']).toString().trim();
  const query = (input) => docker(['exec', '-i', id, 'psql', '-XAtq', '-v', 'ON_ERROR_STOP=1', '-U', 'gaia'], { input }).toString().trim();

  const url = `postgresql://gaia:${password}@${address}/gaia`;
  await (await startBackend(t, url))();
  // Recreate the v3 storage boundary and age rows without waiting months.
  query(`ALTER TABLE IF EXISTS gaia_journal.gaia_admin_event SET SCHEMA public;
    ALTER TABLE public.gaia_admin_event DROP COLUMN reason;
    DROP TABLE public.gaia_credit_next_allocation, public.gaia_credit_renewal;
    DELETE FROM public.gaia_schema_feature_migration WHERE name = 'credit-renewal';
    DROP TABLE public.gaia_credit_alert_ack, public.gaia_credit_alert, public.gaia_credit_usage,
      public.gaia_credit_allocation, public.gaia_credit_cycle;
    ALTER TABLE public.gaia_member ADD COLUMN budget integer NOT NULL DEFAULT 0 CHECK (budget >= 0);
    ALTER TABLE public.gaia_member DROP COLUMN google_subject;
    ALTER TABLE public.gaia_workspace DROP COLUMN google_login_enabled, DROP COLUMN google_login_revision;
    DELETE FROM public.gaia_schema_migration WHERE version > 3;
    CREATE TABLE public.export_fixture (value text);
    INSERT INTO public.export_fixture VALUES ('ordinary-application-record');
    INSERT INTO public.gaia_admin_event (occurred_at, actor_email, action, target_email) VALUES
      (now() - interval '2160 hours', 'old-admin@example.test', 'invitation_created', 'expired-journal-only@example.test'),
      (now() - interval '2159 hours', 'admin@example.test', 'invitation_created', 'retained-journal-only@example.test');`);
  await startBackend(t, url);

  assert.equal(query('SELECT target_email FROM gaia_journal.gaia_admin_event ORDER BY target_email;'),
    'retained-journal-only@example.test');
  query(`UPDATE gaia_journal.gaia_admin_event SET action = 'member_budget_changed',
    reason = 'Motif réservé au journal' WHERE target_email = 'retained-journal-only@example.test';`);
  const exportPublic = (fail = false) => docker(['exec', '-i', '-e', 'PGUSER=gaia', '-e', 'PGDATABASE=gaia',
    id, 'bash', '-s'], { input: readFileSync(exporter), fail });
  const dump = exportPublic();
  const unpacked = docker(['exec', '-i', id, 'pg_restore', '--file=-'], { input: dump }).toString();
  assert.match(unpacked, /ordinary-application-record/);
  assert.doesNotMatch(unpacked, /gaia_admin_event|journal-only@example\.test|Motif réservé au journal/);

  // The exported public migration history must not prevent a new journal from starting empty.
  query('CREATE DATABASE restored;');
  docker(['exec', id, 'psql', '-Xq', '-v', 'ON_ERROR_STOP=1', '-U', 'gaia', '-d', 'restored', '-c', 'DROP SCHEMA public']);
  docker(['exec', '-i', id, 'pg_restore', '--exit-on-error', '-U', 'gaia', '-d', 'restored'], { input: dump });
  await startBackend(t, `postgresql://gaia:${password}@${address}/restored`);
  assert.equal(docker(['exec', id, 'psql', '-XAtq', '-v', 'ON_ERROR_STOP=1', '-U', 'gaia',
    '-d', 'restored', '-c', 'SELECT count(*) FROM gaia_journal.gaia_admin_event']).toString().trim(), '0');

  query('CREATE TABLE public.gaia_admin_event (LIKE gaia_journal.gaia_admin_event);');
  assert.match(exportPublic(true), /journal/i);
});
