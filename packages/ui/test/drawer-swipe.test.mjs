import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startDrawerSwipe } from '../src/drawer-swipe.ts';

// A drawer of 326 px (a phone of 390 px), a finger put down at 200, 400. `moves` are its positions after that,
// as [x, y, time in ms]; the answer of each one is how far the drawer follows.
const width = 326;
function swipe(moves) {
  const gesture = startDrawerSwipe({ x: 200, y: 400, time: 0 }, width);
  return { gesture, followed: moves.map(([x, y, time]) => gesture.move({ x, y, time })) };
}

test('the drawer follows a finger that slides to the left, pixel for pixel, once it has moved 8 px', () => {
  const { followed } = swipe([[196, 400, 16], [192, 401, 32], [150, 404, 48], [100, 410, 64]]);
  assert.deepEqual(followed, [null, -8, -50, -100]);
});

test('a gesture that starts down or up is a scroll of what the drawer holds: the drawer never follows it, even if the finger then goes left', () => {
  const { gesture, followed } = swipe([[199, 392, 16], [150, 380, 32], [60, 380, 48]]);
  assert.deepEqual(followed, [null, null, null]);
  assert.equal(gesture.release(64), false);
});

test('a gesture that starts to the right moves nothing: the drawer is already open', () => {
  const { gesture, followed } = swipe([[209, 400, 16], [150, 400, 32]]);
  assert.deepEqual(followed, [null, null]);
  assert.equal(gesture.release(48), false);
});

test('as far to the left as up or down, a gesture is still a swipe; further down than left, it is a scroll', () => {
  assert.deepEqual(swipe([[190, 390, 16]]).followed, [-10]);
  assert.deepEqual(swipe([[190, 389, 16]]).followed, [null]);
});

test('the drawer follows the finger back to the right, and no further than open; to the left, no further than its width', () => {
  const { followed } = swipe([[150, 400, 16], [180, 400, 32], [230, 400, 48], [-200, 400, 64]]);
  assert.deepEqual(followed, [-50, -20, 0, -326]);
});

test('released past a third of its width, the drawer closes, however slowly it was slid', () => {
  // 326 / 3 = 108,67: at 109 px it closes, at 108 px it comes back.
  const slow = (x) => {
    const { gesture } = swipe([[190, 400, 100], [x, 400, 2000]]);
    return gesture.release(2500);
  };
  assert.equal(slow(200 - 109), true);
  assert.equal(slow(200 - 108), false);
});

test('released on a quick gesture to the left, faster than 0,4 px per ms, the drawer closes before a third of its width', () => {
  // 50 px in 80 ms: 0,625 px per ms.
  const quick = swipe([[190, 400, 16], [180, 400, 32], [170, 400, 48], [160, 400, 64], [150, 400, 80]]);
  assert.equal(quick.gesture.release(84), true);
  // 30 px in 80 ms: 0,375 px per ms.
  const slower = swipe([[192, 400, 16], [185, 400, 32], [178, 400, 48], [171, 400, 64], [170, 400, 80]]);
  assert.equal(slower.gesture.release(84), false);
});

test('a finger that stops before it lifts makes no quick gesture: only where it stopped counts', () => {
  const { gesture } = swipe([[190, 400, 16], [170, 400, 32], [150, 400, 48], [130, 400, 64]]);
  assert.equal(gesture.release(400), false);
});

test('slid to the left then thrown back to the right, the drawer comes back unless it is past a third of its width', () => {
  const back = swipe([[150, 400, 16], [120, 400, 32], [140, 400, 48], [170, 400, 64]]);
  assert.equal(back.gesture.release(70), false);
});

test('a press that hardly moves is no swipe: released, it closes nothing and says it never slid', () => {
  const { gesture, followed } = swipe([[197, 403, 16]]);
  assert.deepEqual(followed, [null]);
  assert.equal(gesture.sliding, false);
  assert.equal(gesture.release(32), false);
  const slid = swipe([[150, 400, 16]]);
  assert.equal(slid.gesture.sliding, true);
});
