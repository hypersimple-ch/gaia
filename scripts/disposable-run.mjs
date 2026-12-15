// Shared disposable lifecycle: provides a private work directory, an abort signal on SIGINT/SIGTERM,
// failure stage tracking, and LIFO cleanup before removing the work directory, setting exit status
// 1 on error, 130 on SIGINT, or 143 on SIGTERM.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export async function withDisposableRun(use, { signals = process, prefix = 'gaia-run-', initialStage = 'démarrage' } = {}) {
  const work = mkdtempSync(join(tmpdir(), prefix));
  let stage = initialStage, signal;
  const closers = [];
  const controller = new AbortController();
  const stop = (name) => { signal ??= name; controller.abort(); };
  signals.on('SIGINT', stop);
  signals.on('SIGTERM', stop);

  try {
    const result = await use({
      work,
      signal: controller.signal,
      stage: (name) => { stage = name; },
      onCleanup: (label, action) => { closers.push([label, action]); },
    });
    if (signal) return;
    return result;
  } catch (error) {
    if (!signal) {
      console.error(`Échec (${stage}) : ${error.message}`);
      process.exitCode = 1;
    }
  } finally {
    let cleanupFailed = false;
    async function cleanup(label, action) {
      try { await action(); }
      catch (error) { cleanupFailed = true; console.error(`Échec (nettoyage ${label}) : ${error.message}`); }
    }
    // What was opened last depends on what was opened before it: close in reverse.
    for (const [label, action] of closers.toReversed()) await cleanup(label, action);
    if (!cleanupFailed) await cleanup('état', () => rmSync(work, { recursive: true, force: true }));
    if (cleanupFailed) {
      console.error(`État conservé pour diagnostic : ${work}`);
      process.exitCode = 1;
    } else if (signal && !process.exitCode) {
      process.exitCode = signal === 'SIGINT' ? 130 : 143;
    }
    signals.off('SIGINT', stop);
    signals.off('SIGTERM', stop);
  }
}
