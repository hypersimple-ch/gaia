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
    } else {
      return;
    }
    await transaction.insertInto('gaia_schema_migration').values({ version: 2 }).execute();
  });
}
