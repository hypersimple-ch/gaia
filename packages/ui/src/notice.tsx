import type { ReactNode } from "react";

export function Pictogram({ name, className, children }: {
  name: string;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <svg className={className} width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <use href={`/icons.svg#${name}`} />
      {children}
    </svg>
  );
}

export function Notice({ error, children }: { error?: boolean; children: ReactNode }) {
  return (
    <p className="notice" data-error={error || undefined} role={error ? "alert" : "status"}>
      <Pictogram name={error ? "alerte" : "coche"} className="auth-pictogram notice-icon" />
      <span>{children}</span>
    </p>
  );
}
