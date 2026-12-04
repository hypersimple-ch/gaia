import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const source = fileURLToPath(new URL('../../', import.meta.url));
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(GAIA_|COMPOSE_|GOOGLE_LOGIN_|NODE_EXTRA_CA_CERTS$)/.test(key)));
const email = 'ada@example.test';
const password = 'Preview-only-passphrase';
const command = (cwd, binary, args) => execFileSync(binary, args, { cwd, env, encoding: 'utf8', timeout: 180_000 }).trim();

function checkoutAt(root, name) {
  const checkout = join(root, name);
  for (const file of command(source, 'git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard']).split('\0').filter(Boolean)) {
    const destination = join(checkout, file);
    mkdirSync(dirname(destination), { recursive: true });
    copyFileSync(join(source, file), destination);
  }
  command(checkout, 'pnpm', ['install', '--frozen-lockfile']);
  return checkout;
}

function launch(checkout) {
  const child = spawn('pnpm', ['preview:tenant', '--fixture', 'pending-invitation'], { cwd: checkout, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const session = { child, output: '', checkout };
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { session.output += chunk; });
  session.done = once(child, 'close').then(([code, signal]) => { session.status = code ?? signal; return session.status; });
  return session;
}

async function ready(session) {
  const deadline = Date.now() + 600_000;
  do {
    const url = session.output.match(/https:\/\/[^\s]+\/invitation#token=[^\s]+/)?.[0];
    const pin = session.output.match(/--ignore-certificate-errors-spki-list=([^\s'"]+)/)?.[1];
    if (url && pin) return { url, pin };
    assert.equal(session.status, undefined, 'Preview stopped before readiness');
    await sleep(500);
  } while (Date.now() < deadline);
  assert.fail('Preview did not report readiness');
}

const images = session => command(source, 'docker', ['image', 'ls', '--filter', `label=ch.hypersimple.gaia.preview.checkout=${session.checkout}/`, '--format', '{{.Repository}}:{{.Tag}}']);
async function stop(session) {
  if (session.status === undefined) process.kill(-session.child.pid, 'SIGINT');
  await Promise.race([session.done, sleep(180_000, undefined, { ref: false }).then(() => assert.fail('Preview did not stop'))]);
  assert.equal(images(session), '');
}

async function pending(page, url) {
  const response = page.url() === url ? await page.reload() : await page.goto(url);
  assert.equal(response.status(), 200);
  const recipient = page.getByLabel('Adresse e-mail');
  await recipient.waitFor();
  assert.equal(await recipient.inputValue(), email);
  await page.getByRole('button', { name: 'Créer mon accès' }).waitFor();
  assert.equal(await page.getByRole('button', { name: /Google/ }).count(), 0);
}

test('pending invitations admit the fictitious identity only within the accepting preview', { timeout: 1_500_000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), 'gaia-invitation-preview-test-'));
  const sessions = [];
  let browser;
  try {
    const first = launch(checkoutAt(root, 'a')); sessions.push(first);
    const a = await ready(first);
    const second = launch(checkoutAt(root, 'b')); sessions.push(second);
    const b = await ready(second);
    const originA = new URL(a.url).origin;
    const originB = new URL(b.url).origin;
    assert.notEqual(originA, originB);
    assert.ok(new URL(a.url).hash !== new URL(b.url).hash, 'Invitations must differ');
    browser = await chromium.launch({ channel: 'chrome', args: [`--ignore-certificate-errors-spki-list=${a.pin},${b.pin}`] });
    const contextA = await browser.newContext();
    const contextB = await browser.newContext();
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    await pending(pageA, a.url);
    await pending(pageB, b.url);
    // Browser fetch uses the same trusted TLS context as the interactive page.
    const request = (page, path, data) => page.evaluate(async ({ path, data }) => {
      const response = await fetch(path, data === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
      return response.status;
    }, { path, data });
    for (const page of [pageA, pageB]) {
      assert.equal(await request(page, '/api/me'), 401);
      assert.equal(await request(page, '/api/auth/sign-in/email', { email, password }), 401);
    }
    await pageA.getByRole('textbox', { name: 'Choisissez un mot de passe*', exact: true }).fill(password);
    await pageA.getByRole('textbox', { name: 'Répétez-le*', exact: true }).fill(password);
    await pageA.getByRole('button', { name: 'Créer mon accès' }).click();
    await pageA.waitForURL('**/connexion?invitation=acceptee');
    assert.equal(await request(pageA, '/api/auth/sign-in/email', { email, password }), 200);
    assert.equal(await request(pageA, '/api/me'), 200);
    await pending(pageB, b.url);
    assert.equal(await request(pageB, '/api/auth/sign-in/email', { email, password }), 401);
    assert.equal(await request(pageB, '/api/me'), 401);
    await stop(first);
    await pending(pageB, b.url);
  } finally {
    await browser?.close();
    await Promise.all(sessions.map(stop));
    rmSync(root, { recursive: true, force: true });
  }
});
