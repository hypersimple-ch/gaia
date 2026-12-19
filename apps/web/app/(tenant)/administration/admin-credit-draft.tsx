"use client";

import { createContext, useContext, useEffect, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { flushSync } from "react-dom";
import { useUnsavedText } from "../../../lib/workspace-return";
import { creditLimitTyped, type CreditDraft } from "./credit-limit-draft";

const CreditDraftContext = createContext<[CreditDraft | null, Dispatch<SetStateAction<CreditDraft | null>>] | null>(null);

export function CreditDraftProvider({ children }: { children: ReactNode }) {
  const state = useState<CreditDraft | null>(null);
  const [draft, setDraft] = state;
  // A second press on « Administration » does not lead back while a limit typed would be lost (#335).
  useUnsavedText("creditLimit", creditLimitTyped(draft));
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
