// Where one was, in the console (DESIGN.md, « Barre latérale repliée », #335): a second press on the command
// of the page shown leads back to the page before. The pages a second press leaves are the three of the
// sidebar; on a fiche d’espace, « Espaces » opens the list, as before.

/** A page of the sidebar, named as its command. */
export type ConsolePage = 'espaces' | 'service-ia' | 'avis';

const pages: Record<string, ConsolePage> = { '/': 'espaces', '/service-ia': 'service-ia', '/avis': 'avis' };

/** The page of the sidebar an address shows, if it is one: whatever follows « ? » shows the same page. */
export function consolePageOf(pathname: string): ConsolePage | undefined {
  return Object.hasOwn(pages, pathname) ? pages[pathname] : undefined;
}

/**
 * Where a second press leads on a page reached directly (a link, a bookmark): « Service IA » and « Avis » lead
 * to « Espaces », the first page of the console; on « Espaces » nothing happens.
 */
export function directReturnOf(page: ConsolePage): string | undefined {
  return page === 'espaces' ? undefined : '/';
}
