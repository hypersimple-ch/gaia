import { type Transaction, sql } from 'kysely';
import type { TenantDatabase } from './store.js';

export async function migrateCreditLimits(transaction: Transaction<TenantDatabase>) {
  await sql`create table if not exists gaia_schema_feature_migration (name text primary key)`.execute(transaction);
  const installed = await sql`insert into gaia_schema_feature_migration (name)
    values ('credit-limits') on conflict do nothing returning name`.execute(transaction);
  if (!installed.rows.length) return false;
  await sql`alter table gaia_member add column if not exists credit_limit integer check (credit_limit >= 0)`.execute(transaction);
  await sql`drop table if exists gaia_credit_next_allocation`.execute(transaction);
  await sql`drop table if exists gaia_credit_allocation`.execute(transaction);
  await sql`alter table if exists gaia_credit_renewal drop column if exists planned`.execute(transaction);
  return true;
}
