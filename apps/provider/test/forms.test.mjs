import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { protectedForm } from '../lib/forms.ts';
import { initializeProvider } from '../lib/runtime.ts';

const origin = 'http://127.0.0.1:3101';
const credentials = { email: 'provider@example.test', password: 'mot-de-passe-fictif-pour-essai' };

function signIn(access) {
  const { cookie: setCookie } = access.signIn(new URLSearchParams(credentials));
  const cookie = setCookie.split(';')[0];
  const { id, session } = access.sessionFor(cookie);
  return { cookie, id, csrf: session.csrf };
}

const encoder = new TextEncoder();
function request(cookie, body) {
  return new Request(origin, {
    method: 'POST', duplex: 'half', body,
    headers: { origin, cookie, 'content-type': 'application/x-www-form-urlencoded' },
  });
}

function streamedForm(csrf, bytes) {
  const prefix = `csrf=${csrf}&value=`;
  return new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(prefix));
      controller.enqueue(encoder.encode('x'.repeat(bytes - prefix.length)));
      controller.close();
    },
  });
}

test('protected operations bound streamed forms and reject a session revoked during the body read', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'gaia-next-forms-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  Object.assign(process.env, {
    GAIA_PROVIDER_ORIGIN: origin,
    GAIA_PROVIDER_EMAIL: credentials.email,
    GAIA_PROVIDER_PASSWORD: credentials.password,
    GAIA_PROVIDER_STATE_DIR: directory,
    GAIA_PROVIDER_STATE_KEY: '01'.repeat(32),
    GAIA_TENANT_ORIGIN_SUFFIX: 'localhost',
    GAIA_PROVISION_COMMAND: '/usr/bin/false',
  });
  const { access } = initializeProvider();

  await t.test('16 KiB by default, 32 KiB for create, inclusive', async () => {
    const { cookie, csrf } = signIn(access);
    assert.ok((await protectedForm(request(cookie, streamedForm(csrf, 16_384)))).form.has('value'));
    assert.equal((await protectedForm(request(cookie, streamedForm(csrf, 16_385)))).status, 400);
    assert.ok((await protectedForm(request(cookie, streamedForm(csrf, 32_768)), 32_768)).form.has('value'));
    assert.equal((await protectedForm(request(cookie, streamedForm(csrf, 32_769)), 32_768)).status, 400);
  });

  await t.test('revalidates authentication after awaiting the body', async () => {
    const { cookie, id, csrf } = signIn(access);
    const { promise: reading, resolve: started } = Promise.withResolvers();
    const { promise: readingAllowed, resolve: send } = Promise.withResolvers();
    const body = new ReadableStream({
      async pull(controller) {
        started();
        await readingAllowed;
        controller.enqueue(encoder.encode(`csrf=${csrf}`));
        controller.close();
      },
    }, { highWaterMark: 0 });
    const result = protectedForm(request(cookie, body));
    await reading;
    access.signOut(id);
    send();
    assert.equal((await result).status, 403);
  });
});
