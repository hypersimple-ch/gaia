import type { Transaction } from 'kysely';
import type { TenantDatabase } from './store.js';

export function lockWorkspace(transaction: Transaction<TenantDatabase>, write: boolean) {
  const workspace = transaction.selectFrom('gaia_workspace').select('singleton').where('singleton', '=', true);
  return (write ? workspace.forUpdate() : workspace.forShare()).executeTakeFirst();
}
