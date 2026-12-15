import { z } from 'zod';

if (typeof window !== 'undefined') z.config({ jitless: true });

export const GOOGLE_TOOL_CAPABILITIES = ['drive_read', 'docs', 'gmail', 'sheets'];

export const GOOGLE_TOOL_CAPABILITY_LABELS = {
  drive_read: 'Google Drive (lecture)',
  docs: 'Google Docs',
  gmail: 'Gmail (sans envoi)',
  sheets: 'Google Sheets',
};

export const GOOGLE_TOOL_IDENTITY_SCOPES = ['openid', 'email'];

export const GOOGLE_TOOL_CAPABILITY_SCOPES = {
  drive_read: ['https://www.googleapis.com/auth/drive.readonly'],
  docs: [
    'https://www.googleapis.com/auth/documents',
    'https://www.googleapis.com/auth/drive.file',
  ],
  gmail: ['https://www.googleapis.com/auth/gmail.modify'],
  sheets: [
    'https://www.googleapis.com/auth/spreadsheets',
    'https://www.googleapis.com/auth/drive.file',
  ],
};

export const GOOGLE_TOOLS_ALLOWED_SCOPES = Array.from(new Set([
  ...GOOGLE_TOOL_IDENTITY_SCOPES,
  ...Object.values(GOOGLE_TOOL_CAPABILITY_SCOPES).flat(),
])).sort();

const ALLOWED_SCOPE_SET = new Set(GOOGLE_TOOLS_ALLOWED_SCOPES);

export function normalizeGoogleScope(scope) {
  if (scope === 'https://www.googleapis.com/auth/userinfo.email') return 'email';
  return scope;
}

export function enabledCapabilities(capabilities) {
  return GOOGLE_TOOL_CAPABILITIES.filter((capability) => Boolean(capabilities[capability]));
}

export function requiredGoogleToolsScopes(capabilities) {
  const scopes = new Set(GOOGLE_TOOL_IDENTITY_SCOPES);
  for (const capability of GOOGLE_TOOL_CAPABILITIES) {
    if (capabilities[capability]) {
      for (const scope of GOOGLE_TOOL_CAPABILITY_SCOPES[capability]) scopes.add(scope);
    }
  }
  return Array.from(scopes).sort();
}

export function hasRequiredGoogleToolsScopes(grantedScopes, capabilities) {
  const granted = new Set(grantedScopes.map(normalizeGoogleScope));
  return requiredGoogleToolsScopes(capabilities).every((scope) => granted.has(normalizeGoogleScope(scope)));
}

export function areAllowedGoogleToolsScopes(scopes) {
  if (!Array.isArray(scopes) || scopes.length === 0) return false;
  const normalized = scopes.map(normalizeGoogleScope);
  if (!normalized.every((scope) => ALLOWED_SCOPE_SET.has(scope))) return false;
  const unique = new Set(normalized);
  if (!GOOGLE_TOOL_IDENTITY_SCOPES.every((scope) => unique.has(scope))) return false;
  return normalized.some((scope) => !GOOGLE_TOOL_IDENTITY_SCOPES.includes(scope));
}

export const googleToolsCapabilityKeyInput = z.enum(GOOGLE_TOOL_CAPABILITIES);

export const googleToolsCapabilitiesStateSchema = z.object({
  drive_read: z.boolean(),
  docs: z.boolean(),
  gmail: z.boolean(),
  sheets: z.boolean(),
}).strict();

const revisionInput = z.number().int().min(0).max(2_147_483_647);

export const googleToolsCapabilitiesResponseSchema = z.object({
  capabilities: googleToolsCapabilitiesStateSchema,
  revision: revisionInput,
}).strict();

export const googleToolsCapabilityUpdateInput = z.object({
  capability: googleToolsCapabilityKeyInput,
  enabled: z.boolean(),
  revision: revisionInput,
}).strict();
