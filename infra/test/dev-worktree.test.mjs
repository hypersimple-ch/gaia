import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { parseEnv } from 'node:util';
import { initializePrimaryDev, prepareDevWorktree, startDevWorktree, localWorktreeProfile } from '../dev-worktree.mjs';

function checkout(t) {
  const root = mkdtempSync(join(tmpdir(), 'gaia-profile-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const main = join(root, 'main');
  const linked = join(root, 'linked');
  mkdirSync(main);
  const git = (...args) => execFileSync('git', ['-C', main, ...args], { stdio: 'ignore' });
  git('init');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--allow-empty', '-m', 'initial');
  git('worktree', 'add', '-b', 'linked', linked);
  for (const dir of [main, linked]) {
    mkdirSync(join(dir, 'infra'));
    writeFileSync(join(dir, 'infra/provision-local.mjs'), `import { mkdirSync, writeFileSync } from 'node:fs';\nconst root = process.env.GAIA_LOCAL_STATE_DIR; mkdirSync(root, { recursive: true }); for (const file of ['ca.crt', 'ca.key']) writeFileSync(root + '/' + file, 'fixture');\n`);
  }
  return { main, linked };
}

const readEnv = (path) => parseEnv(readFileSync(path, 'utf8'));

test('primary initialization fills missing settings without replacing existing credentials or origin', async (t) => {
  const { main } = checkout(t);
  const file = join(main, '.env');
  const password = 'already-configured-password';
  writeFileSync(file, `GAIA_PROVIDER_PASSWORD=${password}\nPORT=3199\nGAIA_PROVIDER_ORIGIN=http://localhost:3199\n`, { mode: 0o600 });
  await initializePrimaryDev(main);
  const env = readEnv(file);
  assert.equal(env.GAIA_PROVIDER_PASSWORD, password);
  assert.equal(env.GAIA_PROVIDER_ORIGIN, 'http://localhost:3199');
  assert.equal(env.PORT, '3199');
  assert.match(env.GAIA_PROVIDER_STATE_KEY, /^[a-f0-9]{64}$/);
  assert.equal(env.GAIA_LOCAL_STATE_DIR, join(main, '.gaia-local/tenants'));
  await initializePrimaryDev(main);
  assert.deepEqual(readEnv(file), env);
});

test('linked profile completes missing credentials without inheriting main identity or replacing its own password', async (t) => {
  const { main, linked } = checkout(t);
  writeFileSync(join(main, '.env'), 'GAIA_PROVIDER_STATE_KEY=' + 'a'.repeat(64) + '\nGAIA_PROVIDER_EMAIL=main@example.invalid\n');
  const profile = localWorktreeProfile(linked);
  mkdirSync(profile.directory, { recursive: true, mode: 0o700 });
  writeFileSync(profile.envFile, 'GAIA_PROVIDER_PASSWORD=already-configured-password\n', { mode: 0o600 });
  await prepareDevWorktree(linked);
  const session = await startDevWorktree(profile);
  try {
    const env = readEnv(profile.envFile);
    assert.equal(env.GAIA_PROVIDER_PASSWORD, 'already-configured-password');
    assert.equal(env.GAIA_PROVIDER_EMAIL, 'admin@example.invalid');
    assert.match(env.GAIA_PROVIDER_STATE_KEY, /^[a-f0-9]{64}$/);
    assert.notEqual(env.GAIA_PROVIDER_STATE_KEY, 'a'.repeat(64));
    assert.equal(env.GAIA_PROVIDER_ORIGIN, session.origin);
  } finally { session.release(); }
});

test('missing local inventory key is not regenerated and the diagnostic identifies the worktree', async (t) => {
  const { linked } = checkout(t);
  const profile = localWorktreeProfile(linked);
  await prepareDevWorktree(linked);
  const env = readEnv(profile.envFile);
  const incomplete = `GAIA_PROVIDER_PASSWORD=${env.GAIA_PROVIDER_PASSWORD}\n`;
  writeFileSync(profile.envFile, incomplete);
  writeFileSync(join(profile.directory, 'provider/provider.sqlite'), 'existing inventory', { mode: 0o600 });
  await assert.rejects(prepareDevWorktree(linked), (error) => {
    assert.match(error.message, /linked/);
    assert.match(error.message, /clé d’origine/);
    assert.ok(!error.message.includes(env.GAIA_PROVIDER_PASSWORD));
    return true;
  });
  assert.equal(readFileSync(profile.envFile, 'utf8'), incomplete);
});
