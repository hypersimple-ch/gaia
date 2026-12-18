export type CreditDraft = {
  cycleId: string;
  previousLimits: Record<string, number | null>;
  values: Record<string, string>;
  pending: boolean;
  error: string;
};

export const MAX_CREDIT_LIMIT = 2_147_483_647;

export function parseCreditLimit(value: string): number | null | undefined {
  const trimmed = value.trim();
  if (trimmed === "") return null;
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > MAX_CREDIT_LIMIT) return undefined;
  return parsed;
}

export function creditLimitChanges(draft: CreditDraft | null) {
  if (!draft) return [];
  return Object.entries(draft.values).flatMap(([memberId, value]) => {
    const previousLimit = draft.previousLimits[memberId] ?? null;
    const limit = parseCreditLimit(value);
    return limit === undefined || limit === previousLimit ? [] : [{ memberId, previousLimit, limit }];
  });
}

/**
 * A credit limit is in progress: a value typed, valid or not, that leaving the page would lose. The limits
 * opened to be changed with nothing typed yet lose nothing.
 */
export function creditLimitTyped(draft: CreditDraft | null) {
  return draft !== null && Object.keys(draft.values).length > 0;
}
