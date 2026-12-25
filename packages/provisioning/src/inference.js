import { z } from 'zod';

if (typeof window !== 'undefined') z.config({ jitless: true });

// Canonical inference usages shared between the provider console and tenant instances.
// Condensation and memory are singleton usages: at most one active assignment each per workspace;
// memory is configuration only.
export const inferenceUsages = ['chat', 'condensation', 'memory'];
export const singletonUsages = ['condensation', 'memory'];
export const usageLabels = {
  chat: 'Chat',
  condensation: 'Condensation du contexte',
  memory: 'Mémoire persistante',
};

// Names that are never a public service: loopback and private-use suffixes.
export const privateSuffixes = ['localhost', 'local', 'internal', 'home.arpa'];

// Shared validation regexes for Route IA and connection fields.
export const keyRE = /^[\x21-\x7e]{16,512}$/;
export const labelRE = /^[^\u0000-\u001f\u007f]{1,80}$/;
export const idRE = /^[A-Za-z0-9_-]{8,64}$/;
export const modelIdRE = /^[\x21-\x7e]{1,200}$/;
export const nameRE = /^[^\u0000-\u001f\u007f]{1,120}$/;
export const descriptionRE = /^[^\u0000-\u001f\u007f]{0,300}$/;

const MAX_INT32 = 2_147_483_647;

export const inferenceUsageInput = z.enum(inferenceUsages);
export const labelInput = z.string().trim().regex(labelRE);
export const keyInput = z.string().regex(keyRE);
export const idInput = z.string().regex(idRE);
export const inferenceIdInput = idInput;
export const modelInput = z.string().trim().regex(modelIdRE);
export const nameInput = z.string().trim().regex(nameRE);
export const descriptionInput = z.string().trim().regex(descriptionRE);
// Two independent tariffs in AI credits per million tokens, set by the operator.
export const tariffInput = z.number().int().min(0).max(MAX_INT32);
export const tokenLimitInput = z.number().int().min(1).max(MAX_INT32);

export const inferenceConnectionInput = z.object({
  label: labelInput,
  endpoint: z.string().trim().min(1).max(2048),
  key: keyInput,
}).strict();

export const inferenceRouteInput = z.object({
  connectionId: idInput,
  model: modelInput,
  usage: inferenceUsageInput,
  name: nameInput,
  inputCreditsPerMillion: tariffInput,
  outputCreditsPerMillion: tariffInput,
  contextWindow: tokenLimitInput.optional(),
  maxOutputTokens: tokenLimitInput.optional(),
  approve: z.literal(true).optional(),
  approvedBy: z.string().trim().email().max(254).optional(),
  expectedRevision: z.string().min(1).max(128).optional(),
}).strict();

export const chatCatalogueInput = z.object({
  descriptions: z.record(idInput, descriptionInput).default({}),
  defaultRouteId: idInput.optional(),
  fallbackOrder: z.array(idInput).max(20).refine((ids) => new Set(ids).size === ids.length).default([]),
}).strict();

// Validates a declared inference endpoint against ADR 0001 (immutable public HTTPS endpoints).
// Callers in test or recipe environments may pass explicit allowedOrigins; production passes none.
export function validateDeclaredEndpoint(input, options) {
  if (typeof input !== 'string') return { ok: false, reason: 'invalid_url' };
  const url = URL.parse(input);
  if (!url) return { ok: false, reason: 'invalid_url' };
  if (url.username || url.password) return { ok: false, reason: 'credentials' };
  if (url.search || url.hash) return { ok: false, reason: 'query_or_hash' };
  const allowed = options?.allowedOrigins ? new Set(options.allowedOrigins) : null;
  if (!allowed?.has(url.origin)) {
    if (url.protocol !== 'https:') return { ok: false, reason: 'protocol' };
    if (url.port && url.port !== '443') return { ok: false, reason: 'port' };
    const host = url.hostname.toLowerCase();
    const lastLabel = host.slice(host.lastIndexOf('.') + 1);
    // An IP literal (v4 or v6), a single-label name, or a private-use suffix is never a public service.
    const publicName =
      !host.startsWith('[') &&
      !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) &&
      host.includes('.') &&
      /^[a-z]{2,}$/.test(lastLabel) &&
      !privateSuffixes.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
    if (!publicName) return { ok: false, reason: 'non_public_host' };
  }
  const path = url.pathname.replace(/\/+$/, '');
  return { ok: true, endpoint: `${url.origin}${path === '/' ? '' : path}` };
}

// The declared endpoint of a connection or service, normalized without trailing slash, or null when invalid.
export function declaredEndpoint(input, options) {
  const result = validateDeclaredEndpoint(input, options);
  return result.ok ? result.endpoint : null;
}

// Whether an outbound target is the declared endpoint itself or a path strictly beneath it.
export function withinEndpoint(endpoint, target) {
  if (typeof endpoint !== 'string' || typeof target !== 'string') return false;
  const declared = URL.parse(endpoint);
  const url = URL.parse(target);
  if (!declared || !url || url.username || url.password) return false;
  if (url.origin !== declared.origin) return false;
  const base = declared.pathname.replace(/\/+$/, '');
  return base === '' || url.pathname === base || url.pathname.startsWith(`${base}/`);
}

// Confirmation matcher for an applied route returned by a tenant instance.
export function matchesAppliedRoute(applied, routeId, expected) {
  if (!applied || typeof applied !== 'object') return false;
  return (
    applied.id === routeId &&
    applied.connectionId === expected.connectionId &&
    applied.model === expected.model &&
    applied.usage === expected.usage &&
    applied.name === expected.name &&
    applied.inputCreditsPerMillion === expected.inputCreditsPerMillion &&
    applied.outputCreditsPerMillion === expected.outputCreditsPerMillion &&
    applied.contextWindow === expected.contextWindow &&
    applied.maxOutputTokens === expected.maxOutputTokens
  );
}

function sameStringRecord(a, b) {
  const left = a ?? {};
  const right = b ?? {};
  if (typeof left !== 'object' || Array.isArray(left) || typeof right !== 'object' || Array.isArray(right)) return false;
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  if (leftKeys.length !== rightKeys.length) return false;
  return leftKeys.every((key) => Object.prototype.hasOwnProperty.call(right, key) && left[key] === right[key]);
}

// Confirmation matcher for applied chat catalogue settings returned by a tenant instance.
// Descriptions are compared independent of key order; fallbackOrder is order-sensitive.
export function matchesAppliedChatSettings(applied, expected) {
  if (!applied || typeof applied !== 'object') return false;
  if (!sameStringRecord(applied.descriptions, expected.descriptions)) return false;
  if ((applied.defaultRouteId ?? '') !== (expected.defaultRouteId ?? '')) return false;
  const leftOrder = applied.fallbackOrder ?? [];
  const rightOrder = expected.fallbackOrder ?? [];
  if (!Array.isArray(leftOrder) || !Array.isArray(rightOrder)) return false;
  if (leftOrder.length !== rightOrder.length) return false;
  return leftOrder.every((id, index) => id === rightOrder[index]);
}
