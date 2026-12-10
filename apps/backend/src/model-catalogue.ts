import { randomUUID, createHash } from 'node:crypto';
import { sql, type Kysely } from 'kysely';
import { z } from 'zod';
import type { TenantDatabase } from './store.js';
import type { ChatCatalogueSettings, InferenceRoute } from './inference.js';

// Routes are a deployment allowlist, not provider-supplied URLs or model aliases.
// Client routes remain inactive until their capability and deployment are justified.
export const developmentRoute = {
  id: 'development-flash', gateway: 'openrouter', provider: 'deepinfra/fp8',
  model: 'deepseek/deepseek-v4.1-flash-20260910', inputCredits: 1, outputCredits: 2,
  maxPrice: { prompt: 1, completion: 2 },
  // Conservative Gaia text-context limit, not a claim about provider capacity.
  contextBytes: 128 * 1024,
} as const;
const testRoute = {
  id: 'test-alternate', gateway: 'loopback', provider: 'fixture', model: 'fixture/alternate-20261204',
  inputCredits: 2, outputCredits: 4, maxPrice: { prompt: 2, completion: 4 },
  contextBytes: 128 * 1024,
} as const;
const testReserveRoute = {
  id: 'test-reserve', gateway: 'loopback', provider: 'fixture', model: 'fixture/reserve-20261204',
  inputCredits: 3, outputCredits: 6, maxPrice: { prompt: 3, completion: 6 },
  contextBytes: 128 * 1024,
} as const;
const condensationRoute = {
  id: 'development-condensation', gateway: 'openrouter', provider: 'alibaba/us-east-1',
  model: 'qwen/qwen3.8-flash-20260826', inputCredits: 1, outputCredits: 2,
  maxPrice: { prompt: 1, completion: 2 },
  contextBytes: 128 * 1024,
} as const;
type DeploymentRoute = typeof developmentRoute | typeof testRoute | typeof testReserveRoute | typeof condensationRoute;
// A route the catalogue selects: a deployment route, or a stored assignment whose endpoint, key and model
// the inference store resolves (ticket #212).
type Route = { id: string; gateway: string; provider: string; model: string; inputCredits: number; outputCredits: number; maxPrice: DeploymentRoute['maxPrice']; contextBytes: number };
const routeFingerprint = (route: Route) => createHash('sha256').update(JSON.stringify(route)).digest('hex');
const configuredModel = z.object({ name: z.string().trim().min(1).max(120), description: z.string().trim().min(1).max(300), routeId: z.string().min(1).max(120), fingerprint: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const approval = z.object({ approve: z.literal(true), expectedRevision: z.string(), defaultName: z.string(), models: z.array(configuredModel).max(20), fallbackNames: z.array(z.string()).max(20).default([]), condensationFingerprint: z.string().regex(/^[a-f0-9]{64}$/).optional(), actor: z.string().email().max(254).optional() }).strict();
export type ModelTrace = { id: string; name: string; gateway: string; provider: string; model: string; inputCredits: number; outputCredits: number; inputCreditsPerMillion?: number; outputCreditsPerMillion?: number; maxPrice: Route['maxPrice']; generationId?: string; connectionId?: string; connectionLabel?: string };
type Entry = z.infer<typeof configuredModel> & { id: string };
type Catalogue = { revision: string; defaultName: string; models: Entry[]; fallbackNames?: string[]; condensationFingerprint?: string; approvedBy?: string; approvedAt?: string };
// #33's explicitly opted-in development route is the initial approved catalogue.
const initial: Catalogue = { revision: 'initial-development', defaultName: 'Gaia Flash', models: [{ id: 'initial-development-flash', name: 'Gaia Flash', description: 'Rédaction, traduction et synthèse rapide.', routeId: developmentRoute.id, fingerprint: 'cf2890a90616377fda07a0a5f5215b619d46e4450176b2613457f6df27682221' }] };

export type SelectedModel = { route: Route; trace: ModelTrace };

// Approved gateway response identities are tied to the exact deployment tuple,
// not inferred by stripping a date or other version suffix.
export function approvedReceipt(selection: SelectedModel, reported: unknown) {
  const { route } = selection;
  return reported === route.model ||
    route.gateway === 'openrouter' && (
      route.provider === 'deepinfra/fp8' && route.model === 'deepseek/deepseek-v4.1-flash-20260910' && reported === 'deepseek/deepseek-v4.1-flash' ||
      route.provider === 'alibaba/us-east-1' && route.model === 'qwen/qwen3.8-flash-20260826' && reported === 'qwen/qwen3.8-flash'
    );
}

export function modelCatalogue(database: Kysely<TenantDatabase>) {
  const test = process.env.NODE_ENV === 'test' && Boolean(process.env.GAIA_TEST_INFERENCE_URL);
  const enabled = test || process.env.NODE_ENV === 'development' && Boolean(process.env.GAIA_DEV_OPENROUTER_KEY);
  const routes: readonly Route[] = enabled ? test ? [developmentRoute, testRoute, testReserveRoute] : [developmentRoute] : [];
  const routeFor = (entry: Entry) => routes.find(route => route.id === entry.routeId && routeFingerprint(route) === entry.fingerprint);
  async function read(): Promise<Catalogue> {
    const result = await sql<{ catalogue: Catalogue }>`select catalogue from gaia_model_catalogue where singleton`.execute(database);
    return result.rows[0]?.catalogue ?? initial;
  }
  function trace(entry: Entry, route: Route): ModelTrace {
    return { id: entry.id, name: entry.name, gateway: test ? 'loopback' : route.gateway, provider: route.provider, model: route.model, inputCredits: route.inputCredits, outputCredits: route.outputCredits, maxPrice: route.maxPrice };
  }
  // The chat assignments the supplier console pushed to this instance (tickets #212/#213): each names an
  // exact pre-registered model through a stored connection, with its local name and its own per-million
  // tariffs. Several assignments may name the same model; only chat assignments enter the chat catalogue.
  // Condensation and memory assignments (ticket #214) are never chat choices: the selector lists chat only.
  async function storedChatRoutes(): Promise<InferenceRoute[]> {
    const rows = await sql<InferenceRoute>`select id, connection_id as "connectionId", model, usage, name,
      input_credits_per_million as "inputCreditsPerMillion", output_credits_per_million as "outputCreditsPerMillion",
      created_at as "createdAt", updated_at as "updatedAt"
      from gaia_inference_route where usage = 'chat' and name <> '' order by created_at, id`.execute(database);
    return rows.rows;
  }
  // The conversational settings of the chat assignments (ticket #213): descriptions, default and fallback
  // order, stored by route id.
  async function storedSettings(): Promise<ChatCatalogueSettings> {
    const rows = await sql<{ settings: ChatCatalogueSettings }>`select settings from gaia_chat_catalogue where singleton`.execute(database);
    return rows.rows[0]?.settings ?? { descriptions: {}, fallbackOrder: [] };
  }
  // The one active condensation assignment of the espace (ticket #214), if the console pushed one.
  async function storedCondensationRoute(): Promise<InferenceRoute | undefined> {
    const rows = await sql<InferenceRoute>`select id, connection_id as "connectionId", model, usage, name,
      input_credits_per_million as "inputCreditsPerMillion", output_credits_per_million as "outputCreditsPerMillion",
      created_at as "createdAt", updated_at as "updatedAt"
      from gaia_inference_route where usage = 'condensation'`.execute(database);
    return rows.rows[0];
  }
  // A stored assignment is selected by its route id; the call resolves endpoint, key and model from it.
  function storedSelection(stored: InferenceRoute): SelectedModel {
    const route = { ...developmentRoute, id: stored.id, gateway: 'stored', provider: 'stored', model: stored.model };
    const trace: ModelTrace = { id: stored.id, name: stored.name, gateway: 'stored', provider: 'stored', model: stored.model,
      inputCredits: 0, outputCredits: 0, inputCreditsPerMillion: stored.inputCreditsPerMillion, outputCreditsPerMillion: stored.outputCreditsPerMillion,
      maxPrice: developmentRoute.maxPrice };
    return { route, trace };
  }
  return {
    async view() {
      const stored = await storedChatRoutes();
      if (stored.length) {
        const settings = await storedSettings();
        const defaultAssignment = stored.find(assignment => assignment.id === settings.defaultRouteId) ?? stored[0];
        return { models: stored.map(assignment => ({ id: assignment.id, name: assignment.name, description: settings.descriptions[assignment.id] ?? '', default: assignment.id === defaultAssignment?.id,
          relativeCost: `${assignment.inputCreditsPerMillion} / ${assignment.outputCreditsPerMillion}`, costUnit: 'million' })) };
      }
      const catalogue = await read();
      const entries = catalogue.models.flatMap(entry => {
        const route = routeFor(entry);
        return route ? [{ id: entry.id, name: entry.name, description: entry.description, default: entry.name === catalogue.defaultName, relativeCost: `${route.inputCredits} / ${route.outputCredits}`, costUnit: 'token' }] : [];
      });
      return { models: entries };
    },
    async providerView() { return { ...await read(), routes: routes.map(route => ({ ...route, fingerprint: routeFingerprint(route) })), ...(enabled ? { condensationRoute: { ...condensationRoute, fingerprint: routeFingerprint(condensationRoute) } } : {}) }; },
    async approve(value: unknown) {
      const parsed = approval.safeParse(value);
      if (!parsed.success) return 'invalid_request' as const;
      const { expectedRevision, defaultName, models, fallbackNames, condensationFingerprint } = parsed.data;
      if (new Set(models.map(model => model.name.toLocaleLowerCase('fr'))).size !== models.length ||
        (models.length ? !models.some(model => model.name === defaultName) : defaultName !== '') ||
        models.some(model => !routes.some(route => route.id === model.routeId && routeFingerprint(route) === model.fingerprint)) ||
        new Set(fallbackNames).size !== fallbackNames.length || fallbackNames.some(name => !models.some(model => model.name === name)) ||
        condensationFingerprint !== undefined && (!enabled || condensationFingerprint !== routeFingerprint(condensationRoute))) return 'invalid_request' as const;
      return database.transaction().execute(async transaction => {
        await sql`select pg_advisory_xact_lock(452193371749548322::bigint)`.execute(transaction);
        const result = await sql<{ catalogue: Catalogue }>`select catalogue from gaia_model_catalogue where singleton`.execute(transaction);
        const previous = result.rows[0]?.catalogue ?? initial;
        if (previous.revision !== expectedRevision) return 'catalogue_conflict' as const;
        const catalogue: Catalogue = { revision: randomUUID(), defaultName, fallbackNames, condensationFingerprint, approvedBy: parsed.data.actor ?? 'provider-api', approvedAt: new Date().toISOString(), models: models.map(model => {
          const id = previous.models.find(old => old.name === model.name && old.routeId === model.routeId && old.fingerprint === model.fingerprint)?.id ?? randomUUID();
          return { ...model, id };
        }) };
        await sql`insert into gaia_model_catalogue (singleton, catalogue) values (true, ${JSON.stringify(catalogue)}::jsonb)
          on conflict (singleton) do update set catalogue = excluded.catalogue`.execute(transaction);
        await sql`insert into gaia_model_catalogue_approval (revision, catalogue) values (${catalogue.revision}::uuid, ${JSON.stringify(catalogue)}::jsonb)`.execute(transaction);
        return catalogue;
      });
    },
    async select(id?: string) {
      const stored = await storedChatRoutes();
      if (stored.length) {
        const settings = await storedSettings();
        // A condensation or memory route id is never a chat choice, even if a client asks for it by id.
        const assignment = id === undefined ? stored.find(candidate => candidate.id === settings.defaultRouteId) ?? stored[0] : stored.find(candidate => candidate.id === id);
        return assignment ? storedSelection(assignment) : undefined;
      }
      if (id !== undefined && await sql<{ id: string }>`select id from gaia_inference_route where id = ${id} and usage in ('condensation', 'memory')`.execute(database).then(result => result.rows.length > 0)) return undefined;
      const catalogue = await read();
      const entry = id === undefined ? catalogue.models.find(model => model.name === catalogue.defaultName) : catalogue.models.find(model => model.id === id);
      const route = entry && routeFor(entry);
      return entry && route ? { route, trace: trace(entry, route) } : undefined;
    },
    async knownPreference(id?: string): Promise<{ id: string; routeId: string } | undefined> {
      const catalogue = await read();
      const entry = id === undefined ? catalogue.models.find(model => model.name === catalogue.defaultName) : catalogue.models.find(model => model.id === id);
      if (entry || id === undefined) return entry;
      const initialEntry = initial.models.find(model => model.id === id);
      if (initialEntry) return initialEntry;
      const previous = await sql<{ model: Entry }>`select model from gaia_model_catalogue_approval, lateral jsonb_array_elements(catalogue->'models') as model where model->>'id' = ${id} limit 1`.execute(database);
      return previous.rows[0]?.model;
    },
    // The conversational reserves, in the configured order. A stored chat assignment falls back to the
    // next stored chat assignment — possibly on another connection or service; a development catalogue
    // entry keeps its approved reserve routes.
    async fallback(excludedRouteIds: string | string[], requiredBytes: number) {
      const excluded = new Set(Array.isArray(excludedRouteIds) ? excludedRouteIds : [excludedRouteIds]);
      const stored = await storedChatRoutes();
      if (stored.length) {
        const settings = await storedSettings();
        for (const id of settings.fallbackOrder) {
          const assignment = stored.find(candidate => candidate.id === id);
          if (assignment && !excluded.has(assignment.id) && requiredBytes <= developmentRoute.contextBytes) return storedSelection(assignment);
        }
        return;
      }
      const catalogue = await read();
      for (const name of catalogue.fallbackNames ?? []) {
        const entry = catalogue.models.find(model => model.name === name);
        const route = entry && routeFor(entry);
        if (entry && route && !excluded.has(route.id) && requiredBytes <= route.contextBytes) return { route, trace: trace(entry, route) };
      }
    },
    async condensation() {
      // The stored condensation assignment takes precedence: its own route, its own inference connection.
      const stored = await storedCondensationRoute();
      if (stored) return storedSelection(stored);
      const catalogue = await read();
      if (!enabled || catalogue.condensationFingerprint !== routeFingerprint(condensationRoute)) return;
      const entry = { id: condensationRoute.id, name: 'Condensation du contexte', description: '', routeId: condensationRoute.id, fingerprint: catalogue.condensationFingerprint };
      return { route: condensationRoute, trace: trace(entry, condensationRoute) };
    },
  };
}


// Private, content-free attempt record; even a cancelled or failed call has an immutable route/tariff snapshot.
export async function recordModelAttempt(database: Kysely<TenantDatabase>, eventId: string, trace: ModelTrace) {
  await sql`insert into gaia_chat.model_attempt (id, trace) values (${eventId}::uuid, ${JSON.stringify(trace)}::jsonb)`.execute(database);
}

export async function recordModelReceipt(database: Kysely<TenantDatabase>, eventId: string, receipt: { generationId?: string; reportedModel?: string }) {
  await sql`update gaia_chat.model_attempt set generation_id = ${receipt.generationId ?? null}, reported_model = ${receipt.reportedModel ?? null} where id = ${eventId}::uuid`.execute(database);
}

export async function migrateModelCatalogue(database: Kysely<TenantDatabase>) {
  await sql`create table if not exists gaia_model_catalogue (singleton boolean primary key check(singleton), catalogue jsonb not null)`.execute(database);
  await sql`create table if not exists gaia_model_catalogue_approval (revision uuid primary key, catalogue jsonb not null)`.execute(database);
  await sql`create schema if not exists gaia_chat`.execute(database);
  await sql`create table if not exists gaia_chat.model_attempt (id uuid primary key, trace jsonb not null, generation_id text, occurred_at timestamptz not null default clock_timestamp())`.execute(database);
  await sql`alter table gaia_chat.model_attempt add column if not exists reported_model text`.execute(database);
}
