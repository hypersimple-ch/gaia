"use client";

import { useEffect } from "react";

// Marks the page as ready once React has hydrated it: the test waits for it before it acts.
export function Ready() {
  useEffect(() => { document.body.dataset.benchReady = ""; }, []);
  return null;
}
