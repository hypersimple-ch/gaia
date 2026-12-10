import { InputError, type WorkspaceStore } from '../src/workspaces.ts';

export type InstancePushResult = {
  slug: string;
  name: string;
  status: 'acknowledged' | 'failed';
  aborted?: number;
  error?: string;
};

// Fans out a connection operation (rotation or emergency disable) to every concerned tenant instance
// and aggregates acknowledgements: confirmed only when every instance succeeds (ADR 0001, ticket #218).
export async function fanOutConnectionOp(
  workspaces: WorkspaceStore,
  connectionId: string,
  apply: (slug: string) => Promise<{ aborted?: number } | void>,
): Promise<{ confirmed: boolean; results: InstancePushResult[] }> {
  const spaces = workspaces.spacesUsing({ connectionId });
  const results: InstancePushResult[] = [];
  for (const space of spaces) {
    try {
      const outcome = await apply(space.slug);
      results.push({
        slug: space.slug,
        name: space.name,
        status: 'acknowledged',
        ...(outcome && typeof outcome.aborted === 'number' ? { aborted: outcome.aborted } : {}),
      });
    } catch (error) {
      results.push({
        slug: space.slug,
        name: space.name,
        status: 'failed',
        error: error instanceof InputError ? error.message : 'Instance injoignable ou en erreur.',
      });
    }
  }
  return { confirmed: results.every((result) => result.status === 'acknowledged'), results };
}
