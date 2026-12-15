import type { ReactNode } from "react";

/**
 * Horizontal settings row with optional leading pictogram circle, title, body content,
 * and right-aligned action controls (DESIGN.md, settings-row).
 */
export function GaiaSettingsRow({ icon, title, children, actions, className }: {
  icon?: ReactNode;
  title: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={className ? `gaia-settings-row ${className}` : "gaia-settings-row"}>
      {icon && <span className="gaia-settings-row-icon" aria-hidden="true">{icon}</span>}
      <div className="gaia-settings-row-body">
        <div className="gaia-settings-row-title">{title}</div>
        {children && <div className="gaia-settings-row-content">{children}</div>}
      </div>
      {actions && <div className="gaia-settings-row-actions">{actions}</div>}
    </div>
  );
}
