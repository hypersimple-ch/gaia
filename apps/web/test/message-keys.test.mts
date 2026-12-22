import assert from 'node:assert/strict';
import test from 'node:test';
import { keepKeys, keyOf } from '../lib/message-keys.ts';

const conversation = (messages: { id: string; key?: string; role: string }[], variantId = 'variant-1', id = 'conversation-1') => ({ id, variantId, messages });
const keys = (shown: { messages: { id: string; key?: string }[] }) => shown.messages.map(keyOf);
const ids = (shown: { messages: { id: string }[] }) => shown.messages.map(message => message.id);

test('a message is drawn under its identifier until the page gives it another key', () => {
  assert.equal(keyOf({ id: 'stored', role: 'assistant' }), 'stored');
  assert.equal(keyOf({ id: 'stored', key: 'shown-first', role: 'assistant' }), 'shown-first');
});

test('a stopped answer stored under another identifier keeps the key it was shown under, and is known by what was stored', () => {
  const shown = conversation([{ id: 'question', role: 'user' }, { id: 'while-written', role: 'assistant' }]);
  const stored = keepKeys(shown, conversation([{ id: 'question-stored', role: 'user' }, { id: 'answer-stored', role: 'assistant' }]));
  assert.deepEqual(keys(stored), ['question', 'while-written']);
  assert.deepEqual(ids(stored), ['question-stored', 'answer-stored']);
});

test('the key lasts as long as the variant is shown, and what comes after has its own', () => {
  const stored = keepKeys(
    conversation([{ id: 'question', role: 'user' }, { id: 'while-written', role: 'assistant' }]),
    conversation([{ id: 'question', role: 'user' }, { id: 'answer-stored', role: 'assistant' }]),
  );
  const next = keepKeys(stored, conversation([
    { id: 'question', role: 'user' }, { id: 'answer-stored', role: 'assistant' }, { id: 'second-question', role: 'user' },
  ]));
  assert.deepEqual(keys(next), ['question', 'while-written', 'second-question']);
});

test('another variant, another conversation or nothing shown before: each message is drawn under its identifier', () => {
  const next = [{ id: 'question-stored', role: 'user' }, { id: 'answer-stored', role: 'assistant' }];
  const shown = conversation([{ id: 'question', role: 'user' }, { id: 'while-written', role: 'assistant' }]);
  assert.deepEqual(keys(keepKeys(shown, conversation(next, 'variant-2'))), ['question-stored', 'answer-stored']);
  assert.deepEqual(keys(keepKeys(shown, conversation(next, 'variant-1', 'conversation-2'))), ['question-stored', 'answer-stored']);
  assert.deepEqual(keys(keepKeys(undefined, conversation(next))), ['question-stored', 'answer-stored']);
});

test('no key is given twice: a message the page still has keeps its own, wherever it now is', () => {
  const shown = conversation([{ id: 'question', role: 'user' }, { id: 'answer', role: 'assistant' }]);
  const next = keepKeys(shown, conversation([
    { id: 'question', role: 'user' }, { id: 'inserted', role: 'assistant' }, { id: 'answer', role: 'assistant' },
  ]));
  assert.deepEqual(keys(next), ['question', 'inserted', 'answer']);
});

test('a key passes only to a message of the same role, among the messages shown', () => {
  const shown = conversation([{ id: 'question', role: 'user' }, { id: 'while-written', role: 'assistant' }]);
  // What is not shown (the summary of a long conversation) takes no place among the messages shown.
  const withHidden = keepKeys(shown, conversation([
    { id: 'summary', role: 'system' }, { id: 'question-stored', role: 'user' }, { id: 'answer-stored', role: 'assistant' },
  ]));
  assert.deepEqual(keys(withHidden), ['summary', 'question', 'while-written']);
  const otherRole = keepKeys(shown, conversation([{ id: 'question', role: 'user' }, { id: 'second-question', role: 'user' }]));
  assert.deepEqual(keys(otherRole), ['question', 'second-question']);
});
