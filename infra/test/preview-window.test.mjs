import assert from 'node:assert/strict';
import { test } from 'node:test';
import { opensPreviewWindow } from '../../scripts/preview-browser.mjs';

const opens = (platform, terminal, env = {}) => opensPreviewWindow({ terminal, platform, env });

test('macOS opens the preview window from any terminal', () => {
  assert.equal(opens('darwin', true), true);
});

test('macOS opens no window when the output is redirected', () => {
  assert.equal(opens('darwin', false), false);
});

test('Linux opens no window from a terminal without a display', () => {
  assert.equal(opens('linux', true), false);
});

test('Linux opens the preview window from a terminal with an X11 or Wayland display', () => {
  assert.equal(opens('linux', true, { DISPLAY: ':0' }), true);
  assert.equal(opens('linux', true, { WAYLAND_DISPLAY: 'wayland-0' }), true);
});

test('Linux opens no window when the output is redirected, even with a display', () => {
  assert.equal(opens('linux', false, { DISPLAY: ':0' }), false);
});
