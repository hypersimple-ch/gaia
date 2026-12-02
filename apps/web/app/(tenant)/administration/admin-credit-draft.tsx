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

export function CreditDraftProvider({ children }: { children: ReactNode }) {
  const state = useState<CreditDraft | null>(null);
  const [, setDraft] = state;
  useEffect(() => {
    const clear = () => flushSync(() => setDraft(null));
    window.addEventListener("pagehide", clear);
    return () => window.removeEventListener("pagehide", clear);
  }, [setDraft]);
  return <CreditDraftContext.Provider value={state}>{children}</CreditDraftContext.Provider>;
}

export function useCreditDraft() {
  const context = useContext(CreditDraftContext);
  if (!context) throw new Error("CreditDraftProvider missing");
  return context;
}
