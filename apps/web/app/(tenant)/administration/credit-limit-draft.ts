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
