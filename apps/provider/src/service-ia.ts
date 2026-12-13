import type { PublishedPrice } from './ai-services.ts';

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

/** The title line of a connection: its name, then how many espaces use it (« clé 1 · 2 espaces »). */
export function connectionTitle(connectionLabel: string, spacesCount: number): { name: string; scope: string } {
  const scope = spacesCount === 0 ? 'aucun espace' : spacesCount === 1 ? '1 espace' : `${spacesCount} espaces`;
  return { name: connectionLabel, scope };
}

// What a cell shows for an information the service does not communicate.
const notCommunicated = '—';

/** Said once under the title of the page: the cells only show « — ». */
export const notCommunicatedLegend = `« ${notCommunicated} » : information que le service ne communique pas.`;

/**
 * A line of a cell: its text, or what it shows with « — » for an information the service does not
 * communicate, and what a screen reader says in its place.
 */
export type CellLine = string | { shown: string; spoken: string };

/** What a cell of a model shows, line by line. */
export type ModelCell = { lines: CellLine[] };

const missing = (spoken: string, after = ''): CellLine => ({ shown: `${notCommunicated}${after}`, spoken });

/** What a service published of a model, as its table shows it. */
export type PublishedModel = {
  prices: readonly PublishedPrice[];
  capabilities: readonly string[];
  contextWindow: number | null;
  maxOutputTokens: number | null;
};

const directions = { input: 'entrée', output: 'sortie' } as const;

// How many of a unit make a million tokens: the price column reads per million tokens.
const perMillion: Record<string, number> = { per_token: 6, per_thousand_tokens: 3, per_million_tokens: 0 };

// An amount, as the service wrote it (digits, at most one point), times ten to the power `shift`: the point
// moves, so nothing is rounded.
function shifted(amount: string, shift: number): string {
  if (!shift) return amount;
  const [whole, fraction = ''] = amount.split('.');
  const digits = `${whole}${fraction.padEnd(shift, '0')}`;
  const point = whole.length + shift;
  const integer = digits.slice(0, point).replace(/^0+(?=\d)/, '') || '0';
  const decimals = digits.slice(point).replace(/0+$/, '');
  return decimals ? `${integer}.${decimals}` : integer;
}

// One line per direction, input first; a direction the service does not publish shows « — ».
function priceLines(prices: readonly PublishedPrice[]): CellLine[] {
  return (['input', 'output'] as const).map((direction) => {
    const price = prices.find((entry) => entry.direction === direction);
    if (!price) return missing(`${directions[direction]} non communiquée`, ` en ${directions[direction]}`);
    const shift = perMillion[price.unit];
    return shift === undefined
      ? `${price.amount} ${price.currency} par ${price.unit} en ${directions[direction]}`
      : `${shifted(price.amount, shift)} ${price.currency} en ${directions[direction]}`;
  });
}

// A number of tokens, grouped by thousands with a narrow no-break space, as Swiss French writes it. Written
// here rather than by Intl: the server and the browser hold different locale data, and must agree.
function tokenCount(count: number): string {
  return `${String(count).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} tokens`;
}

/** The columns of a model in the table of its connection, from what its service published. */
export function modelColumns(model: PublishedModel): Record<'price' | 'capabilities' | 'contextWindow' | 'maxOutputTokens', ModelCell> {
  return {
    price: { lines: model.prices.length ? priceLines(model.prices) : [missing('non communiqué')] },
    capabilities: { lines: [model.capabilities.length ? model.capabilities.join(', ') : missing('non communiquées')] },
    contextWindow: { lines: [model.contextWindow === null ? missing('non communiquée') : tokenCount(model.contextWindow)] },
    maxOutputTokens: { lines: [model.maxOutputTokens === null ? missing('non communiquée') : tokenCount(model.maxOutputTokens)] },
  };
}

/** Beyond this many discovered models, a connection offers a field to filter them. */
export const discoveredFilterThreshold = 8;

/** The discovered models a table shows under the line that counts them, and whether they can be filtered. */
export type DiscoveredGroup<Model> = { title: string; filterable: boolean; shown: Model[] };

/**
 * The discovered models of a connection it has not pre-registered yet, shown in its table under one line
 * that counts them; beyond `discoveredFilterThreshold`, they can be filtered by identifier. None: no group.
 */
export function discoveredGroup<Model extends { id: string }>(
  discovered: readonly Model[],
  registered: readonly { modelId: string }[],
  filter = '',
): DiscoveredGroup<Model> | undefined {
  const known = new Set(registered.map(({ modelId }) => modelId));
  const offered = discovered.filter(({ id }) => !known.has(id));
  if (!offered.length) return undefined;
  const filterable = offered.length > discoveredFilterThreshold;
  const needle = filterable ? filter.trim().toLocaleLowerCase('fr') : '';
  return {
    title: `Découverts, pas encore préenregistrés (${offered.length})`,
    filterable,
    shown: needle ? offered.filter(({ id }) => id.toLocaleLowerCase('fr').includes(needle)) : offered,
  };
}

const swissDate = new Intl.DateTimeFormat('fr-CH', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Zurich' });

/** The alert line under a pre-registered model the last successful discovery no longer listed. */
export function missingModelWarning(modelId: string, missingSince: string | null): string {
  const since = missingSince ? ` le ${swissDate.format(new Date(missingSince))}` : '';
  return `${modelId} a disparu du service${since} : ses affectations restent, mais aucune nouvelle affectation ne peut le choisir.`;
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
