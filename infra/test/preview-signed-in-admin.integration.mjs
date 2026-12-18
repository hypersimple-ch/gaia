import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { launchPreviewBrowser } from '../../scripts/preview-browser.mjs';
import { disposableCheckout, docker, lines, source, launch, previewImages, ready, stop, until } from './preview-harness.mjs';

const admin = 'admin@example.test';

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
  assert.equal(new URL(page.url()).pathname, '/administration');
  // The fixture turns « Recueillir les avis » on, as the console fournisseur would: « Donner votre avis » shows.
  assert.deepEqual(await api(page, '/api/me'), { status: 200, data: { email: admin, role: 'admin', designer: false, feedbackEnabled: true } });
  return page;
}

test('signed-in admin handoffs enter protected pages and isolate sessions and company data', { timeout: 1_500_000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), 'gaia-admin-preview-test-'));
  const sessions = [];
  let browser;
  try {
    const first = launch(source, 'signed-in-admin'); sessions.push(first);
    const a = await ready(first, '/administration', { storageState: true });
    const edited = disposableCheckout(root, 'edited');
    const page = join(edited, 'apps/web/app/(tenant)/administration/page.tsx');
    writeFileSync(page, readFileSync(page, 'utf8').replace('title="Administration"', 'title="Espace de gestion révisé"'));
    const second = launch(edited, 'signed-in-admin'); sessions.push(second);
    const b = await ready(second, '/administration', { storageState: true });
    assert.notEqual(new URL(a.url).hostname, new URL(b.url).hostname);
    assert.notEqual(new URL(a.url).origin, new URL(b.url).origin);
    assert.notEqual(a.state, b.state);
    for (const entry of [a, b]) assert.equal(statSync(entry.state).mode & 0o077, 0);
    browser = await launchPreviewBrowser({ args: [`--ignore-certificate-errors-spki-list=${a.pin},${b.pin}`] });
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
    rmSync(root, { recursive: true, force: true });
  }
});

test('interrupting admin preparation cancels an in-flight protected page and cleans up', { timeout: 900_000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), 'gaia-admin-interruption-test-'));
  let session;
  try {
    const checkout = disposableCheckout(root, 'edited');
    const page = join(checkout, 'apps/web/app/(tenant)/administration/page.tsx');
    const original = readFileSync(page, 'utf8');
    const marker = 'gaia-preview-interruption-probe';
    // This edited protected page never finishes rendering. The marker tells us
    // the actual fixture browser has entered it, not just that Docker is ready.
    const delayed = original.replace(
      'const { member, history, sidebarCollapsed } = await loadTenantPanelContext({ requireAdmin: true });',
      `const { member, history, sidebarCollapsed } = await loadTenantPanelContext({ requireAdmin: true });
  console.log("${marker}");
  await new Promise(() => {});`,
    );
    assert.notEqual(delayed, original);
    writeFileSync(page, delayed);
    session = launch(checkout, 'signed-in-admin');
    await until(() => previewImages(checkout).some(image =>
      lines(docker('ps', '-q', '--filter', `ancestor=${image}`)).some(id =>
        docker('logs', '--tail', '100', id).includes(marker))), session);
    const start = Date.now();
    assert.notEqual(await stop(session), 0);
    assert.ok(Date.now() - start < 25_000, 'Stop waited for the browser navigation timeout');
    assert.deepEqual(previewImages(checkout), []);
  } finally {
    if (session) await stop(session);
    rmSync(root, { recursive: true, force: true });
  }
});
