import { sql, type Kysely } from 'kysely';
import type { TenantDatabase } from './store.js';
import type { ChatCatalogueSettings, InferenceRoute } from './inference.js';

// Conservative Gaia text-context limit until #302 propagates route limits.
export const defaultContextBytes = 128 * 1024;

type Route = { id: string; model: string; contextBytes: number };
export type ModelTrace = { id: string; name: string; gateway: string; provider: string; model: string; inputCredits: number; outputCredits: number; inputCreditsPerMillion?: number; outputCreditsPerMillion?: number; generationId?: string; connectionId?: string; connectionLabel?: string };
export type SelectedModel = { route: Route; trace: ModelTrace };

export function modelCatalogue(database: Kysely<TenantDatabase>) {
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
    const route: Route = { id: stored.id, model: stored.model, contextBytes: defaultContextBytes };
    const trace: ModelTrace = {
      id: stored.id, name: stored.name, gateway: 'stored', provider: 'stored', model: stored.model,
      inputCredits: 0, outputCredits: 0, inputCreditsPerMillion: stored.inputCreditsPerMillion, outputCreditsPerMillion: stored.outputCreditsPerMillion,
    };
    return { route, trace };
  }
  return {
    async view() {
      const stored = await storedChatRoutes();
      const settings = await storedSettings();
      const defaultAssignment = stored.find(assignment => assignment.id === settings.defaultRouteId) ?? stored[0];
      return { models: stored.map(assignment => ({
        id: assignment.id,
        name: assignment.name,
        description: settings.descriptions[assignment.id] ?? '',
        default: assignment.id === defaultAssignment?.id,
        relativeCost: `${assignment.inputCreditsPerMillion} / ${assignment.outputCreditsPerMillion}`,
        costUnit: 'million',
      })) };
    },
    async select(id?: string) {
      const stored = await storedChatRoutes();
      if (!stored.length) return undefined;
      const settings = await storedSettings();
      // A condensation or memory route id is never a chat choice, even if a client asks for it by id.
      const assignment = id === undefined ? stored.find(candidate => candidate.id === settings.defaultRouteId) ?? stored[0] : stored.find(candidate => candidate.id === id);
      return assignment ? storedSelection(assignment) : undefined;
    },
    async knownPreference(id?: string): Promise<{ id: string; routeId: string } | undefined> {
      if (!id) return undefined;
      const nonChat = await sql<{ id: string }>`select id from gaia_inference_route where id = ${id} and usage in ('condensation', 'memory')`.execute(database);
      if (nonChat.rows.length) return undefined;
      const attempted = await sql<{ id: string }>`select trace->>'id' as id from gaia_chat.model_attempt where trace->>'id' = ${id} limit 1`.execute(database);
      return attempted.rows[0] ? { id, routeId: id } : undefined;
    },
    // The conversational reserves, in the configured order. A stored chat assignment falls back to the
    // next stored chat assignment — possibly on another connection or service.
    async fallback(excludedRouteIds: string | string[], requiredBytes: number) {
      const excluded = new Set(Array.isArray(excludedRouteIds) ? excludedRouteIds : [excludedRouteIds]);
      const stored = await storedChatRoutes();
      if (!stored.length) return;
      const settings = await storedSettings();
      for (const id of settings.fallbackOrder) {
        const assignment = stored.find(candidate => candidate.id === id);
        if (assignment && !excluded.has(assignment.id) && requiredBytes <= defaultContextBytes) return storedSelection(assignment);
      }
    },
    async condensation() {
      const stored = await storedCondensationRoute();
      return stored ? storedSelection(stored) : undefined;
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
  await sql`create schema if not exists gaia_chat`.execute(database);
  await sql`create table if not exists gaia_chat.model_attempt (id uuid primary key, trace jsonb not null, generation_id text, occurred_at timestamptz not null default clock_timestamp())`.execute(database);
  await sql`alter table gaia_chat.model_attempt add column if not exists reported_model text`.execute(database);
}
