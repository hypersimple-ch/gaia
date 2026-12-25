// The inference connections and AI routes the supplier console pushes to this instance (ticket #211).
//
// A connection is a named access to an OpenAI-compatible service: its id, its label, the immutable endpoint
// its service declares, and a key. The key is written once, encrypted at rest with a secret of this
// instance, never returned by a read, never logged, and only ever sent to the declared endpoint of its
// connection. An AI route names a connection and the exact model id to call through it: resolving a route
// reads the endpoint, the key and the model id from what is stored here, never from deployment constants.
//
// Outbound destinations are restricted to the declared endpoint of the connection: a request to any other
// origin, or to another path of the same origin, is refused before it leaves the instance, and redirects are
// never followed. The only exception is a test-only allowlist of origins (GAIA_INFERENCE_TEST_ORIGINS), for
// synthetic services on this machine: it is read outside production only, and it opens no destination a
// declared endpoint does not name.
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { writtenNumber } from '@gaia/provisioning/format';
import { sql, type Kysely, type Transaction } from 'kysely';
import { z } from 'zod';
import {
  type CondensationCheckpoint,
  type ConversationMessage,
  estimateOpenAIMessagesTokens,
  estimateTextTokens,
  planConversationContext,
  type PlanConversationContextResult,
  resolveContextBudget,
} from './conversation-context.js';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { CreditsStore } from './credits.js';
import type { TenantDatabase } from './store.js';

export type InferenceConnection = { id: string; label: string; endpoint: string; disabledAt?: string; createdAt: string; updatedAt: string };
// An AI route is a per-space assignment of an exact pre-registered model to a usage (tickets #212, #213, #214):
// its local displayed name and two independent tariffs in AI credits per million tokens, never derived from
// the supplier's published price. Several assignments of one espace may name the same pre-registered
// model, through the same or another connection: each keeps its own name and tariffs. Condensation du
// contexte and mémoire persistante are singleton usages: at most one active assignment each per espace;
// memory is configuration only (no Hindsight here).
export type InferenceUsage = 'chat' | 'condensation' | 'memory';
export const singletonUsages: readonly InferenceUsage[] = ['condensation', 'memory'];
export type InferenceRoute = { id: string; connectionId: string; model: string; usage: InferenceUsage; name: string; inputCreditsPerMillion: number; outputCreditsPerMillion: number; contextWindow?: number; maxOutputTokens?: number; revision: string; approvedBy?: string; approvedAt?: string; createdAt: string; updatedAt: string };
// Public route metadata without secret credentials: decrypted keys never cross out of inference.ts.
export type RouteMetadata = {
  id: string;
  connectionId: string;
  connectionLabel: string;
  endpoint: string;
  model: string;
  usage: InferenceUsage;
  name: string;
  inputCreditsPerMillion: number;
  outputCreditsPerMillion: number;
  contextWindow?: number;
  maxOutputTokens?: number;
};
// The conversational settings of the chat assignments of an espace (ticket #213): a description per
// assignment, the default chat assignment and the order of the conversational reserves, all by route id.
// « Good » and « Fast » are free operator-chosen names, never automatic routing roles.
export type ChatCatalogueSettings = { descriptions: Record<string, string>; defaultRouteId?: string; fallbackOrder: string[] };
export type ModelTrace = { id: string; name: string; gateway: string; provider: string; model: string; inputCredits: number; outputCredits: number; inputCreditsPerMillion?: number; outputCreditsPerMillion?: number; generationId?: string; connectionId?: string; connectionLabel?: string };

export function routeTrace(route: RouteMetadata, generationId?: string): ModelTrace {
  return {
    id: route.id,
    name: route.name,
    gateway: 'stored',
    provider: 'stored',
    model: route.model,
    inputCredits: 0,
    outputCredits: 0,
    inputCreditsPerMillion: route.inputCreditsPerMillion,
    outputCreditsPerMillion: route.outputCreditsPerMillion,
    ...(generationId ? { generationId } : {}),
    connectionId: route.connectionId,
    connectionLabel: route.connectionLabel,
  };
}
export type ChatModelOption = { id: string; name: string; description: string; default: boolean; relativeCost: string; costUnit: 'million' };

export type InferenceTransportRequest = {
  endpoint: string;
  key: string;
  target: string;
  method?: string;
  body?: string;
  headers?: Record<string, string>;
  signal?: AbortSignal;
};

export interface InferenceTransport {
  send(request: InferenceTransportRequest): Promise<Response>;
}

export type StepAttempt = {
  eventId: string;
  trace: ModelTrace;
  route: RouteMetadata;
  fallback: boolean;
  cycleId: string;
};

export type StepSettlement = {
  eventId: string;
  route: RouteMetadata;
  trace: ModelTrace;
  fallback: boolean;
  cycleId: string;
  generationId?: string;
  reportedModel?: string;
  weightedMicrocredits: number;
  charged: number;
  exhausted: boolean;
  substituted: boolean;
  aborted: boolean;
  connectionDisabled: boolean;
  technicalFailure: boolean;
};

export type ExecuteStepOptions = {
  userId: string;
  usage: InferenceUsage;
  routeId?: string;
  initialFallback?: boolean;
  startFromFallback?: boolean;
  excludedRouteIds?: string[];
  path?: string;
  body: Record<string, unknown>;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  buildBody?: (route: RouteMetadata, fallback: boolean) => Record<string, unknown>;
  onAttempt?: (attempt: StepAttempt) => void | Promise<void>;
  onDisable?: () => void;
  onSettled?: (settlement: StepSettlement) => void;
};

export type ExecuteStepResult = {
  eventId: string;
  route: RouteMetadata;
  trace: ModelTrace;
  fallback: boolean;
  cycleId: string;
  response: Response;
  settled: Promise<StepSettlement>;
};

export type AdmitChatTurnInput = {
  userId: string;
  requestedModel?: string;
  systemInstructions: string;
  currentRequest: string;
  history: ConversationMessage[];
  checkpoint?: CondensationCheckpoint;
};

export type AdmittedChatTurn = {
  primary?: RouteMetadata;
  knownPreference?: { id: string; routeId: string };
  route: RouteMetadata;
  auxiliary?: RouteMetadata;
  plan: Extract<PlanConversationContextResult, { ok: true }>;
};

export type AdmitChatTurnResult =
  | { ok: true; admission: AdmittedChatTurn }
  | { ok: false; status: 'limited' | 'unavailable' | 'context_incompatible'; resetPreference: boolean };

export type CreateStepModelOptions = {
  name: string;
  userId: string;
  usage: InferenceUsage;
  routeId: string;
  initialFallback?: boolean;
  signal: AbortSignal;
  blockAfterAnySettlement?: boolean;
  onAttempt?: (attempt: StepAttempt) => void | Promise<void>;
  onDisable?: () => void;
  onSettled?: (settlement: StepSettlement) => void;
};

export type StepModelHandle = {
  model: ReturnType<ReturnType<typeof createOpenAICompatible>['chatModel']>;
  readonly attempted: boolean;
  readonly activeAttempt: StepAttempt | undefined;
  readonly lastError: InferenceError | undefined;
  readonly lastSettlement: StepSettlement | undefined;
  waitForSettlements(): Promise<StepSettlement[]>;
};

export class InferenceError extends Error {
  readonly kind: 'not_found' | 'destination_refused' | 'key_unreadable' | 'connection_disabled' | 'credits_exhausted' | 'model_substituted' | 'context_incompatible' | 'unavailable';
  constructor(message: string, kind: InferenceError['kind']) {
    super(message);
    this.kind = kind;
  }
}

const labelInput = z.string().trim().min(1).max(80).refine(label => !/[\u0000-\u001f\u007f]/.test(label));
const keyInput = z.string().regex(/^[\x21-\x7e]{16,512}$/);
const idInput = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/);
const modelInput = z.string().trim().min(1).max(200).refine(model => !/[\u0000-\u001f\u007f]/.test(model));
const nameInput = z.string().trim().min(1).max(120).refine(name => !/[\u0000-\u001f\u007f]/.test(name));
// Two independent tariffs in AI credits per million tokens, set by the operator, never deduced from a price.
const tariffInput = z.number().int().min(0).max(2_147_483_647);
const tokenLimitInput = z.number().int().min(1).max(2_147_483_647);
export const inferenceConnectionInput = z.object({ label: labelInput, endpoint: z.string().trim().min(1).max(2048), key: keyInput }).strict();
export const inferenceRouteInput = z.object({
  connectionId: idInput, model: modelInput, usage: z.enum(['chat', 'condensation', 'memory']), name: nameInput,
  inputCreditsPerMillion: tariffInput, outputCreditsPerMillion: tariffInput,
  contextWindow: tokenLimitInput.optional(),
  maxOutputTokens: tokenLimitInput.optional(),
  approve: z.literal(true).optional(),
  approvedBy: z.string().trim().email().max(254).optional(),
  expectedRevision: z.string().min(1).max(128).optional(),
}).strict();
export const chatCatalogueInput = z.object({
  descriptions: z.record(idInput, z.string().trim().max(300).refine(text => !/[\u0000-\u001f\u007f]/.test(text))).default({}),
  defaultRouteId: idInput.optional(),
  fallbackOrder: z.array(idInput).max(20).default([]),
}).strict();
export const inferenceIdInput = idInput;

// Names that are never a public service: loopback and private-use names.
const privateSuffixes = ['localhost', 'local', 'internal', 'home.arpa'];

// The origins of synthetic services, named for tests and recipes on this machine; none in production.
function testOrigins() {
  if (process.env.NODE_ENV === 'production') return new Set<string>();
  return new Set((process.env.GAIA_INFERENCE_TEST_ORIGINS ?? '').split(',').map(origin => origin.trim()).filter(Boolean));
}

// The declared endpoint of a connection, as it is stored: its origin and its base path, without a trailing
// slash. Null when the address is not a public HTTPS endpoint (or an origin the tests allow).
export function declaredEndpoint(input: string) {
  const url = URL.parse(input);
  if (!url) return null;
  if (url.username || url.password || url.search || url.hash) return null;
  if (!testOrigins().has(url.origin)) {
    if (url.protocol !== 'https:') return null;
    if (url.port && url.port !== '443') return null;
    const host = url.hostname.toLowerCase();
    // An IP literal (v4 or v6), a single-label name or a private-use name is not a public service.
    const publicName = !host.startsWith('[') && !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) && host.includes('.') &&
      /^[a-z]{2,}$/.test(host.slice(host.lastIndexOf('.') + 1)) && !privateSuffixes.includes(host.slice(host.lastIndexOf('.') + 1));
    if (!publicName) return null;
  }
  const path = url.pathname.replace(/\/+$/, '');
  return `${url.origin}${path === '/' ? '' : path}`;
}

// Whether an outbound target is the declared endpoint of the connection, or a path below it.
export function withinEndpoint(endpoint: string, target: string) {
  const declared = new URL(endpoint);
  const url = URL.parse(target);
  if (!url || url.username || url.password) return false;
  if (url.origin !== declared.origin) return false;
  const base = declared.pathname.replace(/\/+$/, '');
  return base === '' || url.pathname === base || url.pathname.startsWith(`${base}/`);
}

// The model a generic OpenAI-compatible service reports must be the exact model the route names: a service
// that answers with another identity is never silently accepted, and no suffix is stripped to make it fit.
export function reportedModelIs(route: { model: string }, reported: unknown) {
  return typeof reported === 'string' && reported === route.model;
}

// The one place a key of this instance is decrypted and sent: the destination must be the declared endpoint
// of the connection, and a redirect is never followed, since it would carry the key to another address.
export function sealRequest(endpoint: string, key: string, target: string, init: { method?: string; body?: string; headers?: Record<string, string>; signal?: AbortSignal } = {}): Promise<Response> {
  if (!withinEndpoint(endpoint, target)) {
    throw new InferenceError('Destination refusée : la clé n’est envoyée qu’à l’endpoint déclaré de la connexion.', 'destination_refused');
  }
  const headers = new Headers(init.headers);
  headers.set('authorization', `Bearer ${key}`);
  return fetch(target, {
    method: init.method ?? 'GET', body: init.body, headers, redirect: 'error', cache: 'no-store',
    signal: init.signal ?? AbortSignal.timeout(20_000),
  });
}

export function sealedHttpTransport(): InferenceTransport {
  return {
    send({ endpoint, key, target, method, body, headers, signal }) {
      return sealRequest(endpoint, key, target, { method, body, headers, signal });
    },
  };
}

// Completion tokens include reasoning tokens when the provider includes them in its usage.
// The debit is exact microcredits (1e-6 credit), never rounded per call (ticket #216).
export function weightedUsage(input: unknown, output: unknown, tariffs: { inputCreditsPerMillion?: number; outputCreditsPerMillion?: number }) {
  if (typeof input !== 'number' || typeof output !== 'number' || !Number.isSafeInteger(input) ||
    !Number.isSafeInteger(output) || input < 0 || output < 0) return 0;
  if (tariffs.inputCreditsPerMillion === undefined || tariffs.outputCreditsPerMillion === undefined) return 0;
  return tariffs.inputCreditsPerMillion * input + tariffs.outputCreditsPerMillion * output;
}

export interface InferenceStore {
  connections(): Promise<InferenceConnection[]>;
  connection(id: string): Promise<InferenceConnection | undefined>;
  // Write-only: the key is sealed before it reaches the database, and the applied state is returned
  // without it. The endpoint of a connection id never changes; a new key for the same endpoint is a
  // rotation of the same connection.
  pushConnection(id: string, value: unknown): Promise<InferenceConnection | 'invalid_request' | 'endpoint_immutable'>;
  disableConnection(id: string): Promise<(InferenceConnection & { aborted: number }) | 'not_found'>;
  routes(): Promise<InferenceRoute[]>;
  route(id: string): Promise<InferenceRoute | undefined>;
  pushRoute(id: string, value: unknown): Promise<InferenceRoute | 'invalid_request' | 'connection_not_found' | 'name_conflict' | 'revision_conflict'>;
  // The conversational settings of the chat assignments, and their applied state after a push. Only chat
  // assignments are named: the default and the reserves never point at another usage.
  chatSettings(): Promise<ChatCatalogueSettings>;
  pushChatSettings(value: unknown): Promise<ChatCatalogueSettings | 'invalid_request'>;
  chatModels(): Promise<{ models: ChatModelOption[] }>;
  // Check credits, select route/fallback candidates, and plan the conversation context without unsealing keys.
  admitChatTurn(input: AdmitChatTurnInput): Promise<AdmitChatTurnResult>;
  // The only way a key leaves this instance, to the declared endpoint of its connection.
  send(routeId: string, target: string, init?: { method?: string; body?: string; headers?: Record<string, string>; signal?: AbortSignal }): Promise<Response>;
  executeStep(options: ExecuteStepOptions): Promise<ExecuteStepResult>;
  createStepModel(options: CreateStepModelOptions): StepModelHandle;
}

export function inferenceStore(
  database: Kysely<TenantDatabase>,
  instanceSecret: string,
  options: { credits?: CreditsStore; transport?: InferenceTransport } = {},
): InferenceStore {
  const transport = options.transport ?? sealedHttpTransport();
  const credits = options.credits;
  if (instanceSecret.length < 32) throw new Error('Le secret de l’instance doit compter au moins 32 caractères.');
  // The encryption key of this instance, derived from a secret the supplier console does not hold.
  const key = createHash('sha256').update(`gaia-inference-connection\0${instanceSecret}`).digest();

  function seal(connectionId: string, secret: string) {
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, nonce).setAAD(Buffer.from(`inference-connection:${connectionId}`));
    const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
    return Buffer.concat([nonce, cipher.getAuthTag(), encrypted]);
  }

  // The key of a connection, for the one request that sends it; it is never kept, returned nor logged.
  function unseal(connectionId: string, blob: Buffer) {
    const decipher = createDecipheriv('aes-256-gcm', key, blob.subarray(0, 12))
      .setAAD(Buffer.from(`inference-connection:${connectionId}`)).setAuthTag(blob.subarray(12, 28));
    return Buffer.concat([decipher.update(blob.subarray(28)), decipher.final()]).toString('utf8');
  }

  const connectionColumns = sql`id, label, endpoint, disabled_at, created_at, updated_at`;
  const routeColumns = sql`id, connection_id, model, usage, name, input_credits_per_million, output_credits_per_million, context_window, max_output_tokens, revision, approved_by, approved_at, created_at, updated_at`;
  type ConnectionRow = { id: string; label: string; endpoint: string; disabled_at: Date | null; created_at: Date; updated_at: Date };
  type RouteRow = { id: string; connection_id: string; model: string; usage: InferenceUsage; name: string; input_credits_per_million: number; output_credits_per_million: number; context_window: number | null; max_output_tokens: number | null; revision: string; approved_by: string | null; approved_at: Date | null; created_at: Date; updated_at: Date };
  const connection = (row: ConnectionRow): InferenceConnection =>
    ({ id: row.id, label: row.label, endpoint: row.endpoint, ...(row.disabled_at ? { disabledAt: row.disabled_at.toISOString() } : {}), createdAt: row.created_at.toISOString(), updatedAt: row.updated_at.toISOString() });
  const route = (row: RouteRow): InferenceRoute =>
    ({
      id: row.id, connectionId: row.connection_id, model: row.model, usage: row.usage, name: row.name,
      inputCreditsPerMillion: row.input_credits_per_million, outputCreditsPerMillion: row.output_credits_per_million,
      ...(row.context_window !== null ? { contextWindow: row.context_window } : {}),
      ...(row.max_output_tokens !== null ? { maxOutputTokens: row.max_output_tokens } : {}),
      revision: row.revision,
      ...(row.approved_by ? { approvedBy: row.approved_by } : {}),
      ...(row.approved_at ? { approvedAt: row.approved_at.toISOString() } : {}),
      createdAt: row.created_at.toISOString(), updatedAt: row.updated_at.toISOString(),
    });
  // Internal route record keeping the encrypted secret sealed until transport.send() is called.
  type SealedRoute = { metadata: RouteMetadata; secret: Buffer };

  function unsealOrThrow(connectionId: string, secret: Buffer): string {
    try {
      return unseal(connectionId, secret);
    } catch {
      throw new InferenceError('La clé de cette connexion est illisible. Vérifiez le secret de l’instance.', 'key_unreadable');
    }
  }

  async function readSealedRoute(routeId: string): Promise<SealedRoute> {
    const rows = await sql<RouteRow & { label: string; endpoint: string; disabled_at: Date | null; secret: Buffer }>`
      select route.id, route.connection_id, route.model, route.usage, route.name, route.input_credits_per_million, route.output_credits_per_million,
        route.context_window, route.max_output_tokens, connection.label, connection.endpoint, connection.disabled_at, connection.secret
      from gaia_inference_route route join gaia_inference_connection connection on connection.id = route.connection_id
      where route.id = ${routeId}`.execute(database);
    const row = rows.rows[0];
    if (!row) throw new InferenceError('Cette route IA est introuvable.', 'not_found');
    if (row.disabled_at) throw new InferenceError('Cette connexion d’inférence est désactivée.', 'connection_disabled');
    return {
      metadata: {
        id: row.id,
        connectionId: row.connection_id,
        connectionLabel: row.label,
        endpoint: row.endpoint,
        model: row.model,
        usage: row.usage,
        name: row.name,
        inputCreditsPerMillion: row.input_credits_per_million,
        outputCreditsPerMillion: row.output_credits_per_million,
        ...(row.context_window !== null ? { contextWindow: row.context_window } : {}),
        ...(row.max_output_tokens !== null ? { maxOutputTokens: row.max_output_tokens } : {}),
      },
      secret: row.secret,
    };
  }

  async function selectChatRoute(id?: string): Promise<InferenceRoute | undefined> {
    const stored = await storedChatRoutes();
    if (!stored.length) return undefined;
    const settings = await readChatSettings();
    return id === undefined
      ? stored.find(candidate => candidate.id === settings.defaultRouteId) ?? stored[0]
      : stored.find(candidate => candidate.id === id);
  }

  async function knownPreference(id?: string): Promise<{ id: string; routeId: string } | undefined> {
    if (!id) return undefined;
    const nonChat = await sql<{ id: string }>`select id from gaia_inference_route where id = ${id} and usage in ('condensation', 'memory')`.execute(database);
    if (nonChat.rows.length) return undefined;
    const attempted = await sql<{ id: string }>`select trace->>'id' as id from gaia_chat.model_attempt where trace->>'id' = ${id} limit 1`.execute(database);
    return attempted.rows[0] ? { id, routeId: id } : undefined;
  }

  async function fallbackRoutes(excludedRouteIds: string | string[]): Promise<InferenceRoute[]> {
    const excluded = new Set(Array.isArray(excludedRouteIds) ? excludedRouteIds : [excludedRouteIds]);
    const stored = await storedChatRoutes();
    if (!stored.length) return [];
    const settings = await readChatSettings();
    const eligible: InferenceRoute[] = [];
    for (const id of settings.fallbackOrder) {
      const assignment = stored.find(candidate => candidate.id === id);
      if (assignment && !excluded.has(assignment.id)) eligible.push(assignment);
    }
    return eligible;
  }
  type ActiveCall = { controller: AbortController; onDisable?: () => void };
  const activeRequests = new Map<string, Set<ActiveCall>>();

  function registerActiveCall(connectionId: string, entry: ActiveCall) {
    let active = activeRequests.get(connectionId);
    if (!active) { active = new Set(); activeRequests.set(connectionId, active); }
    active.add(entry);
    return () => {
      active.delete(entry);
      if (!active.size) activeRequests.delete(connectionId);
    };
  }

  async function storedChatRoutes(): Promise<InferenceRoute[]> {
    const rows = await sql<RouteRow>`select ${routeColumns} from gaia_inference_route where usage = 'chat' and name <> '' order by created_at, id`.execute(database);
    return rows.rows.map(route);
  }

  async function storedSingletonRoute(usage: 'condensation' | 'memory'): Promise<InferenceRoute | undefined> {
    const rows = await sql<RouteRow>`select ${routeColumns} from gaia_inference_route where usage = ${usage}`.execute(database);
    return rows.rows[0] ? route(rows.rows[0]) : undefined;
  }

  async function readChatSettings(): Promise<ChatCatalogueSettings> {
    const rows = await sql<{ settings: ChatCatalogueSettings }>`select settings from gaia_chat_catalogue where singleton`.execute(database);
    return rows.rows[0]?.settings ?? { descriptions: {}, fallbackOrder: [] };
  }

  // Private, content-free attempt record; even a cancelled or failed call has an immutable route/tariff snapshot.
  async function recordModelAttempt(eventId: string, trace: ModelTrace & { usage?: InferenceUsage }) {
    await sql`insert into gaia_chat.model_attempt (id, trace) values (${eventId}::uuid, ${JSON.stringify(trace)}::jsonb)`.execute(database);
  }

  async function recordModelReceipt(eventId: string, receipt: { generationId?: string; reportedModel?: string }) {
    await sql`update gaia_chat.model_attempt set generation_id = ${receipt.generationId ?? null}, reported_model = ${receipt.reportedModel ?? null} where id = ${eventId}::uuid`.execute(database);
  }


  async function executeStep(stepOptions: ExecuteStepOptions): Promise<ExecuteStepResult> {
    if (!credits) throw new Error('creditsStore is required for executeStep');
    const excluded = new Set(stepOptions.excludedRouteIds ?? []);
    const hasTools = Array.isArray(stepOptions.body.tools) && stepOptions.body.tools.length > 0;
    const hasToolMessages = Array.isArray(stepOptions.body.messages) &&
      stepOptions.body.messages.some(message => typeof message === 'object' && message !== null && (message as { role?: unknown }).role === 'tool');
    const canFallback = stepOptions.usage === 'chat' && !hasTools && !hasToolMessages;
    const candidates: Array<{ route: InferenceRoute; fallback: boolean }> = [];

    if (stepOptions.usage === 'condensation' || stepOptions.usage === 'memory') {
      const singleton = await storedSingletonRoute(stepOptions.usage);
      if (!singleton || (stepOptions.routeId && singleton.id !== stepOptions.routeId) || excluded.has(singleton.id)) {
        throw new InferenceError('Cette route IA est introuvable.', 'not_found');
      }
      candidates.push({ route: singleton, fallback: false });
    } else {
      const stored = await storedChatRoutes();
      const settings = await readChatSettings();
      if (stepOptions.startFromFallback) {
        for (const id of settings.fallbackOrder) {
          const candidate = stored.find(item => item.id === id);
          if (candidate && !excluded.has(candidate.id)) candidates.push({ route: candidate, fallback: true });
        }
        if (!candidates.length) throw new InferenceError('Aucune route IA de secours disponible.', 'unavailable');
      } else {
        const primary = stepOptions.routeId
          ? stored.find(item => item.id === stepOptions.routeId)
          : (stored.find(item => item.id === settings.defaultRouteId) ?? stored[0]);
        if (!primary || excluded.has(primary.id)) {
          throw new InferenceError('Cette route IA est introuvable.', 'not_found');
        }
        candidates.push({ route: primary, fallback: Boolean(stepOptions.initialFallback) });
        if (canFallback) {
          for (const id of settings.fallbackOrder) {
            const candidate = stored.find(item => item.id === id);
            if (candidate && candidate.id !== primary.id && !excluded.has(candidate.id)) {
              candidates.push({ route: candidate, fallback: true });
            }
          }
        }
      }
    }

    const targetPath = stepOptions.path ?? '/chat/completions';
    const normalizedPath = targetPath.startsWith('/') ? targetPath : `/${targetPath}`;
    const isConnectionDisabled = (signal: AbortSignal) =>
      signal.aborted && signal.reason instanceof InferenceError && signal.reason.kind === 'connection_disabled';

    for (let index = 0; index < candidates.length; index++) {
      const { route: candidate, fallback } = candidates[index];
      const hasMore = index < candidates.length - 1;
      if (stepOptions.signal?.aborted) throw stepOptions.signal.reason;

      let sealed: SealedRoute;
      try {
        sealed = await readSealedRoute(candidate.id);
      } catch (error) {
        if (error instanceof InferenceError && (error.kind === 'not_found' || error.kind === 'connection_disabled')) {
          if ((fallback || stepOptions.startFromFallback) && hasMore) continue;
        }
        throw error;
      }
      const routeMeta = sealed.metadata;

      const outgoingBody = stepOptions.buildBody
        ? stepOptions.buildBody(routeMeta, fallback)
        : { ...stepOptions.body, model: routeMeta.model };
      const encodedBody = JSON.stringify(outgoingBody);
      const routeBudget = resolveContextBudget({
        contextWindow: routeMeta.contextWindow,
        maxOutputTokens: routeMeta.maxOutputTokens,
      });
      const requiredTokens = Array.isArray(outgoingBody.messages)
        ? estimateOpenAIMessagesTokens(outgoingBody.messages)
        : estimateTextTokens(encodedBody);
      if (routeBudget.inputBudget <= 0 || requiredTokens > routeBudget.inputBudget) {
        if (canFallback && !fallback && hasMore) continue;
        throw new InferenceError('Le contexte dépasse la capacité de la route autorisée.', 'context_incompatible');
      }

      const creditStep = await credits.startStep(stepOptions.userId);
      if (!creditStep) {
        throw new InferenceError('Crédits IA épuisés.', 'credits_exhausted');
      }

      const eventId = randomUUID();
      const trace = routeTrace(routeMeta);
      await recordModelAttempt(eventId, { ...trace, usage: stepOptions.usage });
      await stepOptions.onAttempt?.({ eventId, trace, route: routeMeta, fallback, cycleId: creditStep.cycleId });
      if (stepOptions.signal?.aborted) throw stepOptions.signal.reason;

      const target = `${routeMeta.endpoint}${normalizedPath}`;
      if (!withinEndpoint(routeMeta.endpoint, target)) {
        throw new InferenceError('Destination refusée : la clé n’est envoyée qu’à l’endpoint déclaré de la connexion.', 'destination_refused');
      }

      const callController = new AbortController();
      const unregister = registerActiveCall(routeMeta.connectionId, { controller: callController, onDisable: stepOptions.onDisable });
      const signal = stepOptions.signal ? AbortSignal.any([callController.signal, stepOptions.signal]) : callController.signal;

      const apiKey = unsealOrThrow(routeMeta.connectionId, sealed.secret);
      let response: Response;
      try {
        response = await transport.send({
          endpoint: routeMeta.endpoint,
          key: apiKey,
          target,
          method: 'POST',
          headers: { 'content-type': 'application/json', ...stepOptions.headers },
          body: encodedBody,
          signal,
        });
      } catch (error) {
        unregister();
        if (isConnectionDisabled(callController.signal)) throw callController.signal.reason;
        if (stepOptions.signal?.aborted) throw error;
        if (canFallback && hasMore) continue;
        throw error;
      }

      if (stepOptions.usage === 'chat' && response.status === 404 && response.headers.get('content-type')?.includes('application/json')) {
        const errorBody = await response.clone().json().catch(() => undefined);
        const certifiedRefusal = errorBody?.error?.code === 404 &&
          errorBody.error.message === `No endpoints found for ${routeMeta.model}.` &&
          Object.keys(errorBody).every(k => k === 'error' || k === 'user_id') &&
          Object.keys(errorBody.error).every(k => k === 'code' || k === 'message');
        if (certifiedRefusal) {
          unregister();
          await response.body?.cancel().catch(() => {});
          if (canFallback && !fallback && !stepOptions.signal?.aborted && !callController.signal.aborted && hasMore) continue;
          throw new InferenceError('Aucune route IA disponible pour ce modèle.', 'unavailable');
        }
      }

      if (canFallback && (response.status === 429 || response.status >= 500) &&
        !stepOptions.signal?.aborted && !callController.signal.aborted && hasMore) {
        unregister();
        await response.body?.cancel().catch(() => {});
        continue;
      }

      if (!response.ok || !response.body) {
        unregister();
        const settlement: StepSettlement = {
          eventId, route: routeMeta, trace, fallback, cycleId: creditStep.cycleId,
          weightedMicrocredits: 0, charged: 0, exhausted: false, substituted: false,
          aborted: false, connectionDisabled: false, technicalFailure: true,
        };
        stepOptions.onSettled?.(settlement);
        return { eventId, route: routeMeta, trace, fallback, cycleId: creditStep.cycleId, response, settled: Promise.resolve(settlement) };
      }

      const billedModelName = routeMeta.name.trim() || routeMeta.model;

      if (!response.headers.get('content-type')?.includes('text/event-stream')) {
        unregister();
        const event = await response.clone().json().catch(() => undefined);
        const generationId = typeof event?.id === 'string' ? event.id : undefined;
        const reportedModel = typeof event?.model === 'string' ? event.model : undefined;
        await recordModelReceipt(eventId, { generationId, reportedModel }).catch(() => {});
        if (!reportedModelIs(routeMeta, event?.model)) {
          throw new InferenceError('Le service IA a retourné un modèle non approuvé.', 'model_substituted');
        }
        const weightedMicrocredits = weightedUsage(event?.usage?.prompt_tokens, event?.usage?.completion_tokens, routeMeta);
        const debit = weightedMicrocredits > 0
          ? await credits.recordUsage(creditStep, { id: eventId, model: billedModelName, weightedMicrocredits })
          : { charged: 0, exhausted: false };
        const settledTrace = routeTrace(routeMeta, generationId);
        const settlement: StepSettlement = {
          eventId, route: routeMeta, trace: settledTrace, fallback, cycleId: creditStep.cycleId,
          generationId, reportedModel, weightedMicrocredits, charged: debit.charged, exhausted: debit.exhausted,
          substituted: false, aborted: false, connectionDisabled: false, technicalFailure: false,
        };
        stepOptions.onSettled?.(settlement);
        return { eventId, route: routeMeta, trace: settledTrace, fallback, cycleId: creditStep.cycleId, response, settled: Promise.resolve(settlement) };
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let pending = '';
      let generationId: string | undefined;
      let reportedModel: string | undefined;
      let weightedMicrocredits = 0;
      let substituted = false;
      let finalized = false;
      let resolveSettled!: (value: StepSettlement) => void;
      const settled = new Promise<StepSettlement>(resolvePromise => { resolveSettled = resolvePromise; });

      const parseLine = (line: string) => {
        if (!line.startsWith('data:')) return;
        let event: any;
        try { event = JSON.parse(line.slice(5)); } catch { return; }
        if (typeof event?.id === 'string') generationId ??= event.id;
        if (typeof event?.model === 'string') {
          reportedModel = event.model;
          if (!reportedModelIs(routeMeta, event.model)) {
            substituted = true;
            return;
          }
        }
        if (event?.usage) {
          weightedMicrocredits = weightedUsage(event.usage.prompt_tokens, event.usage.completion_tokens, routeMeta);
        }
      };

      const finalize = async (outcome: { completed: boolean; aborted: boolean; technicalFailure: boolean }) => {
        if (finalized) return;
        finalized = true;
        unregister();
        signal.removeEventListener('abort', onAbortSignal);
        const connectionDisabled = isConnectionDisabled(callController.signal);
        const aborted = outcome.aborted || connectionDisabled || Boolean(stepOptions.signal?.aborted);
        if (generationId || reportedModel) {
          await recordModelReceipt(eventId, { generationId, reportedModel }).catch(() => {});
        }
        let charged = 0;
        let exhausted = false;
        const shouldCharge = !substituted && weightedMicrocredits > 0 &&
          (outcome.completed || (aborted && !outcome.technicalFailure));
        if (shouldCharge) {
          const debit = await credits.recordUsage(creditStep, {
            id: eventId,
            model: billedModelName,
            weightedMicrocredits,
          });
          charged = debit.charged;
          exhausted = debit.exhausted;
        }
        const settlement: StepSettlement = {
          eventId,
          route: routeMeta,
          trace: routeTrace(routeMeta, generationId),
          fallback,
          cycleId: creditStep.cycleId,
          generationId,
          reportedModel,
          weightedMicrocredits,
          charged,
          exhausted,
          substituted,
          aborted,
          connectionDisabled,
          technicalFailure: outcome.technicalFailure,
        };
        stepOptions.onSettled?.(settlement);
        resolveSettled(settlement);
      };

      const onAbortSignal = () => {
        void reader.cancel(signal.reason).catch(() => {});
      };
      signal.addEventListener('abort', onAbortSignal, { once: true });

      const wrappedStream = new ReadableStream<Uint8Array>({
        async pull(output) {
          try {
            const { value, done } = await reader.read();
            if (done) {
              pending += decoder.decode();
              if (pending.trim()) parseLine(pending);
              if (substituted) {
                await finalize({ completed: false, aborted: false, technicalFailure: false });
                output.error(new InferenceError('Le service IA a retourné un modèle non approuvé.', 'model_substituted'));
                return;
              }
              await finalize({ completed: true, aborted: false, technicalFailure: false });
              output.close();
              return;
            }
            pending += decoder.decode(value, { stream: true });
            const lines = pending.split('\n');
            pending = lines.pop() ?? '';
            for (const line of lines) {
              parseLine(line);
              if (substituted) break;
            }
            if (substituted) {
              await reader.cancel().catch(() => {});
              await finalize({ completed: false, aborted: false, technicalFailure: false });
              output.error(new InferenceError('Le service IA a retourné un modèle non approuvé.', 'model_substituted'));
              return;
            }
            output.enqueue(value);
          } catch (error) {
            const aborted = Boolean(stepOptions.signal?.aborted || callController.signal.aborted);
            await finalize({ completed: false, aborted, technicalFailure: !aborted });
            output.error(error);
          }
        },
        async cancel(reason) {
          await reader.cancel(reason).catch(() => {});
          await finalize({ completed: false, aborted: !substituted, technicalFailure: false });
        },
      });

      return {
        eventId,
        route: routeMeta,
        trace,
        fallback,
        cycleId: creditStep.cycleId,
        response: new Response(wrappedStream, {
          status: response.status,
          statusText: response.statusText,
          headers: response.headers,
        }),
        settled,
      };
    }

    throw new InferenceError('Aucune route IA disponible.', 'unavailable');
  }

  return {
    async connections(): Promise<InferenceConnection[]> {
      const rows = await sql<ConnectionRow>`select ${connectionColumns} from gaia_inference_connection order by created_at, id`.execute(database);
      return rows.rows.map(connection);
    },
    async connection(id: string): Promise<InferenceConnection | undefined> {
      const rows = await sql<ConnectionRow>`select ${connectionColumns} from gaia_inference_connection where id = ${id}`.execute(database);
      return rows.rows[0] ? connection(rows.rows[0]) : undefined;
    },
    async pushConnection(id: string, value: unknown): Promise<InferenceConnection | 'invalid_request' | 'endpoint_immutable'> {
      if (!idInput.safeParse(id).success) return 'invalid_request';
      const parsed = inferenceConnectionInput.safeParse(value);
      if (!parsed.success) return 'invalid_request';
      const endpoint = declaredEndpoint(parsed.data.endpoint);
      if (!endpoint) return 'invalid_request';
      const secret = seal(id, parsed.data.key);
      return database.transaction().execute(async transaction => {
        const existing = await sql<{ endpoint: string }>`select endpoint from gaia_inference_connection where id = ${id} for update`.execute(transaction);
        if (existing.rows[0] && existing.rows[0].endpoint !== endpoint) return 'endpoint_immutable' as const;
        const rows = await sql<ConnectionRow>`insert into gaia_inference_connection (id, label, endpoint, secret)
          values (${id}, ${parsed.data.label}, ${endpoint}, ${secret})
          on conflict (id) do update set label = excluded.label, secret = excluded.secret, updated_at = clock_timestamp()
          returning ${connectionColumns}`.execute(transaction);
        return connection(rows.rows[0]);
      });
    },
    async disableConnection(id: string): Promise<(InferenceConnection & { aborted: number }) | 'not_found'> {
      if (!idInput.safeParse(id).success) return 'not_found';
      const rows = await sql<ConnectionRow>`update gaia_inference_connection
        set disabled_at = coalesce(disabled_at, clock_timestamp()), updated_at = clock_timestamp()
        where id = ${id} returning ${connectionColumns}`.execute(database);
      if (!rows.rows[0]) return 'not_found';
      let aborted = 0;
      const active = activeRequests.get(id);
      if (active) {
        for (const entry of [...active]) {
          aborted++;
          try { entry.onDisable?.(); } catch { /* ignore caller abort hook error */ }
          entry.controller.abort(new InferenceError('Cette connexion d’inférence est désactivée.', 'connection_disabled'));
        }
      }
      return { ...connection(rows.rows[0]), aborted };
    },
    async routes(): Promise<InferenceRoute[]> {
      const rows = await sql<RouteRow>`select ${routeColumns} from gaia_inference_route order by created_at, id`.execute(database);
      return rows.rows.map(route);
    },
    async route(id: string): Promise<InferenceRoute | undefined> {
      const rows = await sql<RouteRow>`select ${routeColumns} from gaia_inference_route where id = ${id}`.execute(database);
      return rows.rows[0] ? route(rows.rows[0]) : undefined;
    },
    async pushRoute(id: string, value: unknown): Promise<InferenceRoute | 'invalid_request' | 'connection_not_found' | 'name_conflict' | 'revision_conflict'> {
      if (!idInput.safeParse(id).success) return 'invalid_request';
      const parsed = inferenceRouteInput.safeParse(value);
      if (!parsed.success) return 'invalid_request';
      return database.transaction().execute(async transaction => {
        // Serialize with the conversational settings so a name clash check and a settings push never race.
        await sql`select pg_advisory_xact_lock(452193371749548323::bigint)`.execute(transaction);
        const connection = await sql<{ id: string }>`select id from gaia_inference_connection where id = ${parsed.data.connectionId}`.execute(transaction);
        if (!connection.rows.length) return 'connection_not_found' as const;
        if (parsed.data.expectedRevision !== undefined) {
          const existing = singletonUsages.includes(parsed.data.usage)
            ? await sql<{ revision: string }>`select revision from gaia_inference_route where usage = ${parsed.data.usage} for update`.execute(transaction)
            : await sql<{ revision: string }>`select revision from gaia_inference_route where id = ${id} for update`.execute(transaction);
          if (!existing.rows.length || existing.rows[0].revision !== parsed.data.expectedRevision) {
            return 'revision_conflict' as const;
          }
        }
        // Chat names are distinct within the espace (ticket #213), whatever the case. The same
        // pre-registered model may serve several assignments: only the name must differ, never the model.
        if (parsed.data.usage === 'chat' && parsed.data.name !== '') {
          const clash = await sql<{ id: string }>`select id from gaia_inference_route
            where usage = 'chat' and id <> ${id} and lower(name) = lower(${parsed.data.name})`.execute(transaction);
          if (clash.rows.length) return 'name_conflict' as const;
        }
        // A singleton usage keeps at most one active assignment: pushing a route replaces the active slot
        // cleanly. The partial unique index below refuses a second active row whatever writes to the table.
        if (singletonUsages.includes(parsed.data.usage)) {
          await sql`delete from gaia_inference_route where usage = ${parsed.data.usage} and id <> ${id}`.execute(transaction);
        }
        const nextRevision = randomUUID();
        const approvedBy = parsed.data.approve === true ? (parsed.data.approvedBy ?? null) : null;
        const approvedAt = parsed.data.approve === true ? new Date() : null;
        const contextWindow = parsed.data.contextWindow ?? null;
        const maxOutputTokens = parsed.data.maxOutputTokens ?? null;
        const rows = await sql<RouteRow>`insert into gaia_inference_route (id, connection_id, model, usage, name, input_credits_per_million, output_credits_per_million, context_window, max_output_tokens, revision, approved_by, approved_at)
          values (${id}, ${parsed.data.connectionId}, ${parsed.data.model}, ${parsed.data.usage}, ${parsed.data.name}, ${parsed.data.inputCreditsPerMillion}, ${parsed.data.outputCreditsPerMillion}, ${contextWindow}, ${maxOutputTokens}, ${nextRevision}, ${approvedBy}, ${approvedAt})
          on conflict (id) do update set connection_id = excluded.connection_id, model = excluded.model, usage = excluded.usage, name = excluded.name,
            input_credits_per_million = excluded.input_credits_per_million, output_credits_per_million = excluded.output_credits_per_million,
            context_window = excluded.context_window, max_output_tokens = excluded.max_output_tokens,
            revision = excluded.revision, approved_by = excluded.approved_by, approved_at = excluded.approved_at, updated_at = clock_timestamp()
          returning ${routeColumns}`.execute(transaction);
        return route(rows.rows[0]);
      });
    },
    chatSettings: readChatSettings,
    async pushChatSettings(value: unknown): Promise<ChatCatalogueSettings | 'invalid_request'> {
      const parsed = chatCatalogueInput.safeParse(value);
      if (!parsed.success) return 'invalid_request';
      const { descriptions, defaultRouteId, fallbackOrder } = parsed.data;
      return database.transaction().execute(async transaction => {
        // Serialize with route pushes so a setting never names an assignment that is being renamed away.
        await sql`select pg_advisory_xact_lock(452193371749548323::bigint)`.execute(transaction);
        const rows = await sql<{ id: string }>`select id from gaia_inference_route where usage = 'chat'`.execute(transaction);
        const ids = new Set(rows.rows.map(row => row.id));
        if (Object.keys(descriptions).some(id => !ids.has(id)) ||
          defaultRouteId !== undefined && !ids.has(defaultRouteId) ||
          new Set(fallbackOrder).size !== fallbackOrder.length || fallbackOrder.some(id => !ids.has(id))) return 'invalid_request' as const;
        const settings: ChatCatalogueSettings = { descriptions, ...(defaultRouteId !== undefined ? { defaultRouteId } : {}), fallbackOrder };
        await sql`insert into gaia_chat_catalogue (singleton, settings) values (true, ${JSON.stringify(settings)}::jsonb)
          on conflict (singleton) do update set settings = excluded.settings`.execute(transaction);
        return settings;
      });
    },
    async chatModels(): Promise<{ models: ChatModelOption[] }> {
      const stored = await storedChatRoutes();
      const settings = await readChatSettings();
      const defaultAssignment = stored.find(assignment => assignment.id === settings.defaultRouteId) ?? stored[0];
      return { models: stored.map(assignment => ({
        id: assignment.id,
        name: assignment.name,
        description: settings.descriptions[assignment.id] ?? '',
        default: assignment.id === defaultAssignment?.id,
        relativeCost: `${writtenNumber(assignment.inputCreditsPerMillion)} / ${writtenNumber(assignment.outputCreditsPerMillion)}`,
        costUnit: 'million',
      })) };
    },
    async admitChatTurn(input: AdmitChatTurnInput): Promise<AdmitChatTurnResult> {
      if (!credits) throw new Error('creditsStore is required for admitChatTurn');
      const step = await credits.startStep(input.userId);
      if (!step) return { ok: false, status: 'limited', resetPreference: false };
      const selectedRoute = await selectChatRoute(input.requestedModel);
      const preference = selectedRoute
        ? { id: selectedRoute.id, routeId: selectedRoute.id }
        : await knownPreference(input.requestedModel);
      const condensationRoute = await storedSingletonRoute('condensation');
      const condensationLimits = condensationRoute
        ? { contextWindow: condensationRoute.contextWindow, maxOutputTokens: condensationRoute.maxOutputTokens }
        : undefined;

      type PlannedAdmission = Extract<PlanConversationContextResult, { ok: true }>;
      type CandidateEval =
        | { kind: 'ok'; route: RouteMetadata; auxiliary: RouteMetadata | undefined; plan: PlannedAdmission }
        | { kind: 'unavailable' }
        | { kind: 'context_incompatible' };

      const evaluateCandidate = async (candidate: InferenceRoute): Promise<CandidateEval> => {
        let meta: RouteMetadata;
        try {
          meta = (await readSealedRoute(candidate.id)).metadata;
        } catch (error) {
          if (error instanceof InferenceError && (error.kind === 'connection_disabled' || error.kind === 'not_found')) {
            return { kind: 'unavailable' };
          }
          throw error;
        }
        const plan = planConversationContext({
          systemInstructions: input.systemInstructions,
          currentRequest: input.currentRequest,
          checkpoint: input.checkpoint,
          history: input.history,
          chatLimits: { contextWindow: meta.contextWindow, maxOutputTokens: meta.maxOutputTokens },
          condensationLimits,
        });
        if (!plan.ok) return { kind: 'context_incompatible' };
        let auxiliary: RouteMetadata | undefined;
        if (plan.condensation.needed && condensationRoute) {
          try {
            auxiliary = (await readSealedRoute(condensationRoute.id)).metadata;
          } catch (error) {
            if (error instanceof InferenceError && (error.kind === 'connection_disabled' || error.kind === 'not_found')) {
              return { kind: 'unavailable' };
            }
            throw error;
          }
        }
        return { kind: 'ok', route: meta, auxiliary, plan };
      };

      let sawContextIncompatible = false;
      if (selectedRoute) {
        const result = await evaluateCandidate(selectedRoute);
        if (result.kind === 'ok') {
          return {
            ok: true,
            admission: {
              primary: result.route,
              knownPreference: preference,
              route: result.route,
              auxiliary: result.auxiliary,
              plan: result.plan,
            },
          };
        }
        if (result.kind === 'unavailable') return { ok: false, status: 'unavailable', resetPreference: false };
        sawContextIncompatible = true;
      }

      const excludeId = selectedRoute?.id ?? preference?.routeId;
      if (excludeId && (sawContextIncompatible || preference)) {
        const candidates = await fallbackRoutes(excludeId);
        for (const candidate of candidates) {
          const result = await evaluateCandidate(candidate);
          if (result.kind === 'unavailable') continue;
          if (result.kind === 'context_incompatible') {
            sawContextIncompatible = true;
            continue;
          }
          return {
            ok: true,
            admission: {
              primary: undefined,
              knownPreference: preference,
              route: result.route,
              auxiliary: result.auxiliary,
              plan: result.plan,
            },
          };
        }
      }

      return {
        ok: false,
        status: sawContextIncompatible ? 'context_incompatible' : 'unavailable',
        resetPreference: true,
      };
    },
    async send(routeId: string, target: string, init: { method?: string; body?: string; headers?: Record<string, string>; signal?: AbortSignal } = {}): Promise<Response> {
      const sealed = await readSealedRoute(routeId);
      const routeMeta = sealed.metadata;
      if (!withinEndpoint(routeMeta.endpoint, target)) {
        throw new InferenceError('Destination refusée : la clé n’est envoyée qu’à l’endpoint déclaré de la connexion.', 'destination_refused');
      }
      const controller = new AbortController();
      const unregister = registerActiveCall(routeMeta.connectionId, { controller });
      const signal = init.signal ? AbortSignal.any([controller.signal, init.signal]) : controller.signal;
      const apiKey = unsealOrThrow(routeMeta.connectionId, sealed.secret);
      try {
        return await transport.send({ endpoint: routeMeta.endpoint, key: apiKey, target, ...init, signal });
      } finally {
        unregister();
      }
    },
    executeStep,
    createStepModel(binding: CreateStepModelOptions): StepModelHandle {
      let blocked = false;
      let blockedError: InferenceError | undefined;
      let attempted = false;
      let activeAttempt: StepAttempt | undefined;
      let lastError: InferenceError | undefined;
      let lastSettlement: StepSettlement | undefined;
      const settlements: Promise<StepSettlement>[] = [];

      const model = createOpenAICompatible({
        name: binding.name,
        baseURL: 'https://inference.invalid/v1',
        includeUsage: true,
        transformRequestBody: (body) => ({ ...body, temperature: 0, seed: 42 }),
        fetch: async (_input, init) => {
          if (blocked) {
            if (blockedError) {
              lastError = blockedError;
              throw blockedError;
            }
            throw new Error('Inference is not authorized for another attempt');
          }
          const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
          const signal = init?.signal ? AbortSignal.any([binding.signal, init.signal]) : binding.signal;
          attempted = true;
          try {
            const execution = await executeStep({
              userId: binding.userId,
              usage: binding.usage,
              routeId: binding.routeId,
              ...(binding.initialFallback !== undefined ? { initialFallback: binding.initialFallback } : {}),
              body,
              buildBody: (meta) => ({
                ...body,
                model: meta.model,
                max_tokens: resolveContextBudget(meta).maxOutputTokens,
              }),
              signal,
              onAttempt: async (attempt) => {
                activeAttempt = attempt;
                await binding.onAttempt?.(attempt);
              },
              onDisable: binding.onDisable,
              onSettled: (settlement) => {
                lastSettlement = settlement;
                if (
                  binding.blockAfterAnySettlement ||
                  settlement.technicalFailure ||
                  settlement.substituted ||
                  settlement.exhausted ||
                  settlement.aborted
                ) {
                  blocked = true;
                  if (settlement.exhausted) {
                    blockedError = new InferenceError('Crédits IA épuisés.', 'credits_exhausted');
                  } else if (settlement.substituted) {
                    blockedError = new InferenceError('Le service IA a retourné un modèle non approuvé.', 'model_substituted');
                  } else if (settlement.connectionDisabled) {
                    blockedError = new InferenceError('Cette connexion d’inférence est désactivée.', 'connection_disabled');
                  }
                }
                binding.onSettled?.(settlement);
              },
            });
            settlements.push(execution.settled);
            return execution.response;
          } catch (error) {
            blocked = true;
            if (error instanceof InferenceError) {
              blockedError = error;
              lastError = error;
            }
            throw error;
          }
        },
      }).chatModel('configured-at-runtime');

      return {
        model,
        get attempted() { return attempted; },
        get activeAttempt() { return activeAttempt; },
        get lastError() { return lastError; },
        get lastSettlement() { return lastSettlement; },
        async waitForSettlements() {
          if (!settlements.length) return [];
          const resolved = await Promise.all(settlements);
          lastSettlement = resolved.at(-1);
          return resolved;
        },
      };
    },
  };
}

export async function migrateModelAttempts(database: Kysely<TenantDatabase>) {
  // A public-only restore omits gaia_chat; verify presence before adding columns.
  const { rows } = await sql<{ missing: boolean }>`
    select to_regclass('gaia_chat.model_attempt') is null as missing`.execute(database);
  if (rows[0].missing) {
    await sql`create schema if not exists gaia_chat`.execute(database);
    await sql`create table if not exists gaia_chat.model_attempt (id uuid primary key, trace jsonb not null, generation_id text, occurred_at timestamptz not null default clock_timestamp())`.execute(database);
  }
  await sql`alter table gaia_chat.model_attempt add column if not exists reported_model text`.execute(database);
}

export async function migrateInferenceConnections(transaction: Transaction<TenantDatabase>) {
  // Named migrations are independent of the historical integer sequence and of one another.
  await sql`create table if not exists gaia_schema_feature_migration (name text primary key)`.execute(transaction);
  const installed = await sql`insert into gaia_schema_feature_migration (name)
    values ('inference-connections') on conflict do nothing returning name`.execute(transaction);
  if (!installed.rows.length) return;
  await sql`create table if not exists gaia_inference_connection (
    id text primary key,
    label text not null,
    endpoint text not null,
    secret bytea not null,
    created_at timestamptz not null default clock_timestamp(),
    updated_at timestamptz not null default clock_timestamp()
  )`.execute(transaction);
  await sql`create table if not exists gaia_inference_route (
    id text primary key,
    connection_id text not null references gaia_inference_connection (id),
    model text not null,
    usage text not null default 'chat',
    name text not null default '',
    input_credits_per_million integer not null default 0,
    output_credits_per_million integer not null default 0,
    created_at timestamptz not null default clock_timestamp(),
    updated_at timestamptz not null default clock_timestamp()
  )`.execute(transaction);
  // The endpoint of a connection never changes, whatever writes to the instance.
  await sql`create or replace function gaia_inference_connection_endpoint_immutable() returns trigger language plpgsql as $$
    begin
      if new.endpoint <> old.endpoint then
        raise exception 'L’endpoint d’une connexion d’inférence est immuable.';
      end if;
      return new;
    end;
  $$`.execute(transaction);
  await sql`create or replace trigger gaia_inference_connection_endpoint_immutable before update on gaia_inference_connection
    for each row execute function gaia_inference_connection_endpoint_immutable()`.execute(transaction);
}

// The assignment fields of an AI route (ticket #212): usage, local displayed name and two independent tariffs
// in AI credits per million tokens. Idempotent on instances where the routes table predates them.
export async function migrateInferenceAssignments(transaction: Transaction<TenantDatabase>) {
  await sql`create table if not exists gaia_schema_feature_migration (name text primary key)`.execute(transaction);
  const installed = await sql`insert into gaia_schema_feature_migration (name)
    values ('inference-assignments') on conflict do nothing returning name`.execute(transaction);
  if (!installed.rows.length) return;
  await sql`alter table gaia_inference_route
    add column if not exists usage text not null default 'chat',
    add column if not exists name text not null default '',
    add column if not exists input_credits_per_million integer not null default 0 check (input_credits_per_million >= 0),
    add column if not exists output_credits_per_million integer not null default 0 check (output_credits_per_million >= 0)`.execute(transaction);
}

// The conversational settings of the chat assignments (ticket #213): descriptions, default and fallback
// order, stored by route id. Idempotent on instances where the assignments table predates them.
export async function migrateChatCatalogue(transaction: Transaction<TenantDatabase>) {
  await sql`create table if not exists gaia_schema_feature_migration (name text primary key)`.execute(transaction);
  const installed = await sql`insert into gaia_schema_feature_migration (name)
    values ('chat-catalogue') on conflict do nothing returning name`.execute(transaction);
  if (!installed.rows.length) return;
  await sql`create table if not exists gaia_chat_catalogue (
    singleton boolean primary key check (singleton),
    settings jsonb not null
  )`.execute(transaction);
}

// Singleton usages (ticket #214): condensation du contexte and mémoire persistante keep at most one active
// assignment per espace. The database itself refuses a second active row, and only the three known usages
// are storable. Idempotent on instances where the routes table predates them.
export async function migrateInferenceSingletonUsages(transaction: Transaction<TenantDatabase>) {
  await sql`create table if not exists gaia_schema_feature_migration (name text primary key)`.execute(transaction);
  const installed = await sql`insert into gaia_schema_feature_migration (name)
    values ('inference-singleton-usages') on conflict do nothing returning name`.execute(transaction);
  if (!installed.rows.length) return;
  await sql`create unique index if not exists gaia_inference_route_singleton_usage
    on gaia_inference_route (usage) where usage in ('condensation', 'memory')`.execute(transaction);
  await sql`alter table gaia_inference_route
    add constraint gaia_inference_route_usage_check check (usage in ('chat', 'condensation', 'memory'))`.execute(transaction);
}

// Assignment change approvals and optimistic concurrency (ticket #217).
export async function migrateInferenceRouteApprovals(transaction: Transaction<TenantDatabase>) {
  await sql`create table if not exists gaia_schema_feature_migration (name text primary key)`.execute(transaction);
  const installed = await sql`insert into gaia_schema_feature_migration (name)
    values ('inference-route-approvals') on conflict do nothing returning name`.execute(transaction);
  if (!installed.rows.length) return;
  await sql`alter table gaia_inference_route
    add column if not exists revision text not null default '',
    add column if not exists approved_by text,
    add column if not exists approved_at timestamptz`.execute(transaction);
  await sql`update gaia_inference_route set revision = gen_random_uuid()::text where revision = ''`.execute(transaction);
}

// Emergency disable state of an inference connection (ticket #218).
export async function migrateInferenceConnectionDisable(transaction: Transaction<TenantDatabase>) {
  await sql`create table if not exists gaia_schema_feature_migration (name text primary key)`.execute(transaction);
  const installed = await sql`insert into gaia_schema_feature_migration (name)
    values ('inference-connection-disable') on conflict do nothing returning name`.execute(transaction);
  if (!installed.rows.length) return;
  await sql`alter table gaia_inference_connection add column if not exists disabled_at timestamptz`.execute(transaction);
}

// Context window and max output tokens propagated from the pre-registered model (ticket #302).
export async function migrateInferenceRouteLimits(transaction: Transaction<TenantDatabase>) {
  await sql`create table if not exists gaia_schema_feature_migration (name text primary key)`.execute(transaction);
  const installed = await sql`insert into gaia_schema_feature_migration (name)
    values ('inference-route-limits') on conflict do nothing returning name`.execute(transaction);
  if (!installed.rows.length) return;
  await sql`alter table gaia_inference_route
    add column if not exists context_window integer check (context_window > 0),
    add column if not exists max_output_tokens integer check (max_output_tokens > 0)`.execute(transaction);
}
