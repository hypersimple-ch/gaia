import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { assertClean, disposableCheckout, launch, projects, stop, unrelatedDatabase, until } from './preview-harness.mjs';

test('failed gateway startup cleans up the preview and preserves unrelated data', { timeout: 1_500_000 }, async t => {
  const root = mkdtempSync(join(tmpdir(), 'gaia-preview-failure-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const checkout = disposableCheckout(root, 'broken');
  const persistent = unrelatedDatabase(t);
  writeFileSync(join(checkout, 'infra/Caddyfile'), 'not a valid Caddyfile {\n');
  const failed = launch(checkout);
  try {
    const owned = await until(() => {
      const result = projects(checkout);
      return result.length && result;
    }, failed);
    assert.notEqual(await failed.done, 0, failed.output);
    assert.doesNotMatch(failed.output, /--ignore-certificate-errors-spki-list=/);
    assertClean(checkout, owned);
    persistent.assertRunning();
  } finally { await stop(failed); }
});
