import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  areAllowedGoogleToolsScopes,
  enabledCapabilities,
  GOOGLE_TOOL_CAPABILITIES,
  GOOGLE_TOOL_CAPABILITY_LABELS,
  GOOGLE_TOOLS_ALLOWED_SCOPES,
  googleToolsCapabilitiesResponseSchema,
  googleToolsCapabilityUpdateInput,
  hasRequiredGoogleToolsScopes,
  normalizeGoogleScope,
  requiredGoogleToolsScopes,
} from '@gaia/provisioning/google-tools';

test('capability keys, labels, and strict scope allowlist exclude gmail.send and full drive', () => {
  assert.deepEqual(GOOGLE_TOOL_CAPABILITIES, ['drive_read', 'docs', 'gmail', 'sheets']);
  assert.deepEqual(GOOGLE_TOOL_CAPABILITY_LABELS, {
    drive_read: 'Google Drive (lecture)',
    docs: 'Google Docs',
    gmail: 'Gmail (sans envoi)',
    sheets: 'Google Sheets',
  });
  assert.equal(GOOGLE_TOOLS_ALLOWED_SCOPES.includes('https://www.googleapis.com/auth/gmail.send'), false);
  assert.equal(GOOGLE_TOOLS_ALLOWED_SCOPES.includes('https://mail.google.com/'), false);
  assert.equal(GOOGLE_TOOLS_ALLOWED_SCOPES.includes('https://www.googleapis.com/auth/drive'), false);
});

test('requiredGoogleToolsScopes and hasRequiredGoogleToolsScopes handle capabilities and userinfo.email synonym', () => {
  const none = { drive_read: false, docs: false, gmail: false, sheets: false };
  assert.deepEqual(enabledCapabilities(none), []);
  assert.deepEqual(requiredGoogleToolsScopes(none), ['email', 'openid']);

  const some = { drive_read: true, docs: true, gmail: false, sheets: false };
  assert.deepEqual(enabledCapabilities(some), ['drive_read', 'docs']);
  assert.deepEqual(requiredGoogleToolsScopes(some), [
    'email',
    'https://www.googleapis.com/auth/documents',
    'https://www.googleapis.com/auth/drive.file',
    'https://www.googleapis.com/auth/drive.readonly',
    'openid',
  ]);

  assert.equal(normalizeGoogleScope('https://www.googleapis.com/auth/userinfo.email'), 'email');
  assert.equal(normalizeGoogleScope('https://www.googleapis.com/auth/gmail.modify'), 'https://www.googleapis.com/auth/gmail.modify');

  // Google often returns userinfo.email instead of email.
  assert.equal(hasRequiredGoogleToolsScopes([
    'openid',
    'https://www.googleapis.com/auth/userinfo.email',
    'https://www.googleapis.com/auth/drive.readonly',
    'https://www.googleapis.com/auth/documents',
    'https://www.googleapis.com/auth/drive.file',
  ], some), true);

  // Missing documents scope when docs is enabled -> false.
  assert.equal(hasRequiredGoogleToolsScopes([
    'openid',
    'email',
    'https://www.googleapis.com/auth/drive.readonly',
  ], some), false);

  // Disabling a capability does not break remaining capabilities whose scopes are granted.
  assert.equal(hasRequiredGoogleToolsScopes([
    'openid',
    'email',
    'https://www.googleapis.com/auth/drive.readonly',
    'https://www.googleapis.com/auth/documents',
    'https://www.googleapis.com/auth/drive.file',
  ], { drive_read: true, docs: false, gmail: false, sheets: false }), true);
});

test('areAllowedGoogleToolsScopes enforces identity scopes, >= 1 tool scope, and strict allowlist', () => {
  assert.equal(areAllowedGoogleToolsScopes(['openid', 'email']), false);
  assert.equal(areAllowedGoogleToolsScopes(['openid', 'email', 'https://www.googleapis.com/auth/gmail.send']), false);
  assert.equal(areAllowedGoogleToolsScopes(['openid', 'email', 'https://mail.google.com/']), false);
  assert.equal(areAllowedGoogleToolsScopes(['openid', 'email', 'https://www.googleapis.com/auth/drive']), false);
  assert.equal(areAllowedGoogleToolsScopes(['https://www.googleapis.com/auth/drive.readonly']), false);
  assert.equal(areAllowedGoogleToolsScopes([
    'openid',
    'email',
    'https://www.googleapis.com/auth/drive.readonly',
    'https://www.googleapis.com/auth/gmail.modify',
  ]), true);
});

test('Zod schemas validate capability states and updates strictly', () => {
  assert.equal(googleToolsCapabilitiesResponseSchema.safeParse({
    capabilities: { drive_read: true, docs: false, gmail: false, sheets: true },
    revision: 3,
  }).success, true);
  assert.equal(googleToolsCapabilitiesResponseSchema.safeParse({
    capabilities: { drive_read: true, docs: false, gmail: false, sheets: true },
    revision: -1,
  }).success, false);
  assert.equal(googleToolsCapabilityUpdateInput.safeParse({
    capability: 'gmail',
    enabled: true,
    revision: 0,
  }).success, true);
  assert.equal(googleToolsCapabilityUpdateInput.safeParse({
    capability: 'gmail_send',
    enabled: true,
    revision: 0,
  }).success, false);
});
