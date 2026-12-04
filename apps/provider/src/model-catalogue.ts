export type CatalogueRoute = { id: string; gateway: string; provider: string; model: string; inputCredits: number; outputCredits: number; contextBytes: number; fingerprint: string };
export type CatalogueEntry = { id: string; name: string; description: string; routeId: string; fingerprint: string };
export type ProviderCatalogue = { revision: string; defaultName: string; models: CatalogueEntry[]; routes: CatalogueRoute[]; fallbackNames?: string[]; condensationRoute?: CatalogueRoute; condensationFingerprint?: string; approvedBy?: string; approvedAt?: string };
