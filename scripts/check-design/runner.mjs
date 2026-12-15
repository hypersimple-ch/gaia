// Bounded parallel task runner for the rendered design check: validates --concurrency and runs
// independent screen inspections in parallel while keeping serial tasks isolated and output ordered.
import { mkdirSync, rmSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { resolve } from 'node:path';

// An invalid runner option (--concurrency, --captures, --no-captures): stops the check before anything is started.
export class RunnerOptionError extends Error {}

const invalidConcurrency = (value) => new RunnerOptionError(`concurrence « ${value} » : attendu un entier positif (au moins 1).`);

// Default bounded worker count for concurrent screen inspection.
export function defaultConcurrency() {
  return Math.min(4, Math.max(1, availableParallelism()));
}

// Parses and validates `--concurrency`, returning a positive integer >= 1.
export function concurrencyOf(value) {
  if (value === undefined) return defaultConcurrency();
  if (typeof value !== 'string' || !/^\d+$/.test(value) || Number(value) < 1) {
    throw invalidConcurrency(value);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw invalidConcurrency(value);
  }
  return parsed;
}

// Resolves and validates screenshot capture options (`--captures=<dossier>` and `--no-captures`),
// rejecting empty `--captures=` and contradictory combinations.
export function capturesConfig({ captures, noCaptures = false, defaultDir }) {
  if (noCaptures && captures !== undefined) {
    throw new RunnerOptionError('--no-captures ne peut pas être combiné avec --captures.');
  }
  if (noCaptures) {
    return { enabled: false, dir: null };
  }
  if (captures !== undefined) {
    if (typeof captures !== 'string' || !captures.trim()) {
      throw new RunnerOptionError('--captures sans dossier.');
    }
    return { enabled: true, dir: resolve(captures) };
  }
  return { enabled: true, dir: resolve(defaultDir) };
}

// Prepares the captures directory by removing previous screenshots and recreating it.
// Does nothing when captures are disabled (`--no-captures`), preserving any existing directory.
export function prepareCapturesDir(config) {
  if (!config.enabled) return;
  // Screenshots of an earlier run would pass for this one's.
  rmSync(config.dir, { recursive: true, force: true });
  mkdirSync(config.dir, { recursive: true });
}

function failureError({ task, error }) {
  const underlying = error instanceof Error ? error : new Error(String(error));
  if (!task?.label) return underlying;
  return new Error(`${task.label} : ${underlying.message}`, { cause: underlying });
}

// Runs `tasks` through `execute(task, signal)` while preserving exact input order (`results.flat()`).
// Independent tasks (`!task.serial`) run first in a bounded pool of `concurrency` workers; once all
// settle, serial tasks (`task.serial`) run strictly one at a time. On the first fatal task error,
// remaining tasks are aborted via an internal `AbortController`, in-flight workers settle, and an
// Error naming `task.label` and the underlying error message is thrown.
export async function runTasks(tasks, execute, { concurrency = defaultConcurrency(), signal } = {}) {
  if (!Number.isSafeInteger(concurrency) || concurrency < 1) {
    throw invalidConcurrency(concurrency);
  }
  signal?.throwIfAborted();
  if (tasks.length === 0) return [];

  const results = new Array(tasks.length);
  const indexed = tasks.map((task, index) => ({ task, index }));
  const independent = indexed.filter(({ task }) => !task.serial);
  const serial = indexed.filter(({ task }) => Boolean(task.serial));

  const batch = new AbortController();
  const combinedSignal = signal ? AbortSignal.any([signal, batch.signal]) : batch.signal;

  let firstFailure;
  if (independent.length > 0) {
    let next = 0;
    const workerCount = Math.min(concurrency, independent.length);
    const worker = async () => {
      while (!combinedSignal.aborted && next < independent.length) {
        const { task, index } = independent[next++];
        try {
          results[index] = await execute(task, combinedSignal);
        } catch (error) {
          if (!firstFailure && !signal?.aborted) {
            firstFailure = { task, error };
            batch.abort(error);
          }
          break;
        }
      }
    };
    await Promise.allSettled(Array.from({ length: workerCount }, worker));
    if (firstFailure) throw failureError(firstFailure);
    signal?.throwIfAborted();
  }

  for (const { task, index } of serial) {
    signal?.throwIfAborted();
    try {
      results[index] = await execute(task, combinedSignal);
    } catch (error) {
      if (signal?.aborted) signal.throwIfAborted();
      batch.abort(error);
      throw failureError({ task, error });
    }
  }

  return results.flat();
}
