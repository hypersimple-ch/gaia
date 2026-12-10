import type { ReactNode } from "react";

export type GaiaBreadcrumbItem = {
  label: string;
  href?: string;
  current?: boolean;
};

/** Structural breadcrumb trail with an optional trailing navigation link. */
export function GaiaBreadcrumb({
  items,
  action,
  label = "Fil d’Ariane",
}: {
  items: GaiaBreadcrumbItem[];
  action?: ReactNode;
  label?: string;
}) {
  return (
    <div className="gaia-breadcrumb-bar">
      <nav className="gaia-breadcrumb" aria-label={label}>
        <ol>
          {items.map((item, index) => (
            <li key={`${item.label}-${index}`}>
              {item.href ? (
                <a href={item.href} aria-current={item.current ? "page" : undefined}>
                  {item.label}
                </a>
              ) : (
                <span aria-current={item.current ? "page" : undefined}>{item.label}</span>
              )}
            </li>
          ))}
        </ol>
      </nav>
      {action}
    </div>
  );
}
