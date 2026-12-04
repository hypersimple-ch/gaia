"use client";

import { createContext, useContext, useEffect, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { flushSync } from "react-dom";

export type CreditDraft = {
  cycleId: string;
  previousBudgets: Record<string, number>;
  values: Record<string, string>;
  reason: string;
  pending: boolean;
  error: string;
};

const CreditDraftContext = createContext<[CreditDraft | null, Dispatch<SetStateAction<CreditDraft | null>>] | null>(null);
const NextCreditDraftContext = createContext<[CreditDraft | null, Dispatch<SetStateAction<CreditDraft | null>>] | null>(null);

export function CreditDraftProvider({ children }: { children: ReactNode }) {
  const state = useState<CreditDraft | null>(null);
  const nextState = useState<CreditDraft | null>(null);
  const [, setNextDraft] = nextState;
  const [, setDraft] = state;
  useEffect(() => {
    const clear = () => flushSync(() => { setDraft(null); setNextDraft(null); });
    window.addEventListener("pagehide", clear);
    return () => window.removeEventListener("pagehide", clear);
  }, [setDraft, setNextDraft]);
  return <CreditDraftContext.Provider value={state}><NextCreditDraftContext.Provider value={nextState}>{children}</NextCreditDraftContext.Provider></CreditDraftContext.Provider>;
}

export function useCreditDraft() {
  const context = useContext(CreditDraftContext);
  if (!context) throw new Error("CreditDraftProvider missing");
  return context;
}

export function useNextCreditDraft() {
  const context = useContext(NextCreditDraftContext);
  if (!context) throw new Error("CreditDraftProvider missing");
  return context;
}

export function creditDraftDelta(draft: CreditDraft | null, members: { id: string; budget: number }[], available: number) {
  const changes = draft ? Object.entries(draft.values).flatMap(([memberId, value]) => {
    const previousBudget = draft.previousBudgets[memberId];
    return value.trim() === "" || Number(value) === previousBudget ? [] : [{ memberId, previousBudget, budget: Number(value) }];
  }) : [];
  const remaining = changes.reduce((balance, { memberId, budget, previousBudget }) =>
    balance - budget + (members.find(member => member.id === memberId)?.budget ?? previousBudget), available);
  return { changes, remaining };
}
