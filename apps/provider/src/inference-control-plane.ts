// The deep Inference Control Plane (tickets #209, #211-#215, #218; ADR 0001):
//
// Owns:
// - The common registry of AI services, named inference connections (keys encrypted at rest with the
//   console's state key, never returned, never logged), model discovery, and pre-registered models.
// - Outbound endpoint containment (immutable public HTTPS endpoints; test-only allowlist outside production).
// - The assignment mirror (inference_assignment) tracking which espaces use each connection/model.
// - Per-space assignment validation, preview, approval, push, and conversational chat settings.
// - Full-acknowledgement fan-out for key rotation and emergency disable (ADR 0001): plaintext keys never
//   leave this module; callers receive discriminated result types instead of key getters.
// - Guarded deletion of models and connections with a single lookup returning conflicted espaces.
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, statSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { aiUsages, singletonUsages, type AiUsage } from './ai-usages.ts';
import { buildAssignmentPreview, type AssignmentPreview } from './assignment-preview.ts';
import { providerLog } from './log.ts';
import { BoundedReadError, InputError, readBoundedJson, type InferenceRoutePush } from './tenant-client.ts';

export { aiUsages, singletonUsages, usageLabels, type AiUsage } from './ai-usages.ts';
export { buildAssignmentPreview, type AssignmentChangeKind, type AssignmentPreview, type AssignmentPreviewSnapshot } from './assignment-preview.ts';
export {
  buildRouteRows,
  partitionAssignmentError,
  partitionChatSettingsError,
  type AssignedRouteRow,
  type RouteRow,
  type RouteServiceSummary,
  type UnassignedRouteRow,
} from './routes-ia.ts';

export type AiService = { id: string; label: string; endpoint: string };
export type AiConnection = { id: string; serviceId: string; label: string; disabledAt?: string; createdAt: string };
export type PublishedPrice = { direction: 'input' | 'output'; amount: string; currency: string; unit: string };

export type DiscoveredModel = {
  id: string;
  ownedBy: string | null;
  capabilities: string[];
  contextWindow: number | null;
  maxOutputTokens: number | null;
  prices: PublishedPrice[];
  priceLabel: string;
};

export type AiRegisteredModel = {
  id: string;
  connectionId: string;
  serviceId: string;
  modelId: string;
  ownedBy: string | null;
  capabilities: string[];
  contextWindow: number | null;
  maxOutputTokens: number | null;
  prices: PublishedPrice[];
  priceLabel: string;
  available: boolean;
  missingSince: string | null;
  createdAt: string;
};

export type AiModelDiscovery = {
  connectionId: string;
  refreshedAt: string | null;
  failedAt: string | null;
  failure: string | null;
  models: DiscoveredModel[];
};

export type RegistrySpace = { slug: string; name: string };
export type RegistryAssignmentEntry = { slug: string; name: string; connectionId: string; model: string; usage: string };

export type StoredAssignment = {
  id: string;
  connectionId: string;
  model: string;
  usage: AiUsage;
  name: string;
  inputCreditsPerMillion: number;
  outputCreditsPerMillion: number;
  contextWindow?: number;
  maxOutputTokens?: number;
  revision?: string;
  approvedBy?: string;
  approvedAt?: string;
};

export type StoredChatSettings = { descriptions: Record<string, string>; defaultRouteId?: string; fallbackOrder: string[] };

export type AiAssignment = Omit<StoredAssignment, 'contextWindow' | 'maxOutputTokens'> & {
  modelId: string;
  modelRegistryId: string;
  serviceId: string;
  serviceLabel: string;
  connectionName: string;
  connectionLabel: string;
  available: boolean;
  capabilities: string[];
  contextWindow: number | null;
  maxOutputTokens: number | null;
  priceLabel: string;
};

export type AssignmentChoice = {
  modelRegistryId: string;
  usage: AiUsage;
  name: string;
  description: string;
  inputCreditsPerMillion: number;
  outputCreditsPerMillion: number;
};

export type InstancePushResult = {
  slug: string;
  name: string;
  status: 'acknowledged' | 'failed';
  aborted?: number;
  error?: string;
};

export type AiRegistryErrorField = 'label' | 'endpoint' | 'key' | 'model';

export type ConnectionOperationResult =
  | { status: 'invalid'; error: string; field?: AiRegistryErrorField }
  | { status: 'partial'; confirmed: false; connection?: AiConnection; results: InstancePushResult[] }
  | { status: 'confirmed'; confirmed: true; connection: AiConnection; results: InstancePushResult[] };

export type DeleteResult =
  | { status: 'deleted' }
  | { status: 'conflict'; error: string; spaces: RegistrySpace[] }
  | { status: 'invalid'; error: string; field?: AiRegistryErrorField };

export type AssignModelResult =
  | { status: 'created' | 'updated'; assignment: AiAssignment }
  | { status: 'conflict' | 'invalid'; error: string; field?: string };

export type ChatSettingsResult =
  | { status: 'updated'; settings: StoredChatSettings }
  | { status: 'invalid'; error: string; field?: string };

/**
 * Port separating the Inference Control Plane from workspace lookup and tenant HTTP transport.
 */
export type TenantInferencePort = {
  readRoutes(slug: string): Promise<StoredAssignment[]>;
  pushConnection(slug: string, connection: { id: string; label: string; endpoint: string; key: string }): Promise<void>;
  disableConnection(slug: string, connectionId: string): Promise<{ id: string; disabledAt: string; aborted: number }>;
  pushRoute(slug: string, routeId: string, route: InferenceRoutePush): Promise<StoredAssignment>;
  readChatSettings(slug: string): Promise<StoredChatSettings>;
  pushChatSettings(slug: string, settings: StoredChatSettings): Promise<StoredChatSettings>;
  spaceName(slug: string): string | undefined;
};

export class AiRegistryError extends Error {
  readonly field?: AiRegistryErrorField;
  constructor(message: string, field?: AiRegistryErrorField) {
    super(message);
    this.field = field;
  }
}

export type InferenceControlPlane = {
  services(): AiService[];
  connections(serviceId: string): AiConnection[];
  declareService(form: URLSearchParams): AiService;
  changeEndpoint(serviceId: string, endpoint: string): never;
  connection(connectionId: string): AiConnection;
  registerConnection(serviceId: string, form: URLSearchParams): AiConnection;
  rotateConnection(connectionId: string, form: URLSearchParams): Promise<ConnectionOperationResult>;
  disableConnection(connectionId: string): Promise<ConnectionOperationResult>;
  send(connectionId: string, target: string, init?: { method?: string; body?: string; headers?: Record<string, string> }): Promise<Response>;
  discovery(connectionId: string): AiModelDiscovery;
  discoverModels(connectionId: string): Promise<AiModelDiscovery>;
  models(connectionId?: string): AiRegisteredModel[];
  registerModel(connectionId: string, form: URLSearchParams): AiRegisteredModel;
  deleteModel(modelId: string): DeleteResult;
  deleteConnection(connectionId: string): DeleteResult;
  readRoutes(slug: string): Promise<StoredAssignment[]>;
  readChatSettings(slug: string): Promise<StoredChatSettings>;
  readSpaceCatalogue(slug: string): Promise<{ assignments: AiAssignment[]; settings: StoredChatSettings }>;
  assignModel(slug: string, form: URLSearchParams, actor: string): Promise<AssignModelResult>;
  updateChatSettings(slug: string, form: URLSearchParams): Promise<ChatSettingsResult>;
  spacesUsing(target: { connectionId: string; model?: string }): RegistrySpace[];
  inferenceAssignments(): RegistryAssignmentEntry[];
};

/** Compatibility alias for registry-only helpers and read views. */
export type AiServiceRegistry = Pick<InferenceControlPlane, 'services' | 'connections' | 'models'>;

const keyRE = /^[\x21-\x7e]{16,512}$/;
const labelRE = /^[^\u0000-\u001f\u007f]{1,80}$/;
const nameRE = /^[^\u0000-\u001f\u007f]{1,120}$/;
const routeIdRE = /^[A-Za-z0-9_-]{8,64}$/;
const privateSuffixes = ['localhost', 'local', 'internal', 'home.arpa'];
const maxOutput = 16 * 1024;
const maxModelList = 2 * 1024 * 1024;
const modelIdRE = /^[\x21-\x7e]{1,200}$/;

function requiredEnv(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Variable requise\u00a0: ${name}`);
  return value;
}

function refusal(what: string, spaces: RegistrySpace[]) {
  return `${what} dans au moins un espace\u00a0: ${spaces.map((space) => `«\u00a0${space.name}\u00a0» (${space.slug})`).join(', ')}. Retirez d’abord ces affectations.`;
}

function testOrigins() {
  if (process.env.NODE_ENV === 'production') return new Set<string>();
  return new Set((process.env.GAIA_AI_SERVICE_TEST_ORIGINS ?? '').split(',').map((origin) => origin.trim()).filter(Boolean));
}

function declaredEndpoint(input: string) {
  const url = URL.parse(input);
  if (!url) throw new AiRegistryError('Saisissez l’endpoint HTTPS public du service IA.', 'endpoint');
  if (url.username || url.password) throw new AiRegistryError('Un endpoint de service IA ne porte pas d’identifiants.', 'endpoint');
  if (url.search || url.hash) throw new AiRegistryError('Un endpoint de service IA ne porte ni paramètres ni fragment.', 'endpoint');
  if (!testOrigins().has(url.origin)) {
    if (url.protocol !== 'https:') throw new AiRegistryError('L’endpoint d’un service IA doit être en HTTPS.', 'endpoint');
    if (url.port && url.port !== '443') throw new AiRegistryError('L’endpoint d’un service IA n’a pas de port\u00a0: utilisez le port HTTPS standard.', 'endpoint');
    const host = url.hostname.toLowerCase();
    const publicName = !host.startsWith('[') && !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) && host.includes('.') &&
      /^[a-z]{2,}$/.test(host.slice(host.lastIndexOf('.') + 1)) && !privateSuffixes.includes(host.slice(host.lastIndexOf('.') + 1));
    if (!publicName) throw new AiRegistryError('L’endpoint d’un service IA doit être une adresse publique\u00a0: ni boucle locale, ni adresse privée.', 'endpoint');
  }
  const path = url.pathname.replace(/\/+$/, '');
  return `${url.origin}${path === '/' ? '' : path}`;
}

function withinEndpoint(endpoint: string, target: string) {
  const declared = new URL(endpoint);
  const url = URL.parse(target);
  if (!url || url.username || url.password) return false;
  if (url.origin !== declared.origin) return false;
  const base = declared.pathname.replace(/\/+$/, '');
  return base === '' || url.pathname === base || url.pathname.startsWith(`${base}/`);
}

function tariff(raw: string, field: string): number {
  if (!/^\d+$/.test(raw.trim())) throw new InputError('Saisissez un tarif en crédits IA par million de tokens (nombre entier).', field);
  const value = Number(raw.trim());
  if (!Number.isSafeInteger(value) || value > 2_147_483_647) {
    throw new InputError('Saisissez un tarif en crédits IA par million de tokens (nombre entier).', field);
  }
  return value;
}

export function parseAssignmentForm(form: URLSearchParams): AssignmentChoice {
  const usage = form.get('usage')?.trim() || 'chat';
  if (!aiUsages.includes(usage as AiUsage)) throw new InputError('Cet usage n’est pas pris en charge.', 'usage');
  return {
    modelRegistryId: form.get('model')?.trim() ?? '',
    usage: usage as AiUsage,
    name: form.get('name')?.trim() ?? '',
    description: form.get('description')?.trim() ?? '',
    inputCreditsPerMillion: tariff(form.get('inputCreditsPerMillion') ?? '', 'inputCreditsPerMillion'),
    outputCreditsPerMillion: tariff(form.get('outputCreditsPerMillion') ?? '', 'outputCreditsPerMillion'),
  };
}

export function validateDescription(choice: AssignmentChoice) {
  if (choice.usage !== 'chat') return;
  if (choice.description.length > 300 || /[\u0000-\u001f\u007f]/.test(choice.description)) {
    throw new InputError('Saisissez une description de 300 caractères au plus.', 'description');
  }
}

export function resolveChoice(registry: AiServiceRegistry, choice: AssignmentChoice): AiRegisteredModel {
  if (!aiUsages.includes(choice.usage)) throw new InputError('Cet usage n’est pas pris en charge.', 'usage');
  if (!nameRE.test(choice.name)) throw new InputError('Saisissez un nom de modèle affiché de 1 à 120 caractères.', 'name');
  const model = registry.models().find((candidate) => candidate.id === choice.modelRegistryId);
  if (!model) throw new InputError('Choisissez un modèle préenregistré\u00a0: le service et la clé seuls ne constituent pas un choix valide.', 'model');
  if (!model.available) throw new InputError('Ce modèle a disparu du service\u00a0: aucune nouvelle affectation ne peut le nommer. Les affectations existantes sont conservées.', 'model');
  const service = registry.services().find((candidate) => candidate.id === model.serviceId);
  const connection = service && registry.connections(service.id).find((candidate) => candidate.id === model.connectionId);
  if (!service || !connection) throw new InputError('Cette connexion d’inférence est introuvable.', 'model');
  return model;
}

export function assignmentView(registry: AiServiceRegistry, stored: StoredAssignment): AiAssignment {
  const model = registry.models().find((candidate) => candidate.connectionId === stored.connectionId && candidate.modelId === stored.model);
  const service = model && registry.services().find((candidate) => candidate.id === model.serviceId);
  const connection = service && registry.connections(service.id).find((candidate) => candidate.id === stored.connectionId);
  return {
    ...stored,
    modelId: stored.model,
    modelRegistryId: model?.id ?? '',
    serviceId: service?.id ?? '',
    serviceLabel: service?.label ?? '',
    connectionName: connection?.label ?? '',
    connectionLabel: connection ? `${service!.label}/${connection.label}` : stored.connectionId,
    available: model?.available ?? false,
    capabilities: model?.capabilities ?? [],
    contextWindow: model?.contextWindow ?? stored.contextWindow ?? null,
    maxOutputTokens: model?.maxOutputTokens ?? stored.maxOutputTokens ?? null,
    priceLabel: model?.priceLabel ?? 'non communiqué',
  };
}

export function previewAssignmentChange(
  registry: AiServiceRegistry,
  current: AiAssignment,
  choice: AssignmentChoice,
  currentDescription = '',
): AssignmentPreview {
  const model = resolveChoice(registry, choice);
  validateDescription(choice);
  const service = registry.services().find((candidate) => candidate.id === model.serviceId)!;
  const connection = registry.connections(service.id).find((candidate) => candidate.id === model.connectionId)!;
  return buildAssignmentPreview(current, {
    serviceLabel: service.label,
    connectionLabel: `${service.label}/${connection.label}`,
    modelId: model.modelId,
    modelRegistryId: model.id,
    capabilities: model.capabilities,
    contextWindow: model.contextWindow,
    maxOutputTokens: model.maxOutputTokens,
  }, choice, currentDescription);
}

export function singletonRouteId(usage: AiUsage, stored: StoredAssignment[], modelRegistryId: string): string {
  return stored.find((route) => route.usage === usage)?.id ?? `route-${modelRegistryId}`;
}

export function publishedPriceLabel(prices: PublishedPrice[]): string {
  if (!prices.length) return 'non communiqué';
  const units: Record<string, string> = { per_token: 'token', per_million_tokens: 'million de tokens', per_thousand_tokens: 'millier de tokens' };
  const directions: Record<string, string> = { input: 'entrée', output: 'sortie' };
  return prices.map(({ direction, amount, currency, unit }) => `${amount} ${currency} par ${units[unit] ?? unit} (${directions[direction] ?? direction})`).join(' · ');
}

export async function readServiceJson(response: Response, limit = maxOutput): Promise<unknown> {
  try {
    return await readBoundedJson(response.body, limit, {
      emptyMessage: 'Réponse du service IA vide.',
      tooLargeMessage: 'Réponse du service IA trop grande.',
    });
  } catch (error) {
    if (error instanceof BoundedReadError && (error.code === 'empty' || error.code === 'too_large')) {
      throw new AiRegistryError(error.message);
    }
    throw error;
  }
}

export function listServicesWithConnections(
  registry: Pick<InferenceControlPlane, 'services' | 'connections'>,
): (AiService & { connections: AiConnection[] })[];
export function listServicesWithConnections<Connection>(
  registry: Pick<InferenceControlPlane, 'services' | 'connections'>,
  extendConnection: (connection: AiConnection) => Connection,
): (AiService & { connections: Connection[] })[];
export function listServicesWithConnections<Connection>(
  registry: Pick<InferenceControlPlane, 'services' | 'connections'>,
  extendConnection?: (connection: AiConnection) => Connection,
) {
  return registry.services().map((service) => ({
    ...service,
    connections: extendConnection
      ? registry.connections(service.id).map(extendConnection)
      : registry.connections(service.id),
  }));
}

function publishedLimit(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
}

function publishedCapabilities(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((capability): capability is string => typeof capability === 'string' && capability.trim() !== '');
  if (value && typeof value === 'object') {
    return Object.entries(value).filter(([, enabled]) => enabled === true).map(([capability]) => capability);
  }
  return [];
}

function publishedAmount(value: unknown): string | null {
  const text = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : '';
  return /^(?:\d+\.?\d*|\.\d+)$/.test(text) ? text : null;
}

function publishedPrices(value: unknown): PublishedPrice[] {
  if (!value || typeof value !== 'object') return [];
  const { currency, unit, input, output } = value as Record<string, unknown>;
  if (typeof currency !== 'string' || !/^[a-z]{3}$/i.test(currency) || typeof unit !== 'string' || !/^[\x21-\x7e]{1,64}$/.test(unit)) return [];
  const prices: PublishedPrice[] = [];
  for (const [direction, amount] of [['input', input], ['output', output]] as const) {
    const published = publishedAmount(amount);
    if (published !== null) prices.push({ direction, amount: published, currency: currency.toUpperCase(), unit });
  }
  return prices;
}

function parseModelList(payload: unknown): DiscoveredModel[] {
  const data = (payload as { data?: unknown })?.data;
  if (!Array.isArray(data)) throw new AiRegistryError('Le service n’a pas donné de liste de modèles.');
  const models = new Map<string, DiscoveredModel>();
  for (const entry of data) {
    const declared = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
    const id = declared.id;
    if (typeof id !== 'string' || !modelIdRE.test(id) || models.has(id)) continue;
    const prices = publishedPrices(declared.pricing);
    models.set(id, {
      id,
      ownedBy: typeof declared.owned_by === 'string' ? declared.owned_by : null,
      capabilities: publishedCapabilities(declared.capabilities),
      contextWindow: publishedLimit(declared.context_window) ?? publishedLimit(declared.context_length),
      maxOutputTokens: publishedLimit(declared.max_output_tokens) ?? publishedLimit(declared.max_completion_tokens),
      prices,
      priceLabel: publishedPriceLabel(prices),
    });
  }
  return [...models.values()];
}

function parseChatSettingsForm(form: URLSearchParams): StoredChatSettings {
  let parsed: unknown;
  try {
    parsed = JSON.parse(form.get('settings') ?? '');
  } catch {
    throw new InputError('Réglages du chat invalides.');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new InputError('Réglages du chat invalides.');
  }
  const value = parsed as Partial<StoredChatSettings>;
  const descriptions = value.descriptions ?? {};
  if (
    typeof descriptions !== 'object' ||
    descriptions === null ||
    Array.isArray(descriptions) ||
    Object.entries(descriptions).some(
      ([id, text]) => !routeIdRE.test(id) || typeof text !== 'string' || text.length > 300 || /[\u0000-\u001f\u007f]/.test(text),
    )
  ) {
    throw new InputError('Chaque description compte au plus 300 caractères et nomme une affectation de chat.', 'descriptions');
  }
  const fallbackOrder = value.fallbackOrder ?? [];
  if (
    !Array.isArray(fallbackOrder) ||
    fallbackOrder.length > 20 ||
    fallbackOrder.some((id) => typeof id !== 'string' || !routeIdRE.test(id)) ||
    new Set(fallbackOrder).size !== fallbackOrder.length
  ) {
    throw new InputError('L’ordre des secours nomme des affectations de chat distinctes.', 'fallbackOrder');
  }
  const defaultRouteId = value.defaultRouteId;
  if (defaultRouteId !== undefined && (typeof defaultRouteId !== 'string' || !routeIdRE.test(defaultRouteId))) {
    throw new InputError('Le modèle par défaut nomme une affectation de chat.', 'defaultRouteId');
  }
  return { descriptions, ...(defaultRouteId !== undefined ? { defaultRouteId } : {}), fallbackOrder };
}

export function createInMemoryTenantInferencePort(
  spaces: Record<string, { name: string; routes?: StoredAssignment[]; settings?: StoredChatSettings }> = {},
  options: {
    onPushConnection?: (slug: string, connection: { id: string; label: string; endpoint: string; key: string }) => Promise<void>;
    onDisableConnection?: (slug: string, connectionId: string) => Promise<{ id: string; disabledAt: string; aborted: number }>;
  } = {},
): TenantInferencePort & {
  routes: Map<string, StoredAssignment[]>;
  settings: Map<string, StoredChatSettings>;
  pushedKeys: Map<string, Map<string, string>>;
  disabledConnections: Map<string, Set<string>>;
} {
  const names = new Map<string, string>();
  const routes = new Map<string, StoredAssignment[]>();
  const settings = new Map<string, StoredChatSettings>();
  const pushedKeys = new Map<string, Map<string, string>>();
  const disabledConnections = new Map<string, Set<string>>();

  for (const [slug, space] of Object.entries(spaces)) {
    names.set(slug, space.name);
    routes.set(slug, [...(space.routes ?? [])]);
    settings.set(slug, space.settings ?? { descriptions: {}, fallbackOrder: [] });
  }

  return {
    routes,
    settings,
    pushedKeys,
    disabledConnections,
    spaceName(slug) {
      return names.get(slug);
    },
    async readRoutes(slug) {
      return [...(routes.get(slug) ?? [])];
    },
    async pushConnection(slug, connection) {
      if (options.onPushConnection) {
        await options.onPushConnection(slug, connection);
      }
      let spaceKeys = pushedKeys.get(slug);
      if (!spaceKeys) {
        spaceKeys = new Map();
        pushedKeys.set(slug, spaceKeys);
      }
      spaceKeys.set(connection.id, connection.key);
    },
    async disableConnection(slug, connectionId) {
      if (options.onDisableConnection) {
        return options.onDisableConnection(slug, connectionId);
      }
      let disabled = disabledConnections.get(slug);
      if (!disabled) {
        disabled = new Set();
        disabledConnections.set(slug, disabled);
      }
      disabled.add(connectionId);
      return { id: connectionId, disabledAt: new Date().toISOString(), aborted: 0 };
    },
    async pushRoute(slug, routeId, route) {
      const applied: StoredAssignment = {
        id: routeId,
        connectionId: route.connectionId,
        model: route.model,
        usage: route.usage,
        name: route.name,
        inputCreditsPerMillion: route.inputCreditsPerMillion,
        outputCreditsPerMillion: route.outputCreditsPerMillion,
        ...(route.contextWindow !== undefined ? { contextWindow: route.contextWindow } : {}),
        ...(route.maxOutputTokens !== undefined ? { maxOutputTokens: route.maxOutputTokens } : {}),
      };
      const existing = routes.get(slug) ?? [];
      routes.set(slug, [...existing.filter((entry) => entry.id !== routeId), applied]);
      return applied;
    },
    async readChatSettings(slug) {
      return settings.get(slug) ?? { descriptions: {}, fallbackOrder: [] };
    },
    async pushChatSettings(slug, next) {
      settings.set(slug, next);
      return next;
    },
  };
}

export type OpenInferenceControlPlaneOptions = {
  tenant?: TenantInferencePort;
  directory?: string;
  stateKeyHex?: string;
};

export function openInferenceControlPlane(options: OpenInferenceControlPlaneOptions = {}): InferenceControlPlane {
  const tenant = options.tenant ?? createInMemoryTenantInferencePort();
  const directory = options.directory ?? requiredEnv('GAIA_PROVIDER_STATE_DIR');
  const keyHex = options.stateKeyHex ?? requiredEnv('GAIA_PROVIDER_STATE_KEY');
  if (!isAbsolute(directory) || !/^[0-9a-f]{64}$/i.test(keyHex)) {
    throw new Error('Répertoire absolu et clé d’état de 32 octets en hexadécimal requis.');
  }
  const key = Buffer.from(keyHex, 'hex');
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const metadata = statSync(directory);
  if (!metadata.isDirectory() || (metadata.mode & 0o077) || (process.getuid && metadata.uid !== process.getuid())) {
    throw new Error('Le répertoire d’état doit appartenir au compte de la console et lui être réservé (0700).');
  }
  const database = new DatabaseSync(join(directory, 'ai-services.sqlite'));
  database.exec(`
    PRAGMA locking_mode = EXCLUSIVE;
    PRAGMA foreign_keys = ON;
    BEGIN EXCLUSIVE;
    CREATE TABLE IF NOT EXISTS ai_service (
      id TEXT PRIMARY KEY, label TEXT NOT NULL, endpoint TEXT NOT NULL, created_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS ai_connection (
      id TEXT PRIMARY KEY, service_id TEXT NOT NULL REFERENCES ai_service(id), label TEXT NOT NULL,
      secret BLOB NOT NULL, disabled_at TEXT, created_at TEXT NOT NULL
    ) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS ai_connection_label ON ai_connection(service_id, label);
    CREATE TABLE IF NOT EXISTS ai_model_discovery (
      connection_id TEXT PRIMARY KEY REFERENCES ai_connection(id), refreshed_at TEXT, failed_at TEXT, failure TEXT
    ) STRICT;
    CREATE TABLE IF NOT EXISTS ai_model (
      id TEXT PRIMARY KEY, connection_id TEXT NOT NULL REFERENCES ai_connection(id), service_id TEXT NOT NULL REFERENCES ai_service(id),
      model_id TEXT NOT NULL, owned_by TEXT, capabilities TEXT NOT NULL, context_window INTEGER, max_output_tokens INTEGER,
      prices TEXT NOT NULL, available INTEGER NOT NULL DEFAULT 1, missing_since TEXT, created_at TEXT NOT NULL
    ) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS ai_model_connection_model ON ai_model(connection_id, model_id);
    CREATE TABLE IF NOT EXISTS ai_discovered_model (
      connection_id TEXT NOT NULL REFERENCES ai_connection(id), model_id TEXT NOT NULL, position INTEGER NOT NULL,
      metadata TEXT NOT NULL,
      PRIMARY KEY (connection_id, model_id)
    ) STRICT;
    -- Mirror of assignments pushed or read across espaces (ticket #215). No key is held here.
    CREATE TABLE IF NOT EXISTS inference_assignment (
      slug TEXT NOT NULL, workspace_name TEXT NOT NULL, route_id TEXT NOT NULL,
      connection_id TEXT NOT NULL, model TEXT NOT NULL, usage TEXT NOT NULL,
      PRIMARY KEY (slug, route_id)
    ) STRICT;
    CREATE TRIGGER IF NOT EXISTS ai_service_endpoint_immutable BEFORE UPDATE ON ai_service
      WHEN NEW.endpoint <> OLD.endpoint
      BEGIN SELECT RAISE(ABORT, 'L’endpoint d’un service IA est immuable.'); END;
    COMMIT;
  `);
  if (!(database.prepare('PRAGMA table_info(ai_connection)').all() as { name: string }[]).some((c) => c.name === 'disabled_at')) {
    database.exec('ALTER TABLE ai_connection ADD COLUMN disabled_at TEXT');
  }

  function transaction<Result>(work: () => Result): Result {
    database.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      database.exec('COMMIT');
      return result;
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  }

  function seal(connectionId: string, secret: string) {
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, nonce).setAAD(Buffer.from(`ai-connection:${connectionId}`));
    const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
    return Buffer.concat([nonce, cipher.getAuthTag(), encrypted]);
  }

  // Internal only: decrypted key exists only for the single outbound request that carries it (ADR 0001).
  function unseal(connectionId: string, blob: Uint8Array) {
    const payload = Buffer.from(blob);
    const decipher = createDecipheriv('aes-256-gcm', key, payload.subarray(0, 12))
      .setAAD(Buffer.from(`ai-connection:${connectionId}`))
      .setAuthTag(payload.subarray(12, 28));
    return Buffer.concat([decipher.update(payload.subarray(28)), decipher.final()]).toString('utf8');
  }

  function service(serviceId: string) {
    const row = database.prepare('SELECT id, label, endpoint FROM ai_service WHERE id = ?').get(serviceId) as AiService | undefined;
    if (!row) throw new AiRegistryError('Ce service IA est introuvable.');
    return row;
  }

  function connectionRow(connectionId: string): AiConnection {
    const existing = database.prepare('SELECT id, service_id AS serviceId, label, disabled_at AS disabledAt, created_at AS createdAt FROM ai_connection WHERE id = ?')
      .get(connectionId) as { id: string; serviceId: string; label: string; disabledAt: string | null; createdAt: string } | undefined;
    if (!existing) throw new AiRegistryError('Cette connexion d’inférence est introuvable.');
    return {
      id: existing.id,
      serviceId: existing.serviceId,
      label: existing.label,
      ...(existing.disabledAt ? { disabledAt: existing.disabledAt } : {}),
      createdAt: existing.createdAt,
    };
  }

  // Internal only: builds the push payload for one connection without exposing plaintext keys externally.
  function buildConnectionPush(connectionId: string, overrideKey?: string) {
    const row = database.prepare(`
      SELECT ai_connection.label AS label, ai_service.label AS serviceLabel, ai_service.endpoint AS endpoint, ai_connection.secret AS secret
      FROM ai_connection JOIN ai_service ON ai_service.id = ai_connection.service_id WHERE ai_connection.id = ?
    `).get(connectionId) as { label: string; serviceLabel: string; endpoint: string; secret: Uint8Array } | undefined;
    if (!row) throw new AiRegistryError('Cette connexion d’inférence est introuvable.');
    let secret = overrideKey;
    if (secret === undefined) {
      try {
        secret = unseal(connectionId, row.secret);
      } catch {
        providerLog('Clé de connexion d’inférence illisible\u00a0: vérifiez la clé d’état de la console.', 'error');
        throw new AiRegistryError('La clé de cette connexion est illisible. Vérifiez la clé d’état de la console.');
      }
    }
    return { id: connectionId, label: `${row.serviceLabel}/${row.label}`, endpoint: row.endpoint, key: secret };
  }

  function label(form: URLSearchParams, what: string) {
    const value = form.get('label')?.trim() ?? '';
    if (!labelRE.test(value)) throw new AiRegistryError(`Saisissez un nom de ${what} de 1 à 80 caractères, sans caractère de contrôle.`, 'label');
    return value;
  }

  function recordAssignments(slug: string, routes: { routeId: string; connectionId: string; model: string; usage: string }[], full = true) {
    const workspaceName = tenant.spaceName(slug) ?? slug;
    transaction(() => {
      if (full) database.prepare('DELETE FROM inference_assignment WHERE slug = ?').run(slug);
      const insert = database.prepare(`INSERT INTO inference_assignment (slug, workspace_name, route_id, connection_id, model, usage)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT (slug, route_id) DO UPDATE SET workspace_name = excluded.workspace_name, connection_id = excluded.connection_id,
          model = excluded.model, usage = excluded.usage`);
      for (const route of routes) insert.run(slug, workspaceName, route.routeId, route.connectionId, route.model, route.usage);
    });
  }

  function spacesUsing({ connectionId, model }: { connectionId: string; model?: string }): RegistrySpace[] {
    const rows = (model === undefined
      ? database.prepare('SELECT DISTINCT slug, workspace_name AS name FROM inference_assignment WHERE connection_id = ? ORDER BY slug')
        .all(connectionId)
      : database.prepare('SELECT DISTINCT slug, workspace_name AS name FROM inference_assignment WHERE connection_id = ? AND model = ? ORDER BY slug')
        .all(connectionId, model)) as { slug: string; name: string }[];
    return rows.map(({ slug }) => ({ slug, name: tenant.spaceName(slug) ?? rows.find((r) => r.slug === slug)!.name }));
  }

  async function fanOut(
    connectionId: string,
    apply: (slug: string) => Promise<{ aborted?: number } | void>,
  ): Promise<{ confirmed: boolean; results: InstancePushResult[] }> {
    const spaces = spacesUsing({ connectionId });
    const results: InstancePushResult[] = [];
    for (const space of spaces) {
      try {
        const outcome = await apply(space.slug);
        results.push({
          slug: space.slug,
          name: space.name,
          status: 'acknowledged',
          ...(outcome && typeof outcome.aborted === 'number' ? { aborted: outcome.aborted } : {}),
        });
      } catch (error) {
        results.push({
          slug: space.slug,
          name: space.name,
          status: 'failed',
          error: error instanceof InputError ? error.message : 'Instance injoignable ou en erreur.',
        });
      }
    }
    return { confirmed: results.every((result) => result.status === 'acknowledged'), results };
  }

  function discovery(connectionId: string): AiModelDiscovery {
    const state = database.prepare('SELECT refreshed_at AS refreshedAt, failed_at AS failedAt, failure FROM ai_model_discovery WHERE connection_id = ?')
      .get(connectionId) as { refreshedAt: string | null; failedAt: string | null; failure: string | null } | undefined;
    const models = (database.prepare('SELECT metadata FROM ai_discovered_model WHERE connection_id = ? ORDER BY position')
      .all(connectionId) as { metadata: string }[]).map(({ metadata }) => JSON.parse(metadata) as DiscoveredModel);
    return {
      connectionId,
      refreshedAt: state?.refreshedAt ?? null,
      failedAt: state?.failedAt ?? null,
      failure: state?.failure ?? null,
      models,
    };
  }

  function models(connectionId?: string): AiRegisteredModel[] {
    const rows = (connectionId === undefined
      ? database.prepare('SELECT * FROM ai_model ORDER BY rowid').all()
      : database.prepare('SELECT * FROM ai_model WHERE connection_id = ? ORDER BY rowid').all(connectionId)) as Record<string, unknown>[];
    return rows.map((row) => {
      const prices = JSON.parse(String(row.prices)) as PublishedPrice[];
      return {
        id: String(row.id),
        connectionId: String(row.connection_id),
        serviceId: String(row.service_id),
        modelId: String(row.model_id),
        ownedBy: row.owned_by === null ? null : String(row.owned_by),
        capabilities: JSON.parse(String(row.capabilities)) as string[],
        contextWindow: row.context_window === null ? null : Number(row.context_window),
        maxOutputTokens: row.max_output_tokens === null ? null : Number(row.max_output_tokens),
        prices,
        priceLabel: publishedPriceLabel(prices),
        available: row.available === 1,
        missingSince: row.missing_since === null ? null : String(row.missing_since),
        createdAt: String(row.created_at),
      };
    });
  }

  function recordFailure(connectionId: string, failure: string) {
    transaction(() => {
      database.prepare(`INSERT INTO ai_model_discovery (connection_id, refreshed_at, failed_at, failure) VALUES (?, NULL, ?, ?)
        ON CONFLICT (connection_id) DO UPDATE SET failed_at = excluded.failed_at, failure = excluded.failure`)
        .run(connectionId, new Date().toISOString(), failure);
    });
    return discovery(connectionId);
  }

  const registryView: AiServiceRegistry = {
    services() {
      return (database.prepare('SELECT id, label, endpoint FROM ai_service ORDER BY rowid').all() as AiService[])
        .map(({ id, label: name, endpoint }) => ({ id, label: name, endpoint }));
    },
    connections(serviceId: string) {
      return (database.prepare('SELECT id, service_id AS serviceId, label, disabled_at AS disabledAt, created_at AS createdAt FROM ai_connection WHERE service_id = ? ORDER BY rowid')
        .all(serviceId) as { id: string; serviceId: string; label: string; disabledAt: string | null; createdAt: string }[])
        .map(({ id, serviceId: own, label: name, disabledAt, createdAt }) => ({
          id,
          serviceId: own,
          label: name,
          ...(disabledAt ? { disabledAt } : {}),
          createdAt,
        }));
    },
    models,
  };

  return {
    services: registryView.services,
    connections: registryView.connections,
    declareService(form: URLSearchParams) {
      const name = label(form, 'service IA');
      const endpoint = declaredEndpoint(form.get('endpoint')?.trim() ?? '');
      const id = randomBytes(12).toString('hex');
      const created: AiService = { id, label: name, endpoint };
      transaction(() => {
        database.prepare('INSERT INTO ai_service (id, label, endpoint, created_at) VALUES (?, ?, ?, ?)')
          .run(id, name, endpoint, new Date().toISOString());
      });
      return created;
    },
    changeEndpoint() {
      throw new AiRegistryError('L’endpoint d’un service IA est immuable\u00a0: déclarez un autre service pour une autre adresse.', 'endpoint');
    },
    connection: connectionRow,
    registerConnection(serviceId: string, form: URLSearchParams) {
      const name = label(form, 'connexion d’inférence');
      const secret = form.get('key') ?? '';
      if (!keyRE.test(secret)) throw new AiRegistryError('La clé doit compter de 16 à 512 caractères imprimables, sans espace.', 'key');
      const id = randomBytes(12).toString('hex');
      const createdAt = new Date().toISOString();
      transaction(() => {
        service(serviceId);
        if (database.prepare('SELECT id FROM ai_connection WHERE service_id = ? AND label = ?').get(serviceId, name)) {
          throw new AiRegistryError('Ce nom de connexion existe déjà pour ce service\u00a0: choisissez-en un autre.', 'label');
        }
        database.prepare('INSERT INTO ai_connection (id, service_id, label, secret, created_at) VALUES (?, ?, ?, ?, ?)')
          .run(id, serviceId, name, seal(id, secret), createdAt);
      });
      return { id, serviceId, label: name, createdAt };
    },
    // ADR 0001: stored key is updated ONLY after every concerned instance acknowledges the rotation.
    async rotateConnection(connectionId: string, form: URLSearchParams): Promise<ConnectionOperationResult> {
      const secret = form.get('key') ?? '';
      if (!keyRE.test(secret)) {
        return { status: 'invalid', error: 'La clé doit compter de 16 à 512 caractères imprimables, sans espace.', field: 'key' };
      }
      let push;
      try {
        push = buildConnectionPush(connectionId, secret);
      } catch (error) {
        if (error instanceof AiRegistryError) return { status: 'invalid', error: error.message, field: error.field };
        throw error;
      }
      const { confirmed, results } = await fanOut(connectionId, (slug) => tenant.pushConnection(slug, push));
      if (!confirmed) return { status: 'partial', confirmed: false, results };
      const connection = transaction(() => {
        const current = connectionRow(connectionId);
        database.prepare('UPDATE ai_connection SET secret = ? WHERE id = ?').run(seal(connectionId, secret), connectionId);
        return current;
      });
      return { status: 'confirmed', confirmed: true, connection, results };
    },
    // ADR 0001: connection is marked disabled ONLY after every concerned instance acknowledges the disable.
    async disableConnection(connectionId: string): Promise<ConnectionOperationResult> {
      let current: AiConnection;
      try {
        current = connectionRow(connectionId);
      } catch (error) {
        if (error instanceof AiRegistryError) return { status: 'invalid', error: error.message, field: error.field };
        throw error;
      }
      const { confirmed, results } = await fanOut(connectionId, (slug) => tenant.disableConnection(slug, connectionId));
      if (!confirmed) return { status: 'partial', confirmed: false, connection: current, results };
      const connection = transaction(() => {
        const latest = connectionRow(connectionId);
        const disabledAt = latest.disabledAt ?? new Date().toISOString();
        if (!latest.disabledAt) database.prepare('UPDATE ai_connection SET disabled_at = ? WHERE id = ?').run(disabledAt, connectionId);
        return { ...latest, disabledAt };
      });
      return { status: 'confirmed', confirmed: true, connection, results };
    },
    async send(connectionId, target, init = {}) {
      const row = database.prepare(`
        SELECT ai_service.endpoint, ai_connection.secret, ai_connection.disabled_at FROM ai_connection JOIN ai_service ON ai_service.id = ai_connection.service_id
        WHERE ai_connection.id = ?
      `).get(connectionId) as { endpoint: string; secret: Uint8Array; disabled_at: string | null } | undefined;
      if (!row) throw new AiRegistryError('Cette connexion d’inférence est introuvable.');
      if (row.disabled_at) throw new AiRegistryError('Cette connexion d’inférence est désactivée.');
      if (!withinEndpoint(row.endpoint, target)) {
        throw new AiRegistryError('Destination refusée\u00a0: la clé n’est envoyée qu’à l’endpoint déclaré du service.', 'endpoint');
      }
      let secret: string;
      try {
        secret = unseal(connectionId, row.secret);
      } catch {
        providerLog('Clé de connexion d’inférence illisible\u00a0: vérifiez la clé d’état de la console.', 'error');
        throw new AiRegistryError('La clé de cette connexion est illisible. Vérifiez la clé d’état de la console.');
      }
      const headers = new Headers(init.headers);
      headers.set('authorization', `Bearer ${secret}`);
      secret = '';
      return fetch(target, {
        method: init.method ?? 'GET',
        body: init.body,
        headers,
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(20_000),
      });
    },
    discovery,
    models,
    registerModel(connectionId, form) {
      const modelId = form.get('model') ?? '';
      const id = randomBytes(12).toString('hex');
      const createdAt = new Date().toISOString();
      transaction(() => {
        const connection = database.prepare('SELECT service_id FROM ai_connection WHERE id = ?').get(connectionId) as { service_id: string } | undefined;
        if (!connection) throw new AiRegistryError('Cette connexion d’inférence est introuvable.');
        const found = database.prepare('SELECT metadata FROM ai_discovered_model WHERE connection_id = ? AND model_id = ?')
          .get(connectionId, modelId) as { metadata: string } | undefined;
        if (!found) {
          throw new AiRegistryError('Ce modèle n’a pas été découvert pour cette connexion\u00a0: choisissez un modèle que sa clé donne accès.', 'model');
        }
        if (database.prepare('SELECT id FROM ai_model WHERE connection_id = ? AND model_id = ?').get(connectionId, modelId)) {
          throw new AiRegistryError('Ce modèle est déjà préenregistré pour cette connexion.', 'model');
        }
        const model = JSON.parse(found.metadata) as DiscoveredModel;
        database.prepare(`INSERT INTO ai_model (id, connection_id, service_id, model_id, owned_by, capabilities, context_window, max_output_tokens,
          prices, available, missing_since, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?)`)
          .run(
            id,
            connectionId,
            connection.service_id,
            model.id,
            model.ownedBy,
            JSON.stringify(model.capabilities),
            model.contextWindow,
            model.maxOutputTokens,
            JSON.stringify(model.prices),
            createdAt,
          );
      });
      return models(connectionId).find((model) => model.id === id)!;
    },
    async discoverModels(connectionId) {
      const row = database.prepare('SELECT ai_service.endpoint AS endpoint FROM ai_connection JOIN ai_service ON ai_service.id = ai_connection.service_id WHERE ai_connection.id = ?')
        .get(connectionId) as { endpoint: string } | undefined;
      if (!row) throw new AiRegistryError('Cette connexion d’inférence est introuvable.');
      let response: Response;
      try {
        response = await this.send(connectionId, `${row.endpoint}/models`);
      } catch (error) {
        if (error instanceof AiRegistryError) throw error;
        return recordFailure(connectionId, 'Le service n’a pas répondu à la demande des modèles.');
      }
      if (!response.ok) {
        return recordFailure(connectionId, `Le service a refusé la liste des modèles (HTTP ${response.status}).`);
      }
      let found: DiscoveredModel[];
      try {
        found = parseModelList(await readServiceJson(response, maxModelList));
      } catch (error) {
        if (error instanceof AiRegistryError && error.field !== undefined) throw error;
        return recordFailure(connectionId, error instanceof AiRegistryError
          ? error.message
          : 'Le service n’a pas donné de liste de modèles lisible.');
      }
      const refreshedAt = new Date().toISOString();
      transaction(() => {
        database.prepare('DELETE FROM ai_discovered_model WHERE connection_id = ?').run(connectionId);
        const insert = database.prepare('INSERT INTO ai_discovered_model (connection_id, model_id, position, metadata) VALUES (?, ?, ?, ?)');
        found.forEach((model, position) => insert.run(connectionId, model.id, position, JSON.stringify(model)));
        database.prepare(`INSERT INTO ai_model_discovery (connection_id, refreshed_at, failed_at, failure) VALUES (?, ?, NULL, NULL)
          ON CONFLICT (connection_id) DO UPDATE SET refreshed_at = excluded.refreshed_at, failed_at = NULL, failure = NULL`)
          .run(connectionId, refreshedAt);
        database.prepare(`UPDATE ai_model SET available = 1, missing_since = NULL WHERE connection_id = ? AND model_id IN (
          SELECT model_id FROM ai_discovered_model WHERE connection_id = ?)`).run(connectionId, connectionId);
        database.prepare(`UPDATE ai_model SET available = 0, missing_since = ? WHERE connection_id = ? AND available = 1
          AND model_id NOT IN (SELECT model_id FROM ai_discovered_model WHERE connection_id = ?)`)
          .run(refreshedAt, connectionId, connectionId);
      });
      return discovery(connectionId);
    },
    deleteModel(modelId): DeleteResult {
      return transaction(() => {
        const model = database.prepare('SELECT connection_id, model_id FROM ai_model WHERE id = ?')
          .get(modelId) as { connection_id: string; model_id: string } | undefined;
        if (!model) return { status: 'invalid', error: 'Ce modèle préenregistré est introuvable.', field: 'model' };
        const spaces = spacesUsing({ connectionId: model.connection_id, model: model.model_id });
        if (spaces.length) return { status: 'conflict', error: refusal('Ce modèle préenregistré est encore affecté', spaces), spaces };
        database.prepare('DELETE FROM ai_model WHERE id = ?').run(modelId);
        return { status: 'deleted' };
      });
    },
    deleteConnection(connectionId): DeleteResult {
      return transaction(() => {
        const connection = database.prepare('SELECT id FROM ai_connection WHERE id = ?').get(connectionId);
        if (!connection) return { status: 'invalid', error: 'Cette connexion d’inférence est introuvable.' };
        const spaces = spacesUsing({ connectionId });
        if (spaces.length) return { status: 'conflict', error: refusal('Cette connexion d’inférence est encore affectée', spaces), spaces };
        database.prepare('DELETE FROM ai_model WHERE connection_id = ?').run(connectionId);
        database.prepare('DELETE FROM ai_discovered_model WHERE connection_id = ?').run(connectionId);
        database.prepare('DELETE FROM ai_model_discovery WHERE connection_id = ?').run(connectionId);
        database.prepare('DELETE FROM ai_connection WHERE id = ?').run(connectionId);
        return { status: 'deleted' };
      });
    },
    async readRoutes(slug) {
      const routes = await tenant.readRoutes(slug);
      recordAssignments(slug, routes.map((route) => ({ routeId: route.id, connectionId: route.connectionId, model: route.model, usage: route.usage })));
      return routes;
    },
    async readChatSettings(slug) {
      return tenant.readChatSettings(slug);
    },
    async readSpaceCatalogue(slug) {
      const stored = await this.readRoutes(slug);
      const settings = await tenant.readChatSettings(slug);
      return { assignments: stored.map((route) => assignmentView(registryView, route)), settings };
    },
    async assignModel(slug, form, actor): Promise<AssignModelResult> {
      try {
        const choice = parseAssignmentForm(form);
        const model = resolveChoice(registryView, choice);
        validateDescription(choice);
        const requested = form.get('routeId')?.trim() ?? '';
        let routeId = requested;
        let existing: StoredAssignment | undefined;
        if (requested || singletonUsages.includes(choice.usage)) {
          const storedRoutes = await this.readRoutes(slug);
          if (requested && choice.usage === 'chat') {
            existing = storedRoutes.find((route) => route.id === requested);
            if (!existing) {
              return { status: 'invalid', error: 'Cette affectation est introuvable. Actualisez avant de réessayer.', field: 'routeId' };
            }
          } else if (requested) {
            existing = storedRoutes.find((route) => route.id === requested);
            if (existing && existing.usage !== choice.usage) {
              return { status: 'invalid', error: 'L’usage d’une affectation existante ne peut pas être changé.', field: 'usage' };
            }
            if (!existing) existing = storedRoutes.find((route) => route.usage === choice.usage);
          } else {
            existing = storedRoutes.find((route) => route.usage === choice.usage);
            routeId = singletonRouteId(choice.usage, storedRoutes, model.id);
          }
        } else {
          routeId = `route-${randomUUID().replaceAll('-', '').slice(0, 20)}`;
        }
        if (existing) {
          if (form.get('approve')?.trim() !== 'yes') {
            return { status: 'invalid', error: 'Prévisualisez et approuvez explicitement le changement d’affectation avant de l’appliquer.', field: 'approve' };
          }
          const expectedRevision = form.get('expectedRevision')?.trim() ?? '';
          if (existing.revision && expectedRevision !== existing.revision) {
            return { status: 'conflict', error: 'Cette affectation a été modifiée entre-temps. Prévisualisez à nouveau avant d’approuver.', field: 'expectedRevision' };
          }
        }
        await tenant.pushConnection(slug, buildConnectionPush(model.connectionId));
        const routePush: InferenceRoutePush = {
          connectionId: model.connectionId,
          model: model.modelId,
          usage: choice.usage,
          name: choice.name,
          inputCreditsPerMillion: choice.inputCreditsPerMillion,
          outputCreditsPerMillion: choice.outputCreditsPerMillion,
          ...(model.contextWindow !== null ? { contextWindow: model.contextWindow } : {}),
          ...(model.maxOutputTokens !== null ? { maxOutputTokens: model.maxOutputTokens } : {}),
          ...(existing ? { approve: true as const, approvedBy: actor, ...(existing.revision ? { expectedRevision: existing.revision } : {}) } : {}),
        };
        const stored = await tenant.pushRoute(slug, routeId, routePush);
        recordAssignments(slug, [{ routeId: stored.id, connectionId: stored.connectionId, model: stored.model, usage: stored.usage }], false);
        if (choice.usage === 'chat' && (choice.description !== '' || requested !== '')) {
          const settings = await tenant.readChatSettings(slug);
          const descriptions = { ...settings.descriptions };
          if (choice.description) descriptions[routeId] = choice.description;
          else delete descriptions[routeId];
          if (choice.description || routeId in settings.descriptions) {
            await tenant.pushChatSettings(slug, { ...settings, descriptions });
          }
        }
        return { status: requested ? 'updated' : 'created', assignment: assignmentView(registryView, stored) };
      } catch (error) {
        if (error instanceof InputError) {
          return { status: error.field === 'expectedRevision' ? 'conflict' : 'invalid', error: error.message, field: error.field };
        }
        if (error instanceof AiRegistryError) {
          return { status: 'invalid', error: error.message, field: error.field };
        }
        throw error;
      }
    },
    async updateChatSettings(slug, form): Promise<ChatSettingsResult> {
      try {
        const settings = parseChatSettingsForm(form);
        const applied = await tenant.pushChatSettings(slug, settings);
        return { status: 'updated', settings: applied };
      } catch (error) {
        if (error instanceof InputError) {
          return { status: 'invalid', error: error.message, field: error.field };
        }
        throw error;
      }
    },
    spacesUsing,
    inferenceAssignments() {
      const rows = database.prepare(`SELECT slug, workspace_name AS name, connection_id AS connectionId, model, usage
        FROM inference_assignment ORDER BY slug, route_id`).all() as RegistryAssignmentEntry[];
      return rows.map(({ slug, name, connectionId, model, usage }) => ({
        slug,
        name: tenant.spaceName(slug) ?? name,
        connectionId,
        model,
        usage,
      }));
    },
  };
}
