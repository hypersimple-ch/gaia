// The rendered design check finds what it should and nothing else (#193): in two disposable copies of this
// checkout, one unmodified and one with known drift planted (design-drift.mjs), `pnpm check:design:screen`
// runs on the real interfaces, and the planted copy must add exactly the planted findings. It renders every
// screen twice: it runs alone, with `pnpm test:design-drift`, and in CI only when a pull request changes the
// check, its tests or DESIGN.md. With DESIGN_DRIFT_SHARD=n/m, both copies render only part n of m of the
// passes, as CI parts the check (see shardOf in check-design/screens.mjs).
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { shardOf } from '../../scripts/check-design/screens.mjs';
import { compareDrift, expectedDrift, plantDrift } from './design-drift.mjs';
import { disposableCheckout, docker, lines, previewImages, projects, start, stop } from './preview-harness.mjs';

const shard = process.env.DESIGN_DRIFT_SHARD || undefined;

// The end of what a command wrote, to say why it failed.
const tail = (output) => output.trim().split('\n').slice(-60).join('\n');

// Runs the check in a checkout, and returns its findings. It must finish on its own, without error, and leave
// no image behind: it removes its espace before its image.
async function check(checkout, findingsFile, sessions) {
  const session = start(checkout, ['check:design:screen', `--json=${findingsFile}`, ...(shard ? [`--shard=${shard}`] : [])],
    // Annotations would be read from the log of the test, should it print this output.
    { GITHUB_ACTIONS: 'false' });
  sessions.push(session);
  assert.equal(await session.done, 0, `pnpm check:design:screen dans ${checkout} :\n${tail(session.output)}`);
  assert.deepEqual(previewImages(checkout), [], `image laissée par ${checkout}`);
  return JSON.parse(readFileSync(findingsFile, 'utf8'));
}

// Removes what an interrupted check left of its espace and its image, by the label of its checkout.
function sweep(checkout) {
  for (const project of projects(checkout)) {
    const filter = `label=com.docker.compose.project=${project}`;
    const containers = lines(docker('ps', '-aq', '--filter', filter));
    if (containers.length) docker('rm', '-f', '-v', ...containers);
    const networks = lines(docker('network', 'ls', '-q', '--filter', filter));
    if (networks.length) docker('network', 'rm', ...networks);
    const volumes = lines(docker('volume', 'ls', '-q', '--filter', filter));
    if (volumes.length) docker('volume', 'rm', '-f', ...volumes);
  }
  const images = previewImages(checkout);
  if (images.length) docker('image', 'rm', '-f', ...images);
}

test('the rendered design check reports exactly the planted drift', { timeout: 7_200_000 }, async () => {
  const { passes, label } = shardOf(shard);
  const root = mkdtempSync(join(tmpdir(), 'gaia-design-drift-'));
  const sessions = [];
  const checkouts = [];
  try {
    const intact = disposableCheckout(root, 'intacte');
    checkouts.push(intact);
    const planted = disposableCheckout(root, 'plantee');
    checkouts.push(planted);
    plantDrift(planted);
    // One after the other: side by side, they would share the machine, and its states could time out.
    const baseline = await check(intact, join(root, 'intacte.json'), sessions);
    const after = await check(planted, join(root, 'plantee.json'), sessions);
    const { missing, extra, masked } = compareDrift({ baseline, planted: after, expected: expectedDrift(passes) });
    const list = (keys) => keys.map((key) => `  ${key}`).join('\n');
    assert.deepEqual(masked, [], `dérive plantée déjà signalée sur la copie intacte${label}, que le test ne peut pas distinguer :\n${list(masked)}`);
    assert.deepEqual(missing, [], `dérive plantée non signalée${label} :\n${list(missing)}`);
    assert.deepEqual(extra, [], `écarts ni plantés ni signalés sur la copie intacte${label} :\n${list(extra)}`);
  } finally {
    // A check still running is interrupted: it removes its espace and its image itself.
    await Promise.allSettled(sessions.map(stop));
    const leftovers = [];
    for (const checkout of checkouts) {
      try { sweep(checkout); } catch (error) { leftovers.push(error); }
    }
    rmSync(root, { recursive: true, force: true });
    if (leftovers.length) throw leftovers[0];
  }
});
