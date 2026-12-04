import { type Transaction, sql } from 'kysely';
import type { TenantDatabase } from './store.js';

export async function migrateCreditRenewal(transaction: Transaction<TenantDatabase>) {
  // Named migrations are independent of the historical integer sequence and of one another.
  await sql`create table if not exists gaia_schema_feature_migration (name text primary key)`.execute(transaction);
  const installed = await sql`insert into gaia_schema_feature_migration (name)
    values ('credit-renewal') on conflict do nothing returning name`.execute(transaction);
  if (!installed.rows.length) return false;
  await sql`create table if not exists gaia_credit_renewal (
    cycle_id uuid primary key references gaia_credit_cycle (id),
    initial_envelope integer not null check (initial_envelope >= 0),
    recurring integer not null check (recurring >= 0),
    next_envelope integer not null check (next_envelope >= 0),
    renewal_day integer not null check (renewal_day between 1 and 31),
    planned boolean not null default false
  )`.execute(transaction);
  await sql`create table if not exists gaia_credit_next_allocation (
    cycle_id uuid not null references gaia_credit_renewal (cycle_id),
    user_id text not null,
    budget integer not null check (budget >= 0),
    primary key (cycle_id, user_id)
  )`.execute(transaction);
  await sql`insert into gaia_credit_renewal (cycle_id, initial_envelope, recurring, next_envelope, renewal_day)
    select id, envelope, envelope, envelope, extract(day from ends_on)::int from gaia_credit_cycle
    order by starts_on desc limit 1 on conflict do nothing`.execute(transaction);
  // A renewal anchored to the 31st may end on March 31 after a February 28 start.
  await sql`alter table gaia_credit_cycle drop constraint if exists gaia_credit_cycle_check,
    add constraint gaia_credit_cycle_check check (ends_on > starts_on and ends_on <= starts_on + 31)`.execute(transaction);
  return true;
}
