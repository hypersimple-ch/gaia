import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const checkout = fileURLToPath(new URL('../../', import.meta.url));
const admin = 'admin@example.test';

function launch() {
  const child = spawn('pnpm', ['preview:tenant', '--fixture', 'signed-in-admin'], {
    cwd: checkout, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const session = { child, output: '' };
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { session.output += chunk; });
  session.done = once(child, 'close').then(([code, signal]) => { session.status = code ?? signal; return session.status; });
  return session;
}

async function ready(session) {
  const deadline = Date.now() + 600_000;
  while (Date.now() < deadline) {
    const url = session.output.match(/Aperçu prêt : (\S+)/)?.[1];
    const pin = session.output.match(/--ignore-certificate-errors-spki-list=(\S+)/)?.[1];
    const state = session.output.match(/Session Playwright privée : ([^\n]+)/)?.[1];
    if (url && pin && state) return { url, pin, state };
    assert.equal(session.status, undefined, session.output);
    await sleep(500);
  }
  assert.fail(session.output);
}

async function stop(session) {
  if (session.status === undefined) process.kill(-session.child.pid, 'SIGINT');
  return Promise.race([session.done, sleep(180_000, undefined, { ref: false }).then(() => assert.fail(session.output))]);
}

async function api(page, path, body) {
  return page.evaluate(async ({ path, body }) => {
    const response = await fetch(path, body === undefined ? undefined : {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    return { status: response.status, data: await response.json() };
  }, { path, body });
}

async function adminPage(context, entry) {
  const page = await context.newPage();
  assert.equal((await page.goto(entry.url)).status(), 200);
  await page.getByRole('heading', { name: 'Administration', exact: true }).waitFor();
  assert.equal(new URL(page.url()).pathname, '/administration');
  assert.deepEqual(await api(page, '/api/me'), { status: 200, data: { email: admin, role: 'admin', designer: false } });
  return page;
}

test('signed-in admin handoffs enter protected pages and isolate sessions and company data', { timeout: 1_500_000 }, async () => {
  const sessions = [];
  let browser;
  try {
    const first = launch(); sessions.push(first);
    const a = await ready(first);
    const second = launch(); sessions.push(second);
    const b = await ready(second);
    assert.notEqual(new URL(a.url).hostname, new URL(b.url).hostname);
    assert.notEqual(new URL(a.url).origin, new URL(b.url).origin);
    assert.notEqual(a.state, b.state);
    for (const entry of [a, b]) assert.equal(statSync(entry.state).mode & 0o077, 0);
    browser = await chromium.launch({ channel: 'chrome', args: [`--ignore-certificate-errors-spki-list=${a.pin},${b.pin}`] });
    const contextA = await browser.newContext({ storageState: a.state });
    const contextB = await browser.newContext({ storageState: b.state });
    const pageA = await adminPage(contextA, a);
    const pageB = await adminPage(contextB, b);
    const guest = await browser.newContext();
    const guestPage = await guest.newPage();
    await guestPage.goto(a.url);
    await guestPage.waitForURL('**/connexion');
    const cross = await contextA.newPage();
    await cross.goto(b.url);
    await cross.waitForURL('**/connexion');
    assert.equal((await api(cross, '/api/me')).status, 401);
    const invite = { email: 'colleague@example.test', role: 'member', designer: false };
    assert.equal((await api(pageA, '/api/admin/invitations', invite)).status, 201);
    assert.deepEqual((await api(pageA, '/api/admin/users')).data.invitations.map(item => item.email), [invite.email]);
    assert.deepEqual((await api(pageB, '/api/admin/users')).data.invitations, []);
    assert.notEqual(await stop(first), 0);
    assert.equal(existsSync(a.state), false);
    await pageB.reload();
    assert.equal((await api(pageB, '/api/me')).status, 200);
    assert.deepEqual((await api(pageB, '/api/admin/users')).data.invitations, []);
    assert.notEqual(await stop(second), 0);
    assert.equal(existsSync(b.state), false);
  } finally {
    await browser?.close();
    await Promise.all(sessions.map(stop));
  }
});
