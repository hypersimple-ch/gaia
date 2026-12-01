import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { saveState } from '../provision-common.mjs';

const observer = fileURLToPath(new URL('../dev-dashboard-pane.mjs', import.meta.url));
const project = 'gaia-local-0123456789abcdef-recette-alpe';
const oldId = 'a'.repeat(64);
const replacementId = 'b'.repeat(64);

async function expectOutput(read, pattern) {
  for (let i = 0; i < 100 && !pattern.test(read()); i++) await sleep(20);
  assert.match(read(), pattern);
}

test('a tenant pane switches streams once and does not replay an exited follower', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'gaia-follow-test-'));
  const marker = join(root, 'old-reader-closed');
  writeFileSync(join(root, 'docker'), `#!/usr/bin/env node
const { existsSync, writeFileSync } = require('node:fs');
if (process.argv.at(-1) === ${JSON.stringify(oldId)}) {
  process.on('SIGTERM', () => {
    writeFileSync(process.env.FOLLOW_TEST_MARKER, 'closed');
    process.exit(0);
  });
  console.log('first container log');
  setInterval(() => {}, 1000);
} else if (process.argv.at(-1) === 'c'.repeat(64)) {
  console.log('frontend container log');
} else {
  if (!existsSync(process.env.FOLLOW_TEST_MARKER)) console.error('overlapping readers');
  console.error('replacement container log');
}
`, { mode: 0o700 });
  const update = (id) => saveState(join(root, 'status.json'), {
    phase: 'watch', dockerAvailable: true, tenants: [{ slug: 'recette-alpe', project,
      services: { backend: { id, state: 'running', status: 'Up 1 second' },
        web: { id: 'c'.repeat(64), state: 'running', status: 'Up 1 second' } } }],
  });
  update(oldId);
  const child = spawn(process.execPath, [observer, root, 'tenant', project], {
    env: { ...process.env, PATH: `${root}:${process.env.PATH}`, FOLLOW_TEST_MARKER: marker },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const done = once(child, 'close');
  t.after(async () => {
    child.kill('SIGTERM');
    await done;
    rmSync(root, { recursive: true, force: true });
  });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8').on('data', (text) => { output += text; });
  }
  await expectOutput(() => output, /\[Backend\] first container log/);
  await expectOutput(() => output, /\[Frontend\] frontend container log/);
  update(replacementId);
  await expectOutput(() => output, /replacement container log/);
  await expectOutput(() => output, /Suivi terminé/);
  update(replacementId);
  await sleep(300);
  assert.doesNotMatch(output, /overlapping readers/);
  assert.equal(output.match(/Conteneur remplacé/g)?.length, 1);
  assert.equal(output.match(/replacement container log/g)?.length, 1);
});
