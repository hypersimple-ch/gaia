import { z } from 'zod';

export type InferenceUsage = 'chat' | 'condensation' | 'memory';
export type DeclaredEndpointOptions = {
  allowedOrigins?: Iterable<string>;
};
export type DeclaredEndpointErrorReason =
  | 'invalid_url'
  | 'credentials'
  | 'query_or_hash'
  | 'protocol'
  | 'port'
  | 'non_public_host';
export type DeclaredEndpointValidation =
  | { ok: true; endpoint: string }
  | { ok: false; reason: DeclaredEndpointErrorReason };

export type ExpectedAppliedRoute = {
  connectionId: string;
  model: string;
  usage: InferenceUsage;
  name: string;
  inputCreditsPerMillion: number;
  outputCreditsPerMillion: number;
  contextWindow?: number;
  maxOutputTokens?: number;
};

export type AppliedRouteCandidate = Partial<ExpectedAppliedRoute> & {
  id?: string;
};

export type ExpectedChatSettings = {
  descriptions?: Record<string, string>;
  defaultRouteId?: string;
  fallbackOrder?: string[];
};

export declare const inferenceUsages: readonly InferenceUsage[];
export declare const singletonUsages: readonly InferenceUsage[];
export declare const usageLabels: Record<InferenceUsage, string>;
export declare const privateSuffixes: readonly string[];

export declare const keyRE: RegExp;
export declare const labelRE: RegExp;
export declare const idRE: RegExp;
export declare const modelIdRE: RegExp;
export declare const nameRE: RegExp;
export declare const descriptionRE: RegExp;

export declare const inferenceUsageInput: z.ZodEnum<{ [K in InferenceUsage]: K }>;
export declare const labelInput: z.ZodString;
export declare const keyInput: z.ZodString;
export declare const idInput: z.ZodString;
export declare const inferenceIdInput: z.ZodString;
export declare const modelInput: z.ZodString;
export declare const nameInput: z.ZodString;
export declare const descriptionInput: z.ZodString;
export declare const tariffInput: z.ZodNumber;
export declare const tokenLimitInput: z.ZodNumber;

export declare const inferenceConnectionInput: z.ZodObject<{
  label: z.ZodString;
  endpoint: z.ZodString;
  key: z.ZodString;
}>;

export declare const inferenceRouteInput: z.ZodObject<{
  connectionId: z.ZodString;
  model: z.ZodString;
  usage: typeof inferenceUsageInput;
  name: z.ZodString;
  inputCreditsPerMillion: z.ZodNumber;
  outputCreditsPerMillion: z.ZodNumber;
  contextWindow: z.ZodOptional<z.ZodNumber>;
  maxOutputTokens: z.ZodOptional<z.ZodNumber>;
  approve: z.ZodOptional<z.ZodLiteral<true>>;
  approvedBy: z.ZodOptional<z.ZodString>;
  expectedRevision: z.ZodOptional<z.ZodString>;
}>;

export declare const chatCatalogueInput: z.ZodObject<{
  descriptions: z.ZodDefault<z.ZodRecord<z.ZodString, z.ZodString>>;
  defaultRouteId: z.ZodOptional<z.ZodString>;
  fallbackOrder: z.ZodDefault<z.ZodArray<z.ZodString>>;
}>;

export function validateDeclaredEndpoint(input: string, options?: DeclaredEndpointOptions): DeclaredEndpointValidation;
export function declaredEndpoint(input: string, options?: DeclaredEndpointOptions): string | null;
export function withinEndpoint(endpoint: string, target: string): boolean;
export function matchesAppliedRoute(applied: AppliedRouteCandidate | null | undefined, routeId: string, expected: ExpectedAppliedRoute): boolean;
export function matchesAppliedChatSettings(applied: ExpectedChatSettings | null | undefined, expected: ExpectedChatSettings): boolean;
