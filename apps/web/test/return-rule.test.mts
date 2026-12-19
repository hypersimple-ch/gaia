import assert from 'node:assert/strict';
import test from 'node:test';
import { conversationAddress, leftByEscape, searchAddress, whereBack, workspacePageOf } from '../lib/return-rule.ts';

test('the pages a second press on their command leaves: the search, a new conversation, the Réglages and the Administration', () => {
  assert.equal(workspacePageOf('/?search=1&thread=a'), 'search');
  assert.equal(workspacePageOf('/?search=1&new=1'), 'search');
  assert.equal(workspacePageOf('/?search=1'), 'search');
  assert.equal(workspacePageOf('/?new=1'), 'new');
  assert.equal(workspacePageOf('/reglages'), 'reglages');
  assert.equal(workspacePageOf('/administration'), 'administration');
});

test('the search opens over the conversation shown, or over a new one: its address keeps which, and closing it leads back there', () => {
  assert.equal(conversationAddress('a b'), '/?thread=a%20b');
  assert.equal(conversationAddress(), '/?new=1');
  assert.equal(searchAddress('a b'), '/?search=1&thread=a%20b');
  assert.equal(searchAddress(), '/?search=1&new=1');
  for (const shown of ['a b', undefined]) {
    assert.equal(workspacePageOf(searchAddress(shown)), 'search');
    assert.equal(whereBack({ page: 'search', shown }), conversationAddress(shown));
  }
});

test('the Administration is one page, whatever its tab', () => {
  assert.equal(workspacePageOf('/administration?onglet=credits'), 'administration');
  assert.equal(workspacePageOf('/administration?onglet=journal'), 'administration');
});

test('a conversation is left by no second press, nor is an address the sidebar does not lead to', () => {
  for (const address of ['/', '/?thread=a', '/connexion', '/invitation', '/reglages/autre']) assert.equal(workspacePageOf(address), undefined, address);
});

test('Escape leaves only what opens for a moment: the search and a new conversation, never a whole page', () => {
  assert.equal(leftByEscape('search'), true);
  assert.equal(leftByEscape('new'), true);
  assert.equal(leftByEscape('reglages'), false);
  assert.equal(leftByEscape('administration'), false);
  assert.equal(leftByEscape(undefined), false);
});

test('a second press leads where one was before entering the page', () => {
  assert.equal(whereBack({ page: 'search', cameFrom: '/?thread=a', shown: 'a', conversations: ['b', 'a'] }), '/?thread=a');
  assert.equal(whereBack({ page: 'new', cameFrom: '/?search=1&thread=a', conversations: ['a'] }), '/?search=1&thread=a');
  assert.equal(whereBack({ page: 'reglages', cameFrom: '/?thread=a' }), '/?thread=a');
  assert.equal(whereBack({ page: 'administration', cameFrom: '/reglages' }), '/reglages');
  assert.equal(whereBack({ page: 'new', cameFrom: '/administration?onglet=journal', conversations: ['a'] }), '/administration?onglet=journal');
});

test('nothing leads back while a text not saved would be lost: a message typed, a credit limit or an invitation in progress', () => {
  assert.equal(whereBack({ page: 'new', cameFrom: '/?thread=a', conversations: ['a'], unsaved: { message: true } }), undefined);
  assert.equal(whereBack({ page: 'administration', cameFrom: '/?thread=a', unsaved: { creditLimit: true } }), undefined);
  assert.equal(whereBack({ page: 'administration', cameFrom: '/?thread=a', unsaved: { invitation: true } }), undefined);
  // Reached directly as well.
  assert.equal(whereBack({ page: 'new', conversations: ['a'], unsaved: { message: true } }), undefined);
  assert.equal(whereBack({ page: 'administration', unsaved: { creditLimit: true } }), undefined);
});

test('closing the search loses nothing: the message typed stays under it, and the text of a search does not count', () => {
  assert.equal(whereBack({ page: 'search', cameFrom: '/?thread=a', shown: 'a', conversations: ['a'], unsaved: { message: true } }), '/?thread=a');
  assert.equal(whereBack({ page: 'search', cameFrom: '/?new=1', conversations: [], unsaved: { message: true } }), '/?new=1');
});

test('reached directly (a link, a bookmark), a page leads back to the last conversation', () => {
  assert.equal(whereBack({ page: 'reglages' }), '/');
  assert.equal(whereBack({ page: 'administration' }), '/');
  // The search opened over a conversation, or over a new one: closing it shows it.
  assert.equal(whereBack({ page: 'search', shown: 'a', conversations: ['b', 'a'] }), '/?thread=a');
  assert.equal(whereBack({ page: 'search', conversations: ['b', 'a'] }), '/?new=1');
  // A new conversation: the conversation that changed last; with none, nothing happens.
  assert.equal(whereBack({ page: 'new', conversations: ['b', 'a'] }), '/?thread=b');
  assert.equal(whereBack({ page: 'new', conversations: [] }), undefined);
});

test('a conversation deleted since leads back nowhere: the page does as if reached directly', () => {
  assert.equal(whereBack({ page: 'new', cameFrom: '/?thread=a', conversations: ['b'] }), '/?thread=b');
  assert.equal(whereBack({ page: 'new', cameFrom: '/?thread=a', conversations: [] }), undefined);
  assert.equal(whereBack({ page: 'search', cameFrom: '/?thread=a', conversations: [] }), '/?new=1');
  // Outside the chat the history is not known: the chat itself shows a new conversation in its place.
  assert.equal(whereBack({ page: 'reglages', cameFrom: '/?thread=a' }), '/?thread=a');
});

test('an address with signs of its own is kept as it was', () => {
  assert.equal(whereBack({ page: 'new', cameFrom: '/?thread=a%20b', conversations: ['a b'] }), '/?thread=a%20b');
  assert.equal(whereBack({ page: 'search', shown: 'a b', conversations: ['a b'] }), '/?thread=a%20b');
});

test('Escape leads back from the search and from a new conversation, as a second press does', () => {
  assert.equal(whereBack({ page: 'search', by: 'escape', cameFrom: '/?thread=a', shown: 'a', conversations: ['a'] }), '/?thread=a');
  assert.equal(whereBack({ page: 'new', by: 'escape', cameFrom: '/?thread=a', conversations: ['a'] }), '/?thread=a');
  // The search always opened over something: Escape closes it, even reached directly.
  assert.equal(whereBack({ page: 'search', by: 'escape', shown: 'a', conversations: ['a'] }), '/?thread=a');
});

test('Escape never leaves a whole page, and leads nowhere from a new conversation one did not come to from elsewhere', () => {
  assert.equal(whereBack({ page: 'reglages', by: 'escape', cameFrom: '/?thread=a' }), undefined);
  assert.equal(whereBack({ page: 'administration', by: 'escape', cameFrom: '/?thread=a' }), undefined);
  assert.equal(whereBack({ page: 'new', by: 'escape', conversations: ['b', 'a'] }), undefined);
  assert.equal(whereBack({ page: 'new', by: 'escape', cameFrom: '/?thread=a', conversations: ['b'] }), undefined);
  // Nor while a message typed would be lost.
  assert.equal(whereBack({ page: 'new', by: 'escape', cameFrom: '/?thread=a', conversations: ['a'], unsaved: { message: true } }), undefined);
});
