import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { launchPreviewBrowser } from '../../scripts/preview-browser.mjs';
import { assertClean, disposableCheckout, launch, projects, ready, stop, unrelatedDatabase } from './preview-harness.mjs';

async function checkLogin(preview, heading, browser) {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    assert.equal((await page.goto(preview.url)).status(), 200);
    await page.getByRole('heading', { name: heading, exact: true }).waitFor();
    await page.getByRole('button', { name: 'Continuer' }).waitFor();
    assert.equal(await page.getByRole('button', { name: /Google/ }).count(), 0);
  } finally { await context.close(); }
}

test('default previews serve their own checkout, remain independent, and clean up after stop', { timeout: 1_500_000 }, async t => {
  const root = mkdtempSync(join(tmpdir(), 'gaia-preview-test-'));
  const sessions = [];
  let browser;
  try {
    const a = disposableCheckout(root, 'a');
    const b = disposableCheckout(root, 'b');
    const page = join(b, 'apps/web/app/(tenant)/connexion/page.tsx');
    writeFileSync(page, readFileSync(page, 'utf8').replace('title="Connexion"', 'title="Connexion révisée"'));
    // An unrelated persistent development database must survive preview cleanup.
    const persistent = unrelatedDatabase(t);
    const first = launch(a); sessions.push(first);
    const firstEntry = await ready(first);
    const firstProjects = projects(a);
    assert.ok(firstProjects.length);
    const second = launch(b); sessions.push(second);
    const secondEntry = await ready(second);
    const secondProjects = projects(b);
    assert.ok(secondProjects.length);
    assert.notEqual(new URL(firstEntry.url).hostname, new URL(secondEntry.url).hostname);
    assert.notEqual(new URL(firstEntry.url).port, new URL(secondEntry.url).port);
    browser = await launchPreviewBrowser({ args: [`--ignore-certificate-errors-spki-list=${firstEntry.pin},${secondEntry.pin}`] });
    await checkLogin(firstEntry, 'Connexion', browser);
    await checkLogin(secondEntry, 'Connexion révisée', browser);
    assert.equal(first.status, undefined, first.output);
    assert.equal(second.status, undefined, second.output);
    assert.notEqual(await stop(first), 0, first.output);
    assertClean(a, firstProjects);
    await checkLogin(secondEntry, 'Connexion révisée', browser);
    assert.notEqual(await stop(second), 0, second.output);
    assertClean(b, secondProjects);
    persistent.assertRunning();
  } finally {
    await browser?.close();
    await Promise.all(sessions.map(stop));
    rmSync(root, { recursive: true, force: true });
  }
});
