import type { ReactNode } from "react";

/** Left-aligned, borderless empty state following DESIGN.md ("États vides"). */
export function GaiaEmptyState({
  title,
  description,
  action,
  className,
}: {
  title: string;
  description: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={className ? `gaia-empty-state ${className}` : "gaia-empty-state"}>
      <p className="gaia-empty-state-title">{title}</p>
      <p className="gaia-empty-state-description">{description}</p>
      {action && <div className="gaia-empty-state-action">{action}</div>}
    </div>
  );
}
