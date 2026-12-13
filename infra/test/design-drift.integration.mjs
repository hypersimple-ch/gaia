// The rendered design check finds what it should and nothing else (#193): in two disposable copies of this
// checkout, one unmodified and one with known drift planted (design-drift.mjs), `pnpm check:design:screen`
// runs on the real interfaces, and the planted copy must add exactly the planted findings. It renders every
// screen twice: it runs alone, with `pnpm test:design-drift`, and in CI only when a pull request changes the
// check itself or this test (see .github/workflows/design-drift.yml). With DESIGN_DRIFT_SHARD=n/m, both
// copies render only part n of m of the passes, as CI parts the check (see shardOf in check-design/screens.mjs).
//
// In CI, the two copies render side by side, each on a machine of its own, and a third job compares them:
// DESIGN_DRIFT_COPY=intacte or plantee renders that copy alone and writes its findings to the file
// DESIGN_DRIFT_FINDINGS; DESIGN_DRIFT_COMPARE=<folder> then compares the intacte.json and plantee.json found in
// that folder, without rendering anything. Without either, as on a Mac, the test renders both copies, one
// after the other, and compares them.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { shardOf } from '../../scripts/check-design/screens.mjs';
import { compareDrift, expectedDrift, plantDrift } from './design-drift.mjs';
import { disposableCheckout, docker, lines, previewImages, projects, start, stop } from './preview-harness.mjs';

const shard = process.env.DESIGN_DRIFT_SHARD || undefined;
const copy = process.env.DESIGN_DRIFT_COPY || undefined;
const findingsOut = process.env.DESIGN_DRIFT_FINDINGS || undefined;
const compared = process.env.DESIGN_DRIFT_COMPARE || undefined;

// The two copies, by the name of their findings file.
const copies = ['intacte', 'plantee'];

// A mode set by halves would render nothing, or write nowhere: the test stops before starting anything.
if (copy !== undefined && !copies.includes(copy)) throw Error(`DESIGN_DRIFT_COPY=${copy} : attendu ${copies.join(' ou ')}.`);
if (copy !== undefined && findingsOut === undefined) throw Error('DESIGN_DRIFT_COPY sans DESIGN_DRIFT_FINDINGS : les écarts de la copie ne seraient écrits nulle part.');
if (copy !== undefined && compared !== undefined) throw Error('DESIGN_DRIFT_COPY et DESIGN_DRIFT_COMPARE ensemble : une copie se rend, ou deux se comparent.');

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
    // Containers first: a network or a volume in use cannot be removed.
    for (const [list, remove] of [[['ps', '-a'], ['rm', '-f', '-v']], [['network', 'ls'], ['network', 'rm']], [['volume', 'ls'], ['volume', 'rm', '-f']]]) {
      const ids = lines(docker(...list, '-q', '--filter', filter));
      if (ids.length) docker(...remove, ...ids);
    }
  }
  const images = previewImages(checkout);
  if (images.length) docker('image', 'rm', '-f', ...images);
}

// The findings of the copies `names`, each rendered in a disposable checkout of its own, the planted one with
// its drift, by the name of the copy.
async function render(names) {
  const root = mkdtempSync(join(tmpdir(), 'gaia-design-drift-'));
  const sessions = [];
  const checkouts = [];
  try {
    for (const name of names) {
      const checkout = disposableCheckout(root, name);
      checkouts.push(checkout);
      if (name === 'plantee') plantDrift(checkout);
    }
    const findings = {};
    // One after the other: side by side, they would share the machine, and its states could time out.
    for (const [index, name] of names.entries()) findings[name] = await check(checkouts[index], join(root, `${name}.json`), sessions);
    return findings;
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
}

// The planted copy adds exactly the planted drift to the findings of the unmodified copy.
function assertDrift({ intacte, plantee }) {
  const { passes, label } = shardOf(shard);
  const { missing, extra, masked } = compareDrift({ baseline: intacte, planted: plantee, expected: expectedDrift(passes) });
  const list = (keys) => keys.map((key) => `  ${key}`).join('\n');
  assert.deepEqual(masked, [], `dérive plantée déjà signalée sur la copie intacte${label}, que le test ne peut pas distinguer :\n${list(masked)}`);
  assert.deepEqual(missing, [], `dérive plantée non signalée${label} :\n${list(missing)}`);
  assert.deepEqual(extra, [], `écarts ni plantés ni signalés sur la copie intacte${label} :\n${list(extra)}`);
}

if (copy !== undefined) {
  test(`the rendered design check runs on the ${copy} copy`, { timeout: 3_600_000 }, async () => {
    const findings = await render([copy]);
    writeFileSync(findingsOut, JSON.stringify(findings[copy]));
  });
} else if (compared !== undefined) {
  test('the planted copy, rendered apart, adds exactly the planted drift', () => {
    const read = (name) => JSON.parse(readFileSync(join(compared, `${name}.json`), 'utf8'));
    assertDrift(Object.fromEntries(copies.map((name) => [name, read(name)])));
  });
} else {
  test('the rendered design check reports exactly the planted drift', { timeout: 7_200_000 }, async () => {
    assertDrift(await render(copies));
  });
}
