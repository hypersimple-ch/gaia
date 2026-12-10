import { type Transaction, sql } from 'kysely';
import type { TenantDatabase } from './store.js';

// Fractional AI credits (ticket #216): usage is stored in exact microcredits (1e-6 credit), so a call
// is never rounded up. Existing whole-credit rows are scaled by 1e6, keeping every past settlement exact.
export async function migrateFractionalCreditUsage(transaction: Transaction<TenantDatabase>) {
  // Named migrations are independent of the historical integer sequence and of one another.
  await sql`create table if not exists gaia_schema_feature_migration (name text primary key)`.execute(transaction);
  const installed = await sql`insert into gaia_schema_feature_migration (name)
    values ('credit-usage-microcredits') on conflict do nothing returning name`.execute(transaction);
  if (!installed.rows.length) return;
  // Fresh installations already create the microcredit columns; only legacy whole-credit rows need scaling.
  const legacy = await sql`select 1 from information_schema.columns
    where table_name = 'gaia_credit_usage' and column_name = 'weighted_credits'`.execute(transaction);
  if (!legacy.rows.length) return;
  await sql`alter table gaia_credit_usage
    alter column weighted_credits type numeric(26,6) using (weighted_credits::numeric * 1000000),
    alter column charged type numeric(26,6) using (charged::numeric * 1000000)`.execute(transaction);
  await sql`alter table gaia_credit_usage rename column weighted_credits to weighted_microcredits`.execute(transaction);
  await sql`alter table gaia_credit_usage rename column charged to charged_microcredits`.execute(transaction);
}
