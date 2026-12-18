import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createReturnTrail } from '../src/return-trail.ts';

// What a tab of the browser keeps: the trail reads and writes it at each call, as after a new page.
function tab() {
  const kept = new Map();
  return { getItem: key => kept.get(key) ?? null, setItem: (key, value) => { kept.set(key, value); }, kept };
}
const trailOf = (storage, key = 'essai') => createReturnTrail(key, () => storage);

test('a second press on the command of a page leads where one was before entering it', () => {
  const storage = tab();
  trailOf(storage).enter('reglages', '/?thread=a');
  // A new page: only what the tab kept is left.
  const trail = trailOf(storage);
  trail.arrive('reglages');
  assert.equal(trail.back('reglages'), '/?thread=a');
});

test('pages entered one from the other are left one by one, each to where one was', () => {
  const trail = trailOf(tab());
  trail.enter('search', '/?thread=a');
  trail.enter('new', '/?search=1&thread=a');
  assert.equal(trail.back('new'), '/?search=1&thread=a');
  trail.leave('new');
  assert.equal(trail.back('search'), '/?thread=a');
  trail.leave('search');
  assert.equal(trail.back('search'), undefined);
});

test('entered again from another page, a page leads back to that one, then to the first', () => {
  const trail = trailOf(tab());
  trail.enter('reglages', '/?thread=a');
  trail.enter('administration', '/reglages');
  trail.enter('reglages', '/administration?onglet=credits');
  assert.equal(trail.back('reglages'), '/administration?onglet=credits');
  trail.leave('reglages');
  assert.equal(trail.back('administration'), '/reglages');
  trail.leave('administration');
  assert.equal(trail.back('reglages'), '/?thread=a');
});

test('a page reached directly (a link, a bookmark) has nowhere to lead back to', () => {
  const trail = trailOf(tab());
  trail.arrive('reglages');
  assert.equal(trail.back('reglages'), undefined);
});

test('a page only leads back from itself: the command of another page finds nothing', () => {
  const trail = trailOf(tab());
  trail.enter('reglages', '/?thread=a');
  assert.equal(trail.back('administration'), undefined);
  trail.leave('administration');
  assert.equal(trail.back('reglages'), '/?thread=a');
});

test('reached again by the Back button of the browser, a page leads where one was before entering it', () => {
  const trail = trailOf(tab());
  trail.enter('reglages', '/?thread=a');
  trail.enter('administration', '/reglages');
  // Back from the Administration to the Réglages: no command was pressed.
  trail.arrive('reglages');
  assert.equal(trail.back('reglages'), '/?thread=a');
});

test('a page that is never left by a second press (a conversation, a fiche) forgets where one was', () => {
  const trail = trailOf(tab());
  trail.enter('search', '/?thread=a');
  trail.arrive(undefined);
  trail.arrive('search');
  assert.equal(trail.back('search'), undefined);
});

test('only the arrival that follows a return is a return, once', () => {
  const storage = tab();
  const trail = trailOf(storage);
  trail.enter('reglages', '/?thread=a');
  assert.equal(trail.arrive('reglages'), false);
  trail.leave('reglages');
  // The page one comes back to is a new page.
  assert.equal(trailOf(storage).arrive(undefined), true);
  assert.equal(trailOf(storage).arrive(undefined), false);
});

test('a return from a page reached directly is a return too', () => {
  const trail = trailOf(tab());
  trail.arrive('avis');
  trail.leave('avis');
  assert.equal(trail.arrive('espaces'), true);
});

test('the application and the console keep each their own trail', () => {
  const storage = tab();
  trailOf(storage, 'application').enter('reglages', '/?thread=a');
  assert.equal(trailOf(storage, 'console').back('reglages'), undefined);
  assert.equal(trailOf(storage, 'application').back('reglages'), '/?thread=a');
});

test('a browser that keeps nothing, or something else under the same name, leads back nowhere and never fails', () => {
  const refusing = trailOf({ getItem() { throw new Error('refusé'); }, setItem() { throw new Error('refusé'); } });
  refusing.enter('reglages', '/?thread=a');
  assert.equal(refusing.back('reglages'), undefined);
  assert.equal(refusing.arrive('reglages'), false);
  refusing.leave('reglages');
  for (const kept of ['{', '[]', '{"trail":[{"page":1}]}', '{"trail":"non"}']) {
    const storage = tab();
    storage.setItem('essai', kept);
    const trail = trailOf(storage);
    assert.equal(trail.back('reglages'), undefined, kept);
    trail.enter('reglages', '/?thread=a');
    assert.equal(trail.back('reglages'), '/?thread=a', kept);
  }
});

test('the trail keeps the last pages only: an old one leads back nowhere', () => {
  const trail = trailOf(tab());
  for (let i = 0; i < 40; i++) trail.enter(i % 2 ? 'reglages' : 'administration', `/page-${i}`);
  let steps = 0;
  for (let i = 39; trail.back(i % 2 ? 'reglages' : 'administration'); i--) { trail.leave(i % 2 ? 'reglages' : 'administration'); steps++; }
  assert.equal(steps, 20);
});

test('from a second press followed until the page it leads to shows, the trail is leaving: a press in between must do nothing', () => {
  const trail = trailOf(tab());
  trail.enter('reglages', '/?thread=a');
  assert.equal(trail.leaving, false);
  trail.leave('reglages');
  assert.equal(trail.leaving, true);
  trail.arrive(undefined);
  assert.equal(trail.leaving, false);
});

// What the tab kept is not trusted: anyone who writes in it would choose where a second press leads.
test('an address kept that is not a path of the site leads back nowhere: the page is as reached directly', () => {
  for (const from of ['https://ailleurs.example/', 'javascript:alert(1)', '//ailleurs.example/', '/\\ailleurs.example/', '/\t/ailleurs.example/', 'reglages', '']) {
    const storage = tab();
    storage.setItem('essai', JSON.stringify({ trail: [{ page: 'reglages', from }] }));
    const trail = trailOf(storage);
    assert.equal(trail.back('reglages'), undefined, JSON.stringify(from));
    trail.enter('reglages', '/?thread=a');
    assert.equal(trail.back('reglages'), '/?thread=a', JSON.stringify(from));
  }
  // A path of the site is kept, whatever follows « ? ».
  const storage = tab();
  storage.setItem('essai', JSON.stringify({ trail: [{ page: 'reglages', from: '/administration?onglet=credits&suite=//ailleurs' }] }));
  assert.equal(trailOf(storage).back('reglages'), '/administration?onglet=credits&suite=//ailleurs');
});

test('a return that fails does not leave the second press dead: the page is as reached directly, and the next arrival is no return', () => {
  const trail = trailOf(tab());
  trail.enter('reglages', '/?thread=a');
  assert.throws(() => trail.leave('reglages', () => { throw new Error('refusé'); }), /refusé/);
  assert.equal(trail.leaving, false);
  assert.equal(trail.back('reglages'), undefined);
  assert.equal(trail.arrive('reglages'), false);
});

test('a return goes while the trail is leaving, once where one was is no longer kept', () => {
  const trail = trailOf(tab());
  trail.enter('reglages', '/?thread=a');
  const seen = [];
  trail.leave('reglages', () => seen.push([trail.leaving, trail.back('reglages')]));
  assert.deepEqual(seen, [[true, undefined]]);
});

test('a second press goes where the application says, given where one was; nowhere when it says so, and nothing more while a return is on its way', () => {
  const trail = trailOf(tab());
  trail.enter('reglages', '/?thread=a');
  const went = [];
  const go = to => went.push(to);
  // Nothing must happen (a typed text would be lost): where one was is kept.
  assert.equal(trail.goBack('reglages', () => undefined, go), false);
  assert.equal(trail.leaving, false);
  assert.equal(trail.goBack('reglages', cameFrom => cameFrom, go), true);
  assert.deepEqual(went, ['/?thread=a']);
  // The page before is on its way: a press again does nothing more.
  assert.equal(trail.goBack('reglages', () => '/ailleurs', go), false);
  assert.deepEqual(went, ['/?thread=a']);
  // The page shows again, as reached directly: the application says where that leads.
  assert.equal(trail.arrive('reglages'), true);
  assert.equal(trail.goBack('reglages', cameFrom => cameFrom ?? '/', go), true);
  assert.deepEqual(went, ['/?thread=a', '/']);
});
