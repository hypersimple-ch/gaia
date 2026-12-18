import { getMigrations } from 'better-auth/db/migration';
import { type Kysely, sql } from 'kysely';
import { authOptions } from './auth.js';
import { migrateFeedback, migrateFeedbackMessages } from './feedback.js';
import { migrateGoogleTools } from './google-tools.js';
import { migrateBrandLogos, migrateBrandShowName } from './logo.js';
import type { TenantDatabase } from './store.js';
import { migrateChatState } from './chat-store.js';
import { migrateCreditRenewal } from './credit-renewal-migration.js';
import { migrateCreditLimits } from './credit-limits-migration.js';
import { migrateFractionalCreditUsage } from './credit-usage-migration.js';
import { migrateChatCatalogue, migrateInferenceAssignments, migrateInferenceConnectionDisable, migrateInferenceConnections, migrateInferenceRouteApprovals, migrateInferenceRouteLimits, migrateInferenceSingletonUsages, migrateModelAttempts } from './inference.js';

const adminEventActionCheck = sql`check (action in (
  'invitation_created', 'invitation_resent', 'invitation_cancelled',
  'invitation_rights_changed', 'invitation_accepted', 'member_rights_changed', 'member_limit_changed',
  'credit_envelope_changed'
))`;

export async function migrate(database: Kysely<TenantDatabase>, origin: string, secret: string) {
  await database.transaction().execute(async (transaction) => {
    // Serialize schema changes when more than one process starts against the tenant database.
    await sql`select pg_advisory_xact_lock(452193371749548321::bigint)`.execute(transaction);
    const authMigration = await getMigrations(authOptions(transaction, origin, secret));
    await authMigration.runMigrations();

    await sql`create table if not exists gaia_schema_migration (version integer primary key)`.execute(transaction);
    const installed = await transaction.selectFrom('gaia_schema_migration').select('version')
      .orderBy('version', 'desc').executeTakeFirst();

    if (!installed) {
      await sql`create table gaia_workspace (
        singleton boolean primary key default true check (singleton),
        name text not null,
        color text not null,
        admin_email text not null,
        invitation_nonce text not null,
        invitation_expires_at timestamptz not null default (clock_timestamp() + interval '336 hours'),
        invitation_consumed_at timestamptz
      )`.execute(transaction);
      await sql`create table gaia_member (
        user_id text primary key references "user" (id) on delete cascade,
        role text not null check (role in ('admin'))
      )`.execute(transaction);
    } else if (installed.version === 1) {
      await sql`alter table gaia_workspace drop column radius`.execute(transaction);
    }
    if (!installed || installed.version < 2) {
      await transaction.insertInto('gaia_schema_migration').values({ version: 2 }).execute();
    }
    if (!installed || installed.version < 3) {
      await sql`alter table gaia_member
        drop constraint gaia_member_role_check,
        add check (role in ('admin', 'member')),
        add column designer boolean not null default false,
        add column budget integer not null default 0 check (budget >= 0)`.execute(transaction);
      await sql`create table gaia_invitation (
        id uuid primary key default gen_random_uuid(),
        email text not null unique,
        role text not null check (role in ('admin', 'member')),
        designer boolean not null,
        token_hash text not null unique,
        sent_at timestamptz not null,
        expires_at timestamptz not null
      )`.execute(transaction);
      await transaction.insertInto('gaia_schema_migration').values({ version: 3 }).execute();
    }
    if (!installed || installed.version < 4) {
      // Supported archives select only public; keep the live journal outside that scope.
      await sql`create schema if not exists gaia_journal`.execute(transaction);
      await sql`alter table if exists public.gaia_admin_event set schema gaia_journal`.execute(transaction);
      await transaction.insertInto('gaia_schema_migration').values({ version: 4 }).execute();
    }
    if (!installed || installed.version < 5) {
      await sql`create table gaia_credit_cycle (
        id uuid primary key default gen_random_uuid(),
        starts_on date not null,
        ends_on date not null,
        envelope integer not null check (envelope >= 0),
        check (starts_on < ends_on and ends_on <= (starts_on + interval '1 month')::date),
        exclude using gist (daterange(starts_on, ends_on) with &&)
      )`.execute(transaction);
      await sql`create table gaia_credit_allocation (
        cycle_id uuid not null references gaia_credit_cycle (id),
        user_id text not null,
        budget integer not null check (budget >= 0),
        primary key (cycle_id, user_id)
      )`.execute(transaction);
      // Usage outlives a member account and carries no conversation or other private content.
      // Amounts are exact microcredits (1e-6 credit): no per-call rounding (ticket #216).
      await sql`create table gaia_credit_usage (
        event_id uuid primary key,
        cycle_id uuid not null references gaia_credit_cycle (id),
        user_id text not null,
        model text not null,
        weighted_microcredits numeric(26,6) not null check (weighted_microcredits > 0),
        charged_microcredits numeric(26,6) not null check (charged_microcredits between 0 and weighted_microcredits),
        occurred_at timestamptz not null default clock_timestamp()
      )`.execute(transaction);
      await sql`create index on gaia_credit_usage (cycle_id, user_id)`.execute(transaction);
      await sql`create table gaia_credit_alert (
        id uuid primary key default gen_random_uuid(),
        cycle_id uuid not null references gaia_credit_cycle (id),
        scope text not null check (scope in ('individual', 'company')),
        subject text not null,
        check ((scope = 'company') = (subject = '')),
        unique (cycle_id, scope, subject)
      )`.execute(transaction);
      await sql`create table gaia_credit_alert_ack (
        alert_id uuid not null references gaia_credit_alert (id),
        user_id text not null,
        primary key (alert_id, user_id)
      )`.execute(transaction);
      await sql`alter table gaia_member drop column budget`.execute(transaction);
      await transaction.insertInto('gaia_schema_migration').values({ version: 5 }).execute();
    }
    // A public-only export can carry the current schema version without the live journal.
    const journal = await sql<{ present: boolean }>`
      select to_regclass('gaia_journal.gaia_admin_event') is not null as present`.execute(transaction);
    if (!journal.rows[0].present) {
      await sql`create schema if not exists gaia_journal`.execute(transaction);
      await sql`create table gaia_journal.gaia_admin_event (
        id uuid primary key default gen_random_uuid(),
        occurred_at timestamptz not null default clock_timestamp(),
        actor_email text not null,
        action text not null ${adminEventActionCheck},
        target_email text not null
      )`.execute(transaction);
      await sql`create index on gaia_journal.gaia_admin_event (occurred_at, id)`.execute(transaction);
    } else if (!installed || installed.version < 5) {
      await sql`alter table gaia_journal.gaia_admin_event
        drop constraint gaia_admin_event_action_check,
        add constraint gaia_admin_event_action_check ${adminEventActionCheck}`.execute(transaction);
    }
    if (!installed || installed.version < 7) {
      await sql`alter table gaia_member add column google_subject text unique`.execute(transaction);
      await transaction.insertInto('gaia_schema_migration').values({ version: 7 }).execute();
    }
    if (!installed || installed.version < 8) {
      await sql`alter table gaia_workspace
        add column google_login_enabled boolean not null default false,
        add column google_login_revision integer not null default 0 check (google_login_revision >= 0)`.execute(transaction);
      await transaction.insertInto('gaia_schema_migration').values({ version: 8 }).execute();
    }
    await migrateModelAttempts(transaction);
    await sql`create table if not exists gaia_schema_feature_migration (name text primary key)`.execute(transaction);
    const legacyCatalogueDropped = await sql`insert into gaia_schema_feature_migration (name)
      values ('drop-legacy-model-catalogue') on conflict do nothing returning name`.execute(transaction);
    if (legacyCatalogueDropped.rows.length) {
      await sql`drop table if exists gaia_model_catalogue_approval, gaia_model_catalogue`.execute(transaction);
    }
    await migrateChatState(transaction);
    await migrateInferenceConnections(transaction);
    await migrateInferenceAssignments(transaction);
    await migrateChatCatalogue(transaction);
    await migrateInferenceSingletonUsages(transaction);
    await migrateInferenceRouteApprovals(transaction);
    await migrateInferenceConnectionDisable(transaction);
    await migrateInferenceRouteLimits(transaction);
    await migrateFractionalCreditUsage(transaction);
    await migrateFeedback(transaction);
    await migrateFeedbackMessages(transaction);
    await migrateGoogleTools(transaction);
    await migrateBrandLogos(transaction);
    await migrateBrandShowName(transaction);
    const renewalMigrated = await migrateCreditRenewal(transaction);
    const limitsMigrated = await migrateCreditLimits(transaction);
    if (renewalMigrated || limitsMigrated) {
      await sql`alter table gaia_journal.gaia_admin_event
        drop constraint gaia_admin_event_action_check,
        add constraint gaia_admin_event_action_check ${adminEventActionCheck}`.execute(transaction);
    }
  });
}
