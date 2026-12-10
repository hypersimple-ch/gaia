import type { ReactNode } from "react";

/** Compact pill badge for status or category labels. */
export function GaiaBadge({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={className ? `gaia-badge ${className}` : "gaia-badge"}>{children}</span>;
}

/** Inline monospace code pill for technical identifiers such as model IDs. */
export function GaiaCode({ children, className }: { children: ReactNode; className?: string }) {
  return <code className={className ? `gaia-code-badge ${className}` : "gaia-code-badge"}>{children}</code>;
}
