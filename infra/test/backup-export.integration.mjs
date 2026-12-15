import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const server = fileURLToPath(new URL('../../apps/backend/dist/server.js', import.meta.url));
const exporter = new URL('../export-tenant-backup.sh', import.meta.url);
const password = 'backup-test-only';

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

async function startBackend(t, url) {
  const child = spawn(process.execPath, [server], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      PORT: '0',
      PUBLIC_ORIGIN: 'https://backup.test',
      DATABASE_URL: url,
      BETTER_AUTH_SECRET: 'backup-test-only-secret-not-for-production',
      PROVISION_SECRET: password,
    },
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

test('export-tenant-backup.sh dumps public (without session data) and gaia_chat, excludes gaia_journal, and restores cleanly', { timeout: 60_000 }, async (t) => {
  const id = docker([
    'run', '--detach', '--rm', '--pull=never', '-p', '127.0.0.1::5432',
    '-e', 'POSTGRES_USER=gaia', '-e', `POSTGRES_PASSWORD=${password}`, 'postgres:17-alpine',
  ]).toString().trim();
  t.after(() => docker(['stop', id]));
  docker(['exec', id, 'sh', '-c', 'for i in $(seq 1 100); do pg_isready -h 127.0.0.1 -U gaia && exit; sleep .1; done; exit 1']);
  const address = docker(['port', id, '5432']).toString().trim();
  const query = (input, db = 'gaia') => docker(
    ['exec', '-i', id, 'psql', '-XAtq', '-v', 'ON_ERROR_STOP=1', '-U', 'gaia', '-d', db],
    { input },
  ).toString().trim();

  const url = `postgresql://gaia:${password}@${address}/gaia`;
  await (await startBackend(t, url))();

  // Populate realistic rows across public, gaia_journal, and gaia_chat.
  query(`
    INSERT INTO public.gaia_workspace (name, logo_url, color, admin_email, invitation_nonce)
    VALUES ('Société A', 'https://backup.test/logo.png', '#263E6C', 'admin@societe-a.test', 'nonce-1');

    INSERT INTO public."user" (id, name, email, "emailVerified", "createdAt", "updatedAt")
    VALUES ('user-1', 'Alice', 'alice@societe-a.test', true, now(), now());

    INSERT INTO public.session (id, "expiresAt", token, "createdAt", "updatedAt", "userId")
    VALUES ('sess-1', now() + interval '1 day', 'ephemeral-session-token-secret', now(), now(), 'user-1');

    INSERT INTO public.gaia_feedback (user_id, email, page, message)
    VALUES ('user-1', 'alice@societe-a.test', 'chat', 'Sauvegarde test feedback');

    INSERT INTO gaia_journal.gaia_admin_event (actor_email, action, target_email)
    VALUES ('admin@societe-a.test', 'invitation_created', 'journal-only-secret@societe-a.test');

    INSERT INTO gaia_chat.model_attempt (id, trace, reported_model)
    VALUES ('11111111-1111-1111-1111-111111111111', '{"model":"ch-model"}'::jsonb, 'ch-model');

    INSERT INTO gaia_chat.gaia_thread_request (user_id, request_id, thread_id)
    VALUES ('user-1', 'req-1', 'thread-1');

    INSERT INTO gaia_chat.mastra_threads (id, "resourceId", title, metadata, "createdAt", "updatedAt")
    VALUES ('thread-1', 'user-1', 'Sujet confidentiel', '{"gaiaRunStatus":"idle"}'::jsonb, now(), now());
  `);

  const scriptBytes = readFileSync(exporter);
  const runExporter = ({ db = 'gaia', args = [], fail = false } = {}) => {
    const envArgs = db ? ['-e', `PGDATABASE=${db}`] : [];
    return docker(['exec', '-i', '-e', 'PGUSER=gaia', ...envArgs, id, 'bash', '-s', ...args], { input: scriptBytes, fail });
  };

  // Reject CLI arguments and missing PGDATABASE
  const argErr = runExporter({ args: ['unexpected-arg'], fail: true });
  assert.equal(argErr.status, 2);
  const missingDbErr = runExporter({ db: '', fail: true });
  assert.match(missingDbErr.stderr, /PGDATABASE/);

  // Export and inspect pg_restore --list and --file=-
  const dump = runExporter();
  const list = docker(['exec', '-i', id, 'pg_restore', '--list'], { input: dump }).toString();
  assert.match(list, /SCHEMA - gaia_chat/);
  assert.match(list, /TABLE DATA public gaia_workspace/);
  assert.match(list, /TABLE DATA gaia_chat model_attempt/);
  assert.match(list, /TABLE DATA gaia_chat mastra_threads/);
  assert.doesNotMatch(list, /TABLE DATA public session/);
  assert.doesNotMatch(list, /gaia_journal|gaia_admin_event/);

  const unpacked = docker(['exec', '-i', id, 'pg_restore', '--file=-'], { input: dump }).toString();
  assert.match(unpacked, /Société A/);
  assert.match(unpacked, /Sauvegarde test feedback/);
  assert.match(unpacked, /Sujet confidentiel/);
  assert.match(unpacked, /ch-model/);
  assert.doesNotMatch(unpacked, /ephemeral-session-token-secret/);
  assert.doesNotMatch(unpacked, /gaia_journal|gaia_admin_event|journal-only-secret@societe-a\.test/);

  // Restore into a completely fresh empty DB and start backend on it
  query('CREATE DATABASE restored;');
  query('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS gaia_chat CASCADE; DROP SCHEMA IF EXISTS gaia_journal CASCADE;', 'restored');
  docker(['exec', '-i', id, 'pg_restore', '--exit-on-error', '--no-owner', '--no-privileges', '-U', 'gaia', '-d', 'restored'], { input: dump });

  await (await startBackend(t, `postgresql://gaia:${password}@${address}/restored`))();
  assert.equal(query('SELECT name FROM public.gaia_workspace;', 'restored'), 'Société A');
  assert.equal(query('SELECT message FROM public.gaia_feedback;', 'restored'), 'Sauvegarde test feedback');
  assert.equal(query('SELECT count(*) FROM public.session;', 'restored'), '0');
  assert.equal(query('SELECT title FROM gaia_chat.mastra_threads;', 'restored'), 'Sujet confidentiel');
  assert.equal(query('SELECT reported_model FROM gaia_chat.model_attempt;', 'restored'), 'ch-model');
  assert.equal(query('SELECT count(*) FROM gaia_journal.gaia_admin_event;', 'restored'), '0');

  // Refuse legacy DB containing public.gaia_admin_event
  query('CREATE TABLE public.gaia_admin_event (LIKE gaia_journal.gaia_admin_event);');
  const legacyErr = runExporter({ fail: true });
  assert.equal(legacyErr.status, 1);
  assert.match(legacyErr.stderr, /journal/i);
});
