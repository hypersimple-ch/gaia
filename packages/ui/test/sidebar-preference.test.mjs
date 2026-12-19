import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSidebarPreference } from '../src/sidebar-preference.ts';

// The cookies of a browser, as `document.cookie` gives them: writing one keeps it, with what it was written
// with; reading gives them all, « name=value » separated by « ; ».
function browser() {
  const kept = new Map();
  const written = [];
  return {
    written,
    get cookie() { return [...kept].map(([name, value]) => `${name}=${value}`).join('; '); },
    set cookie(text) {
      written.push(text);
      const [name, value] = text.split(';')[0].split('=');
      kept.set(name, value);
    },
  };
}

test('the server reads in the Cookie header whether the bar arrives folded: only its own cookie says so', () => {
  const { collapsedIn } = createSidebarPreference('gaia_essai_sidebar');
  assert.equal(collapsedIn('gaia_essai_sidebar=collapsed'), true);
  assert.equal(collapsedIn('session=abc; gaia_essai_sidebar=collapsed; autre=1'), true);
  assert.equal(collapsedIn('gaia_essai_sidebar=open'), false);
  assert.equal(collapsedIn('gaia_autre_sidebar=collapsed'), false);
  assert.equal(collapsedIn('xgaia_essai_sidebar=collapsed'), false);
  assert.equal(collapsedIn(''), false);
  assert.equal(collapsedIn(null), false);
});

test('the browser keeps the state of the bar for a year, for the whole site, and reads it again', () => {
  const page = browser();
  const preference = createSidebarPreference('gaia_essai_sidebar', () => page);
  assert.equal(preference.collapsed(), false);
  preference.remember(true);
  assert.deepEqual(page.written, ['gaia_essai_sidebar=collapsed; Path=/; Max-Age=31536000; SameSite=Lax']);
  assert.equal(preference.collapsed(), true);
  assert.equal(preference.collapsedIn(page.cookie), true);
  preference.remember(false);
  assert.equal(preference.collapsed(), false);
  assert.equal(preference.collapsedIn(page.cookie), false);
});

test('the application and the console keep each their own: folding one bar never folds the other', () => {
  const page = browser();
  const application = createSidebarPreference('gaia_app_sidebar', () => page);
  const console_ = createSidebarPreference('gaia_provider_sidebar', () => page);
  application.remember(true);
  assert.equal(console_.collapsed(), false);
  console_.remember(true);
  application.remember(false);
  assert.equal(console_.collapsed(), true);
  assert.equal(application.collapsed(), false);
});
