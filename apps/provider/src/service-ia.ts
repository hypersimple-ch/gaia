/** Returns the first string value from a Next.js search parameter. */
export function firstParam(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' ? value : Array.isArray(value) ? value[0] : undefined;
}

/** Builds the Service IA registry URL, optionally targeting a named connection. */
export function serviceIaHref(connectionId?: string): string {
  if (!connectionId) return '/service-ia';
  return `/service-ia?connexion=${encodeURIComponent(connectionId)}`;
}

/** Builds the anchored Service IA registry URL targeting a specific named connection. */
export function serviceIaConnectionHref(connectionId: string): string {
  return `${serviceIaHref(connectionId)}#connexion-${encodeURIComponent(connectionId)}`;
}

type ServiceSummary<Connection extends { id: string; label: string }> = {
  id: string;
  label: string;
  connections: Connection[];
};

/** Resolves the requested `?connexion=` query parameter to its service and connection. */
export function selectedConnection<
  Service extends ServiceSummary<Connection>,
  Connection extends { id: string; label: string },
>(services: Service[], rawConnexion: string | string[] | undefined): { service: Service; connection: Connection } | undefined {
  const id = firstParam(rawConnexion);
  if (!id) return undefined;
  for (const service of services) {
    const connection = service.connections.find((entry) => entry.id === id);
    if (connection) return { service, connection };
  }
  return undefined;
}

/** Formats the `<summary>` line for a connection with its count of concerned spaces. */
export function connectionSummaryText(connectionLabel: string, spacesCount: number): string {
  if (spacesCount === 0) return `${connectionLabel} · aucun espace concerné`;
  if (spacesCount === 1) return `${connectionLabel} · 1 espace concerné`;
  return `${connectionLabel} · ${spacesCount} espaces concernés`;
}

/** Computes which connections start expanded: the targeted one if known, otherwise those in use. */
export function initialOpenConnections<
  Service extends { connections: { id: string; spaces: readonly unknown[] }[] },
>(services: Service[], selectedConnectionId?: string): Set<string> {
  if (selectedConnectionId && services.some((service) => service.connections.some((connection) => connection.id === selectedConnectionId))) {
    return new Set([selectedConnectionId]);
  }
  return new Set(
    services.flatMap((service) =>
      service.connections.filter((connection) => connection.spaces.length > 0).map((connection) => connection.id)),
  );
}

/** Formats an unambiguous service + named connection label. */
export function connectionChoiceLabel(serviceLabel: string, connectionLabel: string): string {
  return `${serviceLabel} / ${connectionLabel}`;
}

/** Describes the inter-space scope (or unused status) of replacing a connection's key before validation. */
export function keyReplacementScopeText(connectionLabel: string, spaces: readonly { name: string }[]): string {
  if (spaces.length === 0) {
    return `Connexion ${connectionLabel} : aucun espace n’utilise actuellement cette connexion.`;
  }
  if (spaces.length === 1) {
    return `Portée inter-espaces — connexion ${connectionLabel} : cette action remplace la clé pour l’espace ${spaces[0].name}.`;
  }
  return `Portée inter-espaces — connexion ${connectionLabel} : cette action remplace la clé pour les espaces ${spaces.map((space) => space.name).join(', ')}.`;
}
