import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_CONTEXT_WINDOW,
  DEFAULT_MAX_OUTPUT_TOKENS,
  finalizePromptWithSummary,
  inheritCondensationCheckpoint,
  planConversationContext,
  resolveContextBudget,
} from '../dist/conversation-context.js';

test('resolveContextBudget uses conservative defaults when omitted and honors pushed contextWindow and maxOutputTokens', () => {
  const defaulted = resolveContextBudget({});
  assert.equal(defaulted.contextWindow, DEFAULT_CONTEXT_WINDOW);
  assert.equal(defaulted.maxOutputTokens, DEFAULT_MAX_OUTPUT_TOKENS);
  assert.equal(defaulted.inputBudget, DEFAULT_CONTEXT_WINDOW - DEFAULT_MAX_OUTPUT_TOKENS);
  assert.ok(defaulted.maxOutputTokens > 512, 'lifts fixed 512 output token ceiling');

  const explicit = resolveContextBudget({ contextWindow: 200_000, maxOutputTokens: 16_384 });
  assert.equal(explicit.contextWindow, 200_000);
  assert.equal(explicit.maxOutputTokens, 16_384);
  assert.equal(explicit.inputBudget, 183_616);

  // Small explicit contextWindow with omitted maxOutputTokens scales output conservatively instead of starving input.
  const smallWindow = resolveContextBudget({ contextWindow: 4_096 });
  assert.equal(smallWindow.contextWindow, 4_096);
  assert.ok(smallWindow.maxOutputTokens > 0 && smallWindow.maxOutputTokens < 4_096);
  assert.equal(smallWindow.inputBudget, 4_096 - smallWindow.maxOutputTokens);

  // When explicit maxOutputTokens leaves no input budget, inputBudget <= 0.
  const impossible = resolveContextBudget({ contextWindow: 4_096, maxOutputTokens: 4_096 });
  assert.equal(impossible.inputBudget, 0);
});

test('planConversationContext exposes ordered #28 slots, enforces userMemory toggle and provenance, and assembles LanguageModelV2Prompt', () => {
  const baseInput = {
    systemInstructions: 'Tu es Gaia, assistant généraliste.',
    enterpriseMemory: {
      obligations: ['Toujours vouvoyer les clients suisses.', 'Ne jamais divulguer de secrets internes.'],
      preferences: ['Privilégier un ton concis.'],
    },
    currentRequest: 'Rédige une réponse au client à propos de la facture.',
    attachments: [
      { id: 'att-1', filename: 'facture-2026.pdf', mimeType: 'application/pdf', excerpt: 'Montant dû : 1200 CHF, échéance 30/06/2026.' },
    ],
    userMemory: {
      enabled: true,
      preferences: ['Format liste à puces pour les synthèses.'],
      entries: [
        { id: 'mem-1', text: 'Le client principal est Alpine SA.', provenance: 'Conversation du 10/06', recordedAt: '2026-06-10T09:00:00Z', pinned: true },
      ],
    },
    checkpoint: {
      summary: 'Le client a demandé un délai de paiement.',
      condensedThroughMessageId: 'm2',
    },
    history: [
      { id: 'm1', role: 'user', text: 'Premier message ancien' },
      { id: 'm2', role: 'assistant', text: 'Première réponse ancienne' },
      { id: 'm3', role: 'user', text: 'Message récent conservé' },
      { id: 'm4', role: 'assistant', text: 'Réponse récente conservée' },
    ],
    chatLimits: { contextWindow: 32_768, maxOutputTokens: 4_096 },
  };

  const enabledPlan = planConversationContext(baseInput);
  assert.equal(enabledPlan.ok, true);
  assert.deepEqual(
    enabledPlan.slots.map(slot => slot.kind),
    [
      'system_and_enterprise_obligations',
      'current_request_and_attachments',
      'user_memory_and_preferences',
      'condensed_summary',
      'recent_messages',
    ],
  );
  // Slot 1: system + enterprise obligations
  assert.match(enabledPlan.slots[0].text, /Tu es Gaia/);
  assert.match(enabledPlan.slots[0].text, /Toujours vouvoyer les clients suisses\./);
  // Slot 2: current request + attachment
  assert.match(enabledPlan.slots[1].text, /Rédige une réponse au client/);
  assert.match(enabledPlan.slots[1].text, /facture-2026\.pdf/);
  assert.match(enabledPlan.slots[1].text, /1200 CHF/);
  // Slot 3: user memory enabled with provenance, personal preferences, and enterprise preferences
  assert.equal(enabledPlan.slots[2].included, true);
  assert.match(enabledPlan.slots[2].text, /Format liste à puces/);
  assert.match(enabledPlan.slots[2].text, /Alpine SA/);
  assert.match(enabledPlan.slots[2].text, /Conversation du 10\/06/);
  assert.match(enabledPlan.slots[2].text, /2026-06-10T09:00:00Z/);
  assert.match(enabledPlan.slots[2].text, /Privilégier un ton concis\./);
  // Slot 4: condensed summary
  assert.match(enabledPlan.slots[3].text, /délai de paiement/);
  // Slot 5: recent messages only AFTER condensedThroughMessageId ('m2')
  assert.deepEqual(enabledPlan.slots[4].messageIds, ['m3', 'm4']);

  // Verify LanguageModelV2Prompt structure: system/obligations first, user memory, summary, recent messages, current request last
  const serializedPrompt = JSON.stringify(enabledPlan.prompt);
  assert.doesNotMatch(serializedPrompt, /Premier message ancien|Première réponse ancienne/);
  assert.match(serializedPrompt, /Message récent conservé/);
  const lastUser = enabledPlan.prompt.filter(m => m.role === 'user').at(-1);
  assert.ok(lastUser);
  const lastUserText = lastUser.content.filter(p => p.type === 'text').map(p => p.text).join('\n');
  assert.match(lastUserText, /facture-2026\.pdf/);
  assert.match(lastUserText, /Rédige une réponse au client/);

  // When userMemory.enabled === false, NO personal preferences or user memory entries leak into slots or prompt,
  // while enterprise obligations and enterprise preferences still apply.
  const disabledPlan = planConversationContext({
    ...baseInput,
    userMemory: { ...baseInput.userMemory, enabled: false },
  });
  assert.equal(disabledPlan.ok, true);
  const disabledPromptText = JSON.stringify(disabledPlan.prompt);
  assert.doesNotMatch(disabledPromptText, /Alpine SA|Format liste à puces|Conversation du 10\/06/);
  assert.match(disabledPromptText, /Toujours vouvoyer les clients suisses\./);
  assert.match(disabledPromptText, /Privilégier un ton concis\./);
});

test('planConversationContext prioritizes #28 slots under tight budget and refuses context_incompatible when mandatory slots overflow', () => {
  // Mandatory slots alone overflow budget -> context_incompatible
  const overflow = planConversationContext({
    systemInstructions: 'System',
    enterpriseMemory: { obligations: ['Obligation obligatoire.'] },
    currentRequest: 'A'.repeat(2_000),
    attachments: [{ id: 'att-big', filename: 'doc.pdf', excerpt: 'B'.repeat(2_000) }],
    history: [],
    chatLimits: { contextWindow: 512, maxOutputTokens: 128 }, // inputBudget = 384 tokens
  });
  assert.deepEqual(overflow, { ok: false, reason: 'context_incompatible', stage: 'mandatory_budget' });

  // Under tight budget where mandatory slots fit, personal preferences survive ahead of enterprise preferences and recent history
  const tight = planConversationContext({
    systemInstructions: 'System.',
    enterpriseMemory: {
      obligations: ['Obligation A.'],
      preferences: ['Préférence entreprise très longue ' + 'X'.repeat(600)],
    },
    currentRequest: 'Question courte.',
    userMemory: {
      enabled: true,
      preferences: ['Préférence personnelle courte.'],
      entries: [{ id: 'mem-long', text: 'Souvenir très long ' + 'Y'.repeat(600), provenance: 'Test', recordedAt: '2026-06-10' }],
    },
    history: [],
    chatLimits: { contextWindow: 300, maxOutputTokens: 64 }, // inputBudget = 236 tokens
  });
  assert.equal(tight.ok, true);
  const promptText = JSON.stringify(tight.prompt);
  assert.match(promptText, /Obligation A\./);
  assert.match(promptText, /Question courte\./);
  assert.match(promptText, /Préférence personnelle courte\./);
  assert.doesNotMatch(promptText, /Préférence entreprise très longue/);
});

function makeHistory(count, textPrefix = 'Message') {
  return Array.from({ length: count }, (_, index) => ({
    id: `m${index + 1}`,
    role: index % 2 === 0 ? 'user' : 'assistant',
    text: `${textPrefix} ${index + 1}`,
  }));
}

test('incremental condensation advances cursor across >20 turns without re-condensing earlier history and lifts 128 KiB ceiling', () => {
  const chatLimits = { contextWindow: 200_000, maxOutputTokens: 8_192 };
  const condensationLimits = { contextWindow: 65_536, maxOutputTokens: 2_048 };

  // >128 KiB total (< 20 messages) on a 200k route fits directly without hitting old 128 KiB ceiling.
  const largeHistory = makeHistory(10, 'A'.repeat(18_000)); // ~180 KB > 128 KiB
  const largePlan = planConversationContext({
    systemInstructions: 'Tu es Gaia.',
    currentRequest: 'Question suite à un long contexte.',
    history: largeHistory,
    chatLimits,
    condensationLimits,
  });
  assert.equal(largePlan.ok, true);
  assert.equal(largePlan.condensation.needed, false);
  assert.equal(largePlan.budget.maxOutputTokens, 8_192);
  assert.equal(largePlan.slots[4].messageIds.length, 10);

  // Turn 11 (20 messages, no prior checkpoint): condenses m1..m12 and keeps m13..m20 in recent window.
  const history20 = makeHistory(20);
  const plan11 = planConversationContext({
    systemInstructions: 'Tu es Gaia.',
    currentRequest: 'Tour 11',
    history: history20,
    chatLimits,
    condensationLimits,
  });
  assert.equal(plan11.ok, true);
  assert.equal(plan11.condensation.needed, true);
  assert.equal(plan11.condensation.previousSummary, undefined);
  assert.deepEqual(plan11.condensation.newlyEvictedMessages.map(m => m.id), makeHistory(12).map(m => m.id));
  assert.equal(plan11.condensation.nextCondensedThroughMessageId, 'm12');
  assert.deepEqual(plan11.condensation.recentMessages.map(m => m.id), ['m13', 'm14', 'm15', 'm16', 'm17', 'm18', 'm19', 'm20']);

  const checkpoint1 = { summary: 'Résumé phase 1', condensedThroughMessageId: 'm12' };
  const finalized11 = finalizePromptWithSummary({
    systemInstructions: 'Tu es Gaia.',
    currentRequest: 'Tour 11',
    summary: checkpoint1.summary,
    recentMessages: plan11.condensation.recentMessages,
    chatLimits,
  });
  assert.equal(finalized11.ok, true);
  assert.match(JSON.stringify(finalized11.prompt), /Résumé phase 1/);
  assert.doesNotMatch(JSON.stringify(finalized11.prompt), /Message 1"|Message 12"/);

  // Turns 12..16 (up to 30 messages, 18 after m12): reuses checkpoint1 WITHOUT re-running condensation.
  const history30 = makeHistory(30);
  const plan16 = planConversationContext({
    systemInstructions: 'Tu es Gaia.',
    currentRequest: 'Tour 16',
    checkpoint: checkpoint1,
    history: history30,
    chatLimits,
    condensationLimits,
  });
  assert.equal(plan16.ok, true);
  assert.equal(plan16.condensation.needed, false);
  assert.equal(plan16.slots[3].text, 'Résumé phase 1');
  assert.equal(plan16.slots[4].messageIds[0], 'm13');
  assert.equal(plan16.slots[4].messageIds.at(-1), 'm30');

  // Turn 17 (32 messages, 20 after m12): condenses ONLY m13..m24 + previousSummary ('Résumé phase 1').
  const history32 = makeHistory(32);
  const plan17 = planConversationContext({
    systemInstructions: 'Tu es Gaia.',
    currentRequest: 'Tour 17',
    checkpoint: checkpoint1,
    history: history32,
    chatLimits,
    condensationLimits,
  });
  assert.equal(plan17.ok, true);
  assert.equal(plan17.condensation.needed, true);
  assert.equal(plan17.condensation.previousSummary, 'Résumé phase 1');
  assert.deepEqual(
    plan17.condensation.newlyEvictedMessages.map(m => m.id),
    ['m13', 'm14', 'm15', 'm16', 'm17', 'm18', 'm19', 'm20', 'm21', 'm22', 'm23', 'm24'],
  );
  assert.equal(plan17.condensation.nextCondensedThroughMessageId, 'm24');
  assert.deepEqual(
    plan17.condensation.recentMessages.map(m => m.id),
    ['m25', 'm26', 'm27', 'm28', 'm29', 'm30', 'm31', 'm32'],
  );

  // Refuses context_incompatible when condensation route is missing or condensation input exceeds its budget.
  const missingCond = planConversationContext({
    systemInstructions: 'Tu es Gaia.',
    currentRequest: 'Tour 11',
    history: history20,
    chatLimits,
  });
  assert.deepEqual(missingCond, { ok: false, reason: 'context_incompatible', stage: 'condensation_route_missing' });

  const tinyCond = planConversationContext({
    systemInstructions: 'Tu es Gaia.',
    currentRequest: 'Tour 11',
    history: makeHistory(20, 'X'.repeat(200)),
    chatLimits,
    condensationLimits: { contextWindow: 300, maxOutputTokens: 100 },
  });
  assert.deepEqual(tinyCond, { ok: false, reason: 'context_incompatible', stage: 'condensation_budget' });
});

test('inheritCondensationCheckpoint isolates variant branches strictly around condensedThroughMessageId', () => {
  const checkpoint = { summary: 'Résumé branche A', condensedThroughMessageId: 'm12', extra: 'meta' };

  // Branching before or at the cursor (m12 is not in prefix) -> starts with no summary.
  assert.equal(inheritCondensationCheckpoint(checkpoint, ['m1', 'm2', 'm3']), undefined);
  assert.equal(inheritCondensationCheckpoint(checkpoint, ['m1', 'm11']), undefined);
  assert.equal(inheritCondensationCheckpoint(undefined, ['m1', 'm12', 'm13']), undefined);

  // Branching strictly after the cursor (m12 IS in prefix) -> inherits and remaps message ID if cloned.
  const inherited = inheritCondensationCheckpoint(
    checkpoint,
    ['m1', 'm12', 'm13', 'm14'],
    id => `cloned-${id}`,
  );
  assert.deepEqual(inherited, {
    summary: 'Résumé branche A',
    condensedThroughMessageId: 'cloned-m12',
    extra: 'meta',
  });

  // If cloned thread lacks a mapping for the cursor id, do not leak stale checkpoint.
  assert.equal(inheritCondensationCheckpoint(checkpoint, ['m1', 'm12', 'm13'], () => undefined), undefined);
});

test('attachments with both excerpt and explicit tokens are counted once without double-counting', () => {
  // Excerpt alone would be ~500 tokens ('X'.repeat(2000)), while explicit tokens = 80.
  // Under an inputBudget of 140, counting once (~100 tokens total) fits; double-counting (~600 tokens) would overflow.
  const input = {
    systemInstructions: 'Gaia.',
    currentRequest: 'Résume.',
    attachments: [
      {
        id: 'att-explicit',
        filename: 'rapport.pdf',
        mimeType: 'application/pdf',
        excerpt: 'X'.repeat(2_000),
        tokens: 80,
      },
    ],
    history: [],
    chatLimits: { contextWindow: 200, maxOutputTokens: 60 }, // inputBudget = 140
  };

  const plan = planConversationContext(input);
  assert.equal(plan.ok, true, 'explicit attachment tokens should override excerpt estimate instead of double-counting');
  const reqSlot = plan.slots.find(s => s.kind === 'current_request_and_attachments');
  assert.ok(reqSlot && reqSlot.kind === 'current_request_and_attachments');
  // Must be ~80 + small request/framing tokens (< 100), not ~580.
  assert.ok(reqSlot.tokens >= 80 && reqSlot.tokens < 100, `Expected single-counted tokens around 80-99, got ${reqSlot.tokens}`);

  const finalized = finalizePromptWithSummary({
    systemInstructions: input.systemInstructions,
    currentRequest: input.currentRequest,
    attachments: input.attachments,
    summary: 'Court résumé.',
    recentMessages: [],
    chatLimits: { contextWindow: 240, maxOutputTokens: 60 }, // inputBudget = 180
  });
  assert.equal(finalized.ok, true, 'finalizePromptWithSummary must also count attachment once');
  const finalizedSlot = finalized.slots.find(s => s.kind === 'current_request_and_attachments');
  assert.equal(finalizedSlot?.tokens, reqSlot.tokens);

  // When explicit tokens exceed budget, mandatory_budget still refuses even with short excerpt.
  const explicitOverflow = planConversationContext({
    ...input,
    attachments: [{ id: 'att-big', filename: 'scan.pdf', excerpt: 'Court', tokens: 150 }],
  });
  assert.deepEqual(explicitOverflow, { ok: false, reason: 'context_incompatible', stage: 'mandatory_budget' });
});
