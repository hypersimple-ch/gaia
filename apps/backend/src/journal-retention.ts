import { type Kysely, sql } from 'kysely';
import type { TenantDatabase } from './store.js';

export const adminJournalCutoff = sql<Date>`statement_timestamp() - interval '2160 hours'`;

export async function purgeExpiredAdminEvents(database: Kysely<TenantDatabase>) {
  await database.deleteFrom('gaia_journal.gaia_admin_event')
    .where('occurred_at', '<=', adminJournalCutoff).execute();
}
