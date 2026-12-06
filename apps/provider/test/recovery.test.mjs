import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { POST } from '../app/api/workspaces/[slug]/recovery/route.ts';
import { initializeProvider } from '../lib/runtime.ts';

const consoleOrigin = 'http://127.0.0.1:47510';
const credentials = { email: 'operateur@example.test', password: 'mot-de-passe-fictif-pour-essai' };
const verifiedSecret = 'test-only-verified-secret';
const previousSecret = 'test-only-previous-secret';
const tenantOrigin = (slug) => `https://${slug}.localhost`;

async function awaitStatus(workspaces, slug, status) {
  const until = Date.now() + 3_000;
  let workspace;
  do {
    workspace = workspaces.list().find((row) => row.slug === slug);
    if (workspace?.status === status) return workspace;
    await delay(10);
  } while (Date.now() < until);
  assert.equal(workspace?.status, status);
}

test('recovery POSTs continue only eligible workspaces, without another deployment or disclosure', { timeout: 10_000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'gaia-66-recovery-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const command = join(directory, 'provision.mjs');
  const calls = join(directory, 'calls');
  await writeFile(command, `#!/usr/bin/env node
import { appendFileSync, readFileSync } from 'node:fs';
appendFileSync(${JSON.stringify(calls)}, 'call\\n');
const { slug } = JSON.parse(readFileSync(0, 'utf8'));
if (slug === 't66-recover') process.exit(1);
if (slug === 't66-subnet' || slug === 't66-failed') {
  console.error('private diagnostic with secret');
  console.log(JSON.stringify({ error: slug === 't66-subnet' ? 'subnet_exhausted' : 'provision_failed' }));
  process.exit(1);
}
console.log(JSON.stringify({ origin: 'https://' + slug + '.localhost', provisionSecret: ${JSON.stringify(previousSecret)} }));
`, { mode: 0o700 });
  Object.assign(process.env, {
    GAIA_PROVIDER_ORIGIN: consoleOrigin,
    GAIA_PROVIDER_EMAIL: credentials.email,
    GAIA_PROVIDER_PASSWORD: credentials.password,
    GAIA_PROVIDER_STATE_DIR: directory,
    GAIA_PROVIDER_STATE_KEY: '66'.repeat(32),
    GAIA_TENANT_ORIGIN_SUFFIX: 'localhost',
    GAIA_PROVISION_COMMAND: command,
  });

  const { access, workspaces } = initializeProvider();
  const cookie = access.signIn(new URLSearchParams(credentials)).cookie.split(';')[0];
  const { session: { csrf } } = access.sessionFor(cookie);
  const create = (slug) => workspaces.create(new URLSearchParams({ slug, name: slug, logoUrl: '', color: '#263e6c', email: 'admin@example.test' }));
  const post = (slug, action, fields = {}, headers = {}) => POST(new Request(`${consoleOrigin}/api/workspaces/${slug}/recovery`, {
    method: 'POST',
    headers: { cookie, origin: consoleOrigin, ...headers },
    body: new URLSearchParams({ csrf, action, ...fields }),
  }), { params: Promise.resolve({ slug }) });

  const attempts = [];
  const { promise: releaseRecovery, resolve: finishRecovery } = Promise.withResolvers();
  t.mock.method(globalThis, 'fetch', async (url, { headers }) => {
    const { hostname, origin, pathname } = new URL(url);
    assert.equal(pathname, '/api/provision');
    attempts.push(hostname);
    const effectiveSecret = hostname === 't66-resume.localhost' ? previousSecret : verifiedSecret;
    if (headers.authorization !== `Bearer ${effectiveSecret}` || (hostname === 't66-resume.localhost' && attempts.filter((host) => host === hostname).length === 1)) {
      return new Response(null, { status: 503 });
    }
    if (hostname === 't66-recover.localhost') await releaseRecovery;
    return Response.json({ invitationUrl: `${origin}/invitation#token=fixture-token`, expiresAt: new Date(Date.now() + 60_000).toISOString() });
  });

  const recover = create('t66-recover');
  const correct = create('t66-correct');
  const resume = create('t66-resume');
  const exhausted = create('t66-subnet');
  const failed = create('t66-failed');
  const subnet = await awaitStatus(workspaces, exhausted, 'subnet_exhausted');
  const generic = await awaitStatus(workspaces, failed, 'provision_failed');
  assert.equal(subnet.origin, null);
  assert.equal(generic.origin, null);
  await awaitStatus(workspaces, recover, 'deployment_uncertain');
  await awaitStatus(workspaces, correct, 'invitation_pending');
  await awaitStatus(workspaces, resume, 'invitation_pending');

  const recoveredFields = { origin: tenantOrigin(recover), provisionSecret: verifiedSecret };
  assert.equal((await post(recover, 'recover', recoveredFields, { origin: 'http://127.0.0.1:1' })).status, 403);
  assert.equal((await post(recover, 'recover', { ...recoveredFields, csrf: 'incorrect' })).status, 403);
  assert.equal((await post(recover, 'recover', recoveredFields, { cookie: '' })).status, 401);
  assert.match((await post(recover, 'resume')).headers.get('location'), /reprise=etat/);
  assert.match((await post(correct, 'recover', recoveredFields)).headers.get('location'), /reprise=etat/);

  const scope = { vue: 'deploiement-bloque', q: 't66 recover' };
  const invalid = await post(recover, 'recover', { ...recoveredFields, ...scope, origin: `${tenantOrigin(recover)}/` });
  assert.equal(invalid.status, 303);
  assert.equal(invalid.headers.get('location'), '/workspaces/t66-recover/branding?vue=deploiement-bloque&q=t66+recover&reprise=recover#reprise');
  assert.equal(workspaces.list().find(({ slug }) => slug === recover).status, 'deployment_uncertain');

  const [first, second] = await Promise.all([post(recover, 'recover', { ...recoveredFields, ...scope }), post(recover, 'recover', { ...recoveredFields, ...scope })]);
  finishRecovery();
  assert.deepEqual(new Set([first.headers.get('location'), second.headers.get('location')]), new Set([
    '/workspaces/t66-recover/branding?vue=deploiement-bloque&q=t66+recover#reprise',
    '/workspaces/t66-recover/branding?vue=deploiement-bloque&q=t66+recover&reprise=etat#reprise',
  ]));
  assert.equal((await awaitStatus(workspaces, recover, 'ready')).origin, tenantOrigin(recover));

  assert.equal((await post(correct, 'secret', { origin: tenantOrigin(recover), provisionSecret: verifiedSecret })).headers.get('location'), '/workspaces/t66-correct/branding#reprise');
  assert.equal((await awaitStatus(workspaces, correct, 'ready')).origin, tenantOrigin(correct));
  assert.equal((await post(resume, 'resume')).headers.get('location'), '/workspaces/t66-resume/branding#reprise');
  await awaitStatus(workspaces, resume, 'ready');

  assert.deepEqual(attempts.toSorted(), ['t66-correct.localhost', 't66-correct.localhost', 't66-recover.localhost', 't66-resume.localhost', 't66-resume.localhost']);
  assert.equal(await readFile(calls, 'utf8'), 'call\n'.repeat(5));
});
