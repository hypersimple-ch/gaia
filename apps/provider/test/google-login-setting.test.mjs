import assert from 'node:assert/strict';
import test from 'node:test';
import { settingAfterRead } from '../src/google-login-setting.ts';

// The tab Accès reads its page again while its Google login may have been changed meanwhile (#354).
test('the tab Accès shows what its page read again, unless the espace confirmed a later change meanwhile', () => {
  const disabled = { google: false, revision: 3 };
  const enabled = { google: true, revision: 4 };
  // A read as recent as the state shown, or more recent, is shown.
  assert.deepEqual(settingAfterRead(disabled, { ...disabled }), disabled);
  assert.deepEqual(settingAfterRead(disabled, enabled), enabled);
  // A read older than a change the espace confirmed came late: the old state is not put back.
  assert.deepEqual(settingAfterRead(enabled, disabled), enabled);
  // Nothing shown (a read that failed, a change that was not confirmed): whatever is read is shown.
  assert.deepEqual(settingAfterRead(undefined, disabled), disabled);
  // A read that fails leaves nothing to show: the state of the espace is no longer known.
  assert.equal(settingAfterRead(enabled, undefined), undefined);
});
