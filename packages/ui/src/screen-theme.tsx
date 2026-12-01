"use client";

import { createContext, useContext, type CSSProperties, type ReactNode } from "react";

const ScreenTheme = createContext<CSSProperties | undefined>(undefined);

export function ScreenThemeProvider({ theme, children }: { theme?: CSSProperties; children: ReactNode }) {
  return <ScreenTheme.Provider value={theme}>{children}</ScreenTheme.Provider>;
}

export function useScreenTheme() {
  return useContext(ScreenTheme);
}
