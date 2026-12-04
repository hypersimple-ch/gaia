import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { launchPreviewBrowser } from '../../scripts/preview-browser.mjs';
import { disposableCheckout, docker, launch, lines, previewImages, ready, stop, until } from './preview-harness.mjs';

// Discover resources using Docker ownership metadata rather than assuming a
// Compose layout or comparing the whole daemon (other checkouts may be active).
function projects(checkout) {
  const ids = previewImages(checkout).flatMap(image => lines(docker('ps', '-aq', '--filter', `ancestor=${image}`)));
  if (!ids.length) return [];
  return [...new Set(lines(docker('inspect', '--format', '{{index .Config.Labels "com.docker.compose.project"}}', ...ids)))];
}
function assertClean(checkout, ownedProjects) {
  assert.deepEqual(previewImages(checkout), []);
  for (const project of ownedProjects) {
    const filter = `label=com.docker.compose.project=${project}`;
    assert.equal(docker('ps', '-aq', '--filter', filter), '');
    assert.equal(docker('network', 'ls', '-q', '--filter', filter), '');
    assert.equal(docker('volume', 'ls', '-q', '--filter', filter), '');
  }
}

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

test('default previews serve their own checkout, remain independent, and clean up after stop and failed startup', { timeout: 1_500_000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), 'gaia-preview-test-'));
  const sessions = [];
  let browser;
  let persistentId, persistentVolume;
  try {
    const a = disposableCheckout(root, 'a');
    const b = disposableCheckout(root, 'b');
    const page = join(b, 'apps/web/app/(tenant)/connexion/page.tsx');
    writeFileSync(page, readFileSync(page, 'utf8').replace('title="Connexion"', 'title="Connexion révisée"'));
    // An unrelated persistent development database must survive preview cleanup.
    persistentId = docker('run', '-d', '--network', 'none',
      '-e', 'POSTGRES_PASSWORD=disposable-test', '-v', '/var/lib/postgresql/data', 'postgres:17-alpine');
    persistentVolume = docker('inspect', '--format', '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}', persistentId);
    assert.ok(persistentVolume);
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

    // Make the real gateway fail to start after its resources have been created.
    writeFileSync(join(b, 'infra/Caddyfile'), 'not a valid Caddyfile {\n');
    const failed = launch(b); sessions.push(failed);
    const failedProjects = await until(() => {
      const result = projects(b);
      return result.length && result;
    }, failed);
    assert.notEqual(await failed.done, 0, failed.output);
    assert.doesNotMatch(failed.output, /--ignore-certificate-errors-spki-list=/);
    assertClean(b, failedProjects);
    assert.equal(docker('inspect', '--format', '{{.Id}} {{.State.Running}}', persistentId), `${persistentId} true`);
    assert.equal(docker('volume', 'inspect', '--format', '{{.Name}}', persistentVolume), persistentVolume);
  } finally {
    await browser?.close();
    await Promise.all(sessions.map(stop));
    if (persistentId) docker('rm', '-f', '-v', persistentId);
    rmSync(root, { recursive: true, force: true });
  }
});
