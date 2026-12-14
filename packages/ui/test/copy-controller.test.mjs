import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCopyController } from '../src/copy-controller.ts';

function fakeClock() {
  let now = 0;
  let nextId = 1;
  const tasks = new Map();

  return {
    schedule(callback, ms) {
      const id = nextId++;
      tasks.set(id, { at: now + ms, callback });
      return id;
    },
    cancel(id) {
      tasks.delete(id);
    },
    advance(ms) {
      now += ms;
      while (true) {
        const due = [...tasks.entries()]
          .filter(([, task]) => task.at <= now)
          .sort((a, b) => a[1].at - b[1].at);
        if (due.length === 0) break;
        const [id, task] = due[0];
        tasks.delete(id);
        task.callback();
      }
    },
    pendingCount() {
      return tasks.size;
    },
  };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test('initial state starts uncopied without fallback or selection request', () => {
  const clock = fakeClock();
  const controller = createCopyController({
    writeClipboard: async () => {},
    onChange: () => {},
    schedule: clock.schedule,
    cancel: clock.cancel,
  });

  assert.deepEqual(controller.getState(), { copied: false, fallback: '', selectRequest: 0 });
});

test('successful copy writes the value, flips copied for 2000 ms, then resets', async () => {
  const clock = fakeClock();
  const written = [];
  const states = [];
  const controller = createCopyController({
    writeClipboard: async value => { written.push(value); },
    onChange: state => states.push(state),
    schedule: clock.schedule,
    cancel: clock.cancel,
  });

  await controller.copy('https://example.test/invite#1', { fallbackMessage: 'repli' });

  assert.deepEqual(written, ['https://example.test/invite#1']);
  assert.deepEqual(controller.getState(), { copied: true, fallback: '', selectRequest: 0 });
  assert.equal(clock.pendingCount(), 1);

  clock.advance(1999);
  assert.equal(controller.getState().copied, true);

  clock.advance(1);
  assert.deepEqual(controller.getState(), { copied: false, fallback: '', selectRequest: 0 });
  assert.equal(clock.pendingCount(), 0);
  assert.equal(states.length, 2);
});

test('second click during the 2 s window recopies the real value and restarts the 2 s timer', async () => {
  const clock = fakeClock();
  const written = [];
  const controller = createCopyController({
    writeClipboard: async value => { written.push(value); },
    onChange: () => {},
    schedule: clock.schedule,
    cancel: clock.cancel,
  });

  await controller.copy('https://example.test/invite#1', { fallbackMessage: 'repli' });
  clock.advance(1500);
  assert.equal(controller.getState().copied, true);

  await controller.copy('https://example.test/invite#1', { fallbackMessage: 'repli' });
  assert.deepEqual(written, ['https://example.test/invite#1', 'https://example.test/invite#1']);
  assert.equal(clock.pendingCount(), 1);

  clock.advance(1500);
  assert.equal(controller.getState().copied, true);

  clock.advance(500);
  assert.equal(controller.getState().copied, false);
});

test('clearCopied cancels the timer and immediately exits the copied state', async () => {
  const clock = fakeClock();
  const controller = createCopyController({
    writeClipboard: async () => {},
    onChange: () => {},
    schedule: clock.schedule,
    cancel: clock.cancel,
  });

  await controller.copy('https://example.test/invite#1', { fallbackMessage: 'repli' });
  assert.equal(controller.getState().copied, true);
  assert.equal(clock.pendingCount(), 1);

  controller.clearCopied();
  assert.equal(controller.getState().copied, false);
  assert.equal(clock.pendingCount(), 0);
});

test('clipboard failure at rest sets fallback and increments selectRequest', async () => {
  const clock = fakeClock();
  const controller = createCopyController({
    writeClipboard: async () => { throw new Error('denied'); },
    onChange: () => {},
    schedule: clock.schedule,
    cancel: clock.cancel,
  });

  await controller.copy('https://example.test/invite#1', { fallbackMessage: 'Copiez manuellement.' });

  assert.deepEqual(controller.getState(), {
    copied: false,
    fallback: 'Copiez manuellement.',
    selectRequest: 1,
  });
  assert.equal(clock.pendingCount(), 0);
});

test('clipboard failure during the 2 s copied window cancels the timer, restores copied=false, sets fallback, and bumps selectRequest', async () => {
  const clock = fakeClock();
  let fail = false;
  const controller = createCopyController({
    writeClipboard: async () => {
      if (fail) throw new Error('denied');
    },
    onChange: () => {},
    schedule: clock.schedule,
    cancel: clock.cancel,
  });

  await controller.copy('https://example.test/invite#1', { fallbackMessage: 'Copiez manuellement.' });
  assert.equal(controller.getState().copied, true);
  assert.equal(clock.pendingCount(), 1);

  fail = true;
  await controller.copy('https://example.test/invite#1', { fallbackMessage: 'Copiez manuellement.' });

  assert.deepEqual(controller.getState(), {
    copied: false,
    fallback: 'Copiez manuellement.',
    selectRequest: 1,
  });
  assert.equal(clock.pendingCount(), 0);
});

test('resetForValueChange cancels timers, ignores stale in-flight writes, and clears copied and fallback', async () => {
  const clock = fakeClock();
  const pending = deferred();
  let failPending = false;
  const controller = createCopyController({
    writeClipboard: async () => {
      await pending.promise;
      if (failPending) throw new Error('stale failure');
    },
    onChange: () => {},
    schedule: clock.schedule,
    cancel: clock.cancel,
  });

  const inFlight = controller.copy('https://example.test/invite#old', { fallbackMessage: 'repli' });
  controller.resetForValueChange();
  failPending = true;
  pending.resolve();
  await inFlight;

  assert.deepEqual(controller.getState(), { copied: false, fallback: '', selectRequest: 0 });
  assert.equal(clock.pendingCount(), 0);

  failPending = false;
  await controller.copy('https://example.test/invite#new', { fallbackMessage: 'repli' });
  assert.equal(controller.getState().copied, true);
  controller.resetForValueChange();
  assert.deepEqual(controller.getState(), { copied: false, fallback: '', selectRequest: 0 });
  assert.equal(clock.pendingCount(), 0);
});

test('disabled and concurrent in-flight copy calls are ignored', async () => {
  const clock = fakeClock();
  const pending = deferred();
  let calls = 0;
  const controller = createCopyController({
    writeClipboard: async () => {
      calls++;
      await pending.promise;
    },
    onChange: () => {},
    schedule: clock.schedule,
    cancel: clock.cancel,
  });

  await controller.copy('https://example.test/invite#1', { isDisabled: true, fallbackMessage: 'repli' });
  assert.equal(calls, 0);

  const first = controller.copy('https://example.test/invite#1', { fallbackMessage: 'repli' });
  const second = controller.copy('https://example.test/invite#1', { fallbackMessage: 'repli' });
  assert.equal(calls, 1);

  pending.resolve();
  await Promise.all([first, second]);
  assert.equal(controller.getState().copied, true);
});

test('dispose cancels timers and ignores late settlements, and mount re-enables copying', async () => {
  const clock = fakeClock();
  const pending = deferred();
  let calls = 0;
  const controller = createCopyController({
    writeClipboard: async () => {
      calls++;
      if (calls === 1) await pending.promise;
    },
    onChange: () => {},
    schedule: clock.schedule,
    cancel: clock.cancel,
  });

  const stale = controller.copy('https://example.test/invite#1', { fallbackMessage: 'repli' });
  controller.dispose();
  pending.resolve();
  await stale;
  assert.equal(controller.getState().copied, false);
  assert.equal(clock.pendingCount(), 0);

  // Disabled while disposed.
  await controller.copy('https://example.test/invite#1', { fallbackMessage: 'repli' });
  assert.equal(calls, 1);

  // React Strict Mode remount restores active behavior.
  controller.mount();
  await controller.copy('https://example.test/invite#1', { fallbackMessage: 'repli' });
  assert.equal(calls, 2);
  assert.equal(controller.getState().copied, true);
  clock.advance(2000);
  assert.equal(controller.getState().copied, false);
});
