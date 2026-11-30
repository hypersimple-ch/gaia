import { getMigrations } from 'better-auth/db/migration';
import { type Kysely, sql } from 'kysely';
import { authOptions } from './auth.js';
import type { TenantDatabase } from './store.js';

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
        logo_url text not null,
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
    // A public-only export can already carry v4 even though the live journal was not exported.
    const journal = await sql<{ present: boolean }>`
      select to_regclass('gaia_journal.gaia_admin_event') is not null as present`.execute(transaction);
    if (!journal.rows[0].present) {
      await sql`create schema if not exists gaia_journal`.execute(transaction);
      await sql`create table gaia_journal.gaia_admin_event (
        id uuid primary key default gen_random_uuid(),
        occurred_at timestamptz not null default clock_timestamp(),
        actor_email text not null,
        action text not null check (action in (
          'invitation_created', 'invitation_resent', 'invitation_cancelled',
          'invitation_rights_changed', 'invitation_accepted', 'member_rights_changed'
        )),
        target_email text not null
      )`.execute(transaction);
      await sql`create index on gaia_journal.gaia_admin_event (occurred_at, id)`.execute(transaction);
    }
  });
}
