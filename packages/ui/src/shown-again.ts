"use client";

import { useEffect, useRef } from "react";

/**
 * The browser shows the page again as it kept it (its Back or Forward button): no script runs again, and what
 * the page read when it opened may be out of date. `onShownAgain` reads it again.
 */
export function useShownAgain(onShownAgain: () => void) {
  const latest = useRef(onShownAgain);
  latest.current = onShownAgain;
  useEffect(() => {
    const listen = (event: PageTransitionEvent) => { if (event.persisted) latest.current(); };
    window.addEventListener("pageshow", listen);
    return () => window.removeEventListener("pageshow", listen);
  }, []);
}
