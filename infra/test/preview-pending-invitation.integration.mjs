import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { launchPreviewBrowser } from '../../scripts/preview-browser.mjs';
import { disposableCheckout, launch, previewImages, ready, stop } from './preview-harness.mjs';

const email = 'ada@example.test';
const password = 'Preview-only-passphrase';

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
    const first = launch(disposableCheckout(root, 'a'), 'pending-invitation'); sessions.push(first);
    const a = await ready(first, '/invitation');
    const second = launch(disposableCheckout(root, 'b'), 'pending-invitation'); sessions.push(second);
    const b = await ready(second, '/invitation');
    const originA = new URL(a.url).origin;
    const originB = new URL(b.url).origin;
    assert.notEqual(originA, originB);
    assert.ok(new URL(a.url).hash !== new URL(b.url).hash, 'Invitations must differ');
    browser = await launchPreviewBrowser({ args: [`--ignore-certificate-errors-spki-list=${a.pin},${b.pin}`] });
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
    assert.deepEqual(previewImages(first.checkout), []);
    await pending(pageB, b.url);
  } finally {
    await browser?.close();
    await Promise.all(sessions.map(stop));
    for (const session of sessions) assert.deepEqual(previewImages(session.checkout), []);
    rmSync(root, { recursive: true, force: true });
  }
});
