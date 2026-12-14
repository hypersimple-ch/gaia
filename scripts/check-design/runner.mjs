// Bounded parallel task runner for the rendered design check: validates --concurrency and runs
// independent screen inspections in parallel while keeping serial tasks isolated and output ordered.
import { mkdirSync, rmSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { resolve } from 'node:path';
import { ScreenListError } from './screens.mjs';

/**
 * Default bounded worker count for concurrent screen inspection.
 * @returns {number}
 */
export function defaultConcurrency() {
  return Math.min(4, Math.max(1, availableParallelism()));
}

/**
 * Parses and validates `--concurrency` option value, returning a positive integer >= 1.
 * Throws `ScreenListError` when empty, non-integer, or less than 1.
 * @param {string | undefined} value
 * @returns {number}
 */
export function concurrencyOf(value) {
  if (value === undefined) return defaultConcurrency();
  if (typeof value !== 'string' || !/^\d+$/.test(value) || Number(value) < 1) {
    throw new ScreenListError(`concurrence « ${value} » : attendu un entier positif (au moins 1).`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new ScreenListError(`concurrence « ${value} » : attendu un entier positif (au moins 1).`);
  }
  return parsed;
}

/**
 * Resolves and validates screenshot capture options (`--captures=<dossier>` and `--no-captures`).
 * Rejects empty `--captures=` and contradictory `--no-captures` + `--captures=<dossier>`.
 *
 * @param {{ captures?: string, noCaptures?: boolean, defaultDir: string }} options
 * @returns {{ enabled: boolean, dir: string | null }}
 */
export function capturesConfig({ captures, noCaptures = false, defaultDir }) {
  if (noCaptures && captures !== undefined) {
    throw new ScreenListError('--no-captures ne peut pas être combiné avec --captures.');
  }
  if (noCaptures) {
    return { enabled: false, dir: null };
  }
  if (captures !== undefined) {
    if (typeof captures !== 'string' || !captures.trim()) {
      throw new ScreenListError('--captures sans dossier.');
    }
    return { enabled: true, dir: resolve(captures) };
  }
  return { enabled: true, dir: resolve(defaultDir) };
}

/**
 * Prepares the configured captures directory by removing previous screenshots and recreating it.
 * Does nothing when captures are disabled (`--no-captures`), preserving any existing directory.
 *
 * @param {{ enabled: boolean, dir: string | null }} config
 */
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

/**
 * Runs `tasks` through `execute(task, signal)` while preserving exact input order (`results.flat()`).
 * Independent tasks (`!task.serial`) run first in a bounded pool of `concurrency` workers; once all
 * settle, serial tasks (`task.serial`) run strictly one at a time. On the first fatal task error,
 * remaining tasks are aborted via an internal `AbortController`, in-flight workers settle, and an
 * Error naming `task.label` and the underlying error message is thrown.
 *
 * @template T, R
 * @param {T[]} tasks
 * @param {(task: T, signal: AbortSignal) => Promise<R>} execute
 * @param {{ concurrency?: number, signal?: AbortSignal }} [options]
 * @returns {Promise<R extends Array<infer U> ? U[] : R[]>}
 */
export async function runTasks(tasks, execute, { concurrency = defaultConcurrency(), signal } = {}) {
  if (!Number.isSafeInteger(concurrency) || concurrency < 1) {
    throw new ScreenListError(`concurrence « ${concurrency} » : attendu un entier positif (au moins 1).`);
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
