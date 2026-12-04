import { randomUUID, createHash } from 'node:crypto';
import { sql, type Kysely } from 'kysely';
import { z } from 'zod';
import type { TenantDatabase } from './store.js';

// Routes are a deployment allowlist, not provider-supplied URLs or model aliases.
// Client routes remain inactive until their capability and deployment are justified.
export const developmentRoute = {
  id: 'development-flash', gateway: 'openrouter', provider: 'deepinfra/fp8',
  model: 'deepseek/deepseek-v4.1-flash-20260910', inputCredits: 1, outputCredits: 2,
  maxPrice: { prompt: 1, completion: 2 },
} as const;
const testRoute = {
  id: 'test-alternate', gateway: 'loopback', provider: 'fixture', model: 'fixture/alternate-20261204',
  inputCredits: 2, outputCredits: 4, maxPrice: { prompt: 2, completion: 4 },
} as const;
type Route = typeof developmentRoute | typeof testRoute;
const routeFingerprint = (route: Route) => createHash('sha256').update(JSON.stringify(route)).digest('hex');
const configuredModel = z.object({ name: z.string().trim().min(1).max(120), description: z.string().trim().min(1).max(300), routeId: z.string().min(1).max(120), fingerprint: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const approval = z.object({ approve: z.literal(true), expectedRevision: z.string(), defaultName: z.string(), models: z.array(configuredModel).max(20), actor: z.string().email().max(254).optional() }).strict();
export type ModelTrace = { id: string; name: string; gateway: string; provider: string; model: string; inputCredits: number; outputCredits: number; maxPrice: Route['maxPrice']; generationId?: string };
type Entry = z.infer<typeof configuredModel> & { id: string };
type Catalogue = { revision: string; defaultName: string; models: Entry[]; approvedBy?: string; approvedAt?: string };
// #33's explicitly opted-in development route is the initial approved catalogue.
const initial: Catalogue = { revision: 'initial-development', defaultName: 'Gaia Flash', models: [{ id: 'initial-development-flash', name: 'Gaia Flash', description: 'Rédaction, traduction et synthèse rapide.', routeId: developmentRoute.id, fingerprint: 'd9dff5eee19cd0cac5660ff5b8c3fe977f3c3aa82b3425243b1bde5d0a80b064' }] };

export type SelectedModel = { route: Route; trace: ModelTrace };

export function modelCatalogue(database: Kysely<TenantDatabase>) {
  const test = process.env.NODE_ENV === 'test' && Boolean(process.env.GAIA_TEST_INFERENCE_URL);
  const enabled = test || process.env.NODE_ENV === 'development' && Boolean(process.env.GAIA_DEV_OPENROUTER_KEY);
  const routes: readonly Route[] = enabled ? test ? [developmentRoute, testRoute] : [developmentRoute] : [];
  const routeFor = (entry: Entry) => routes.find(route => route.id === entry.routeId && routeFingerprint(route) === entry.fingerprint);
  async function read(): Promise<Catalogue> {
    const result = await sql<{ catalogue: Catalogue }>`select catalogue from gaia_model_catalogue where singleton`.execute(database);
    return result.rows[0]?.catalogue ?? initial;
  }
  function trace(entry: Entry, route: Route): ModelTrace {
    return { id: entry.id, name: entry.name, gateway: test ? 'loopback' : route.gateway, provider: route.provider, model: route.model, inputCredits: route.inputCredits, outputCredits: route.outputCredits, maxPrice: route.maxPrice };
  }
  return {
    async view() {
      const catalogue = await read();
      const entries = catalogue.models.flatMap(entry => {
        const route = routeFor(entry);
        return route ? [{ id: entry.id, name: entry.name, description: entry.description, default: entry.name === catalogue.defaultName, relativeCost: `${route.inputCredits} / ${route.outputCredits}` }] : [];
      });
      return { models: entries };
    },
    async providerView() { return { ...await read(), routes: routes.map(route => ({ ...route, fingerprint: routeFingerprint(route) })) }; },
    async approve(value: unknown) {
      const parsed = approval.safeParse(value);
      if (!parsed.success) return 'invalid_request' as const;
      const { expectedRevision, defaultName, models } = parsed.data;
      if (new Set(models.map(model => model.name.toLocaleLowerCase('fr'))).size !== models.length ||
        (models.length ? !models.some(model => model.name === defaultName) : defaultName !== '') ||
        models.some(model => !routes.some(route => route.id === model.routeId && routeFingerprint(route) === model.fingerprint))) return 'invalid_request' as const;
      return database.transaction().execute(async transaction => {
        await sql`select pg_advisory_xact_lock(452193371749548322::bigint)`.execute(transaction);
        const result = await sql<{ catalogue: Catalogue }>`select catalogue from gaia_model_catalogue where singleton`.execute(transaction);
        const previous = result.rows[0]?.catalogue ?? initial;
        if (previous.revision !== expectedRevision) return 'catalogue_conflict' as const;
        const catalogue: Catalogue = { revision: randomUUID(), defaultName, approvedBy: parsed.data.actor ?? 'provider-api', approvedAt: new Date().toISOString(), models: models.map(model => {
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
      const catalogue = await read();
      const entry = id === undefined ? catalogue.models.find(model => model.name === catalogue.defaultName) : catalogue.models.find(model => model.id === id);
      const route = entry && routeFor(entry);
      return entry && route ? { route, trace: trace(entry, route) } : undefined;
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
