import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertClean, launchInTerminal, projects, source, stop, until } from './preview-harness.mjs';

// Not one of the preview-*.integration.mjs files that CI shards: it needs a display. `pnpm test:preview-window`.
// The rule is written again here on purpose: a preview that stopped opening its window must fail, not skip.
const display = process.platform === 'darwin' || process.env.DISPLAY || process.env.WAYLAND_DISPLAY;
const skip = display ? false : 'aucun affichage : nécessite macOS, ou Linux avec DISPLAY ou WAYLAND_DISPLAY';

test('a preview started in a terminal opens its window on the signed-in page, and Ctrl-C there removes it', { skip, timeout: 900_000 }, async () => {
  const session = launchInTerminal(source, 'signed-in-admin');
  try {
    const [, opened] = await until(() => session.output.match(/Fenêtre ouverte : (\S+)|Navigateur indisponible/), session);
    assert.doesNotMatch(session.output, /Navigateur indisponible/);
    assert.equal(new URL(opened).pathname, '/administration', session.output);
    const owned = projects(source);
    assert.notDeepEqual(owned, []);
    assert.notEqual(await stop(session), 0, session.output);
    assertClean(source, owned);
  } finally {
    // Last resort when Ctrl-C did not end the preview: hanging its terminal up stops what runs in it.
    await stop(session).finally(() => { if (session.status === undefined) session.child.kill(); });
  }
});
