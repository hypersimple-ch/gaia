import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handleSwitchEnterKey } from '../src/switch-keyboard.ts';

function keyEvent(overrides = {}) {
  let prevented = false;
  let clicks = 0;
  const target = {
    tagName: 'INPUT',
    type: 'checkbox',
    click() { clicks += 1; },
  };
  return {
    event: {
      key: 'Enter',
      repeat: false,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      target,
      preventDefault() { prevented = true; },
      ...overrides,
    },
    wasPrevented: () => prevented,
    clicks: () => clicks,
  };
}

test('handleSwitchEnterKey toggles unlocked checkbox input on Enter', () => {
  const { event, wasPrevented, clicks } = keyEvent();
  assert.equal(handleSwitchEnterKey(event, false), true);
  assert.equal(wasPrevented(), true);
  assert.equal(clicks(), 1);
});

test('handleSwitchEnterKey prevents default without clicking when locked (isPending, isReadOnly, or isDisabled)', () => {
  const { event, wasPrevented, clicks } = keyEvent();
  assert.equal(handleSwitchEnterKey(event, true), false);
  assert.equal(wasPrevented(), true);
  assert.equal(clicks(), 0);
});

test('handleSwitchEnterKey ignores other keys, repeats, modifier keys, and non-checkbox targets', () => {
  for (const overrides of [
    { key: ' ' },
    { key: 'Tab' },
    { repeat: true },
    { altKey: true },
    { ctrlKey: true },
    { metaKey: true },
    { target: null },
    { target: { tagName: 'DIV', click() {} } },
    { target: { tagName: 'INPUT', type: 'text', click() {} } },
  ]) {
    const { event, wasPrevented, clicks } = keyEvent(overrides);
    assert.equal(handleSwitchEnterKey(event, false), false);
    assert.equal(wasPrevented(), false);
    assert.equal(clicks(), 0);
  }
});
