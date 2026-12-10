import type { ReactNode } from "react";

/** Accessible disclosure panel with height transition on open and close. */
export function GaiaDisclosure({
  id,
  summary,
  open,
  selected,
  className,
  onToggle,
  children,
}: {
  id?: string;
  summary: ReactNode;
  open?: boolean;
  selected?: boolean;
  className?: string;
  onToggle?: (open: boolean) => void;
  children: ReactNode;
}) {
  return (
    <details
      id={id}
      className={className ? `gaia-disclosure ${className}` : "gaia-disclosure"}
      open={open}
      data-selected={selected ? "true" : undefined}
      onToggle={onToggle ? (event) => onToggle(event.currentTarget.open) : undefined}
    >
      <summary className="gaia-disclosure-summary">{summary}</summary>
      <div className="gaia-disclosure-body">{children}</div>
    </details>
  );
}
