import type { ReactNode } from "react";

export type PictogramName =
  | "memoire" | "admin" | "reglages" | "chevrons" | "sortie" | "plus" | "loupe" | "haut" | "bas"
  | "copier" | "refaire" | "gauche" | "droite" | "chevron" | "plus3" | "crayon" | "corbeille"
  | "doc" | "tableau" | "courriel" | "conv" | "lien" | "coche" | "demi" | "croix" | "alerte"
  | "info" | "oeil" | "cadenas" | "trombone" | "dossier" | "cle" | "retour" | "avis" | "barre";

export function Pictogram({ name, className, children }: {
  name: PictogramName;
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

export function Notice({ error, info, note, children }: { error?: boolean; info?: boolean; note?: boolean; children: ReactNode }) {
  const role = error ? "alert" : note ? "note" : "status";
  const icon = error ? "alerte" : info || note ? "info" : "coche";
  return (
    <p className="notice" data-error={error || undefined} data-note={note || undefined} role={role}>
      <Pictogram name={icon} className="auth-pictogram notice-icon" />
      <span>{children}</span>
    </p>
  );
}
