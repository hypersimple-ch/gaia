import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { readInventory } from '../google-login-inventory.mjs';

test('preserves only observed booleans; unavailable, invalid and missing origins block cutover', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'gaia-inventory-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, 'provider.sqlite');
  const db = new DatabaseSync(path);
  db.exec('CREATE TABLE workspace (slug TEXT PRIMARY KEY, origin TEXT)');
  const insert = db.prepare('INSERT INTO workspace VALUES (?, ?)');
  for (const slug of ['enabled', 'disabled', 'unavailable', 'malformed', 'redirected']) {
    insert.run(slug, `https://${slug}.example.test`);
  }
  insert.run('missing', null);
  insert.run('wrong', 'https://other.example.test');
  db.close();
  const requests = [];
  const report = await readInventory(path, 'example.test', async (url, options) => {
    requests.push(url);
    assert.equal(options.method, 'GET');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers, undefined);
    return {
      enabled: Response.json({ google: true }),
      disabled: Response.json({ google: false }),
      unavailable: new Response('', { status: 503 }),
      malformed: Response.json({ google: 'false' }),
      redirected: new Response('', { status: 302 }),
    }[new URL(url).hostname.split('.')[0]];
  });
  assert.equal(report.cutoverBlocked, true);
  assert.deepEqual(report.records.map(({ slug, effectiveGoogle, settingToPreserve }) => [slug, effectiveGoogle, settingToPreserve]), [
    ['disabled', false, false], ['enabled', true, true], ['malformed', null, null],
    ['missing', null, null], ['redirected', null, null], ['unavailable', null, null], ['wrong', null, null],
  ]);
  assert.ok(report.records.filter(x => x.settingToPreserve === null).every(x => x.reason));
  assert.equal(requests.length, 5);
  const check = new DatabaseSync(path, { readOnly: true });
  assert.equal(check.prepare('SELECT count(*) AS n FROM workspace').get().n, 7);
  check.close();
});
