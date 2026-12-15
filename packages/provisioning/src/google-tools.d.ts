import { z } from 'zod';

export type GoogleToolCapability = 'drive_read' | 'docs' | 'gmail' | 'sheets';
export type GoogleToolsCapabilitiesState = Record<GoogleToolCapability, boolean>;
export type GoogleToolsCapabilitiesSetting = {
  capabilities: GoogleToolsCapabilitiesState;
  revision: number;
};

export declare const GOOGLE_TOOL_CAPABILITIES: readonly GoogleToolCapability[];
export declare const GOOGLE_TOOL_CAPABILITY_LABELS: Record<GoogleToolCapability, string>;
export declare const GOOGLE_TOOL_IDENTITY_SCOPES: readonly string[];
export declare const GOOGLE_TOOL_CAPABILITY_SCOPES: Record<GoogleToolCapability, readonly string[]>;
export declare const GOOGLE_TOOLS_ALLOWED_SCOPES: readonly string[];

export function normalizeGoogleScope(scope: string): string;
export function enabledCapabilities(capabilities: GoogleToolsCapabilitiesState): GoogleToolCapability[];
export function requiredGoogleToolsScopes(capabilities: GoogleToolsCapabilitiesState): string[];
export function hasRequiredGoogleToolsScopes(grantedScopes: readonly string[], capabilities: GoogleToolsCapabilitiesState): boolean;
export function areAllowedGoogleToolsScopes(scopes: readonly string[]): boolean;

export declare const googleToolsCapabilityKeyInput: z.ZodEnum<{ [K in GoogleToolCapability]: K }>;
export declare const googleToolsCapabilitiesStateSchema: z.ZodObject<{
  drive_read: z.ZodBoolean;
  docs: z.ZodBoolean;
  gmail: z.ZodBoolean;
  sheets: z.ZodBoolean;
}>;
export declare const googleToolsCapabilitiesResponseSchema: z.ZodObject<{
  capabilities: typeof googleToolsCapabilitiesStateSchema;
  revision: z.ZodNumber;
}>;
export declare const googleToolsCapabilityUpdateInput: z.ZodObject<{
  capability: typeof googleToolsCapabilityKeyInput;
  enabled: z.ZodBoolean;
  revision: z.ZodNumber;
}>;
