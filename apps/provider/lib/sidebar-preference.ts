// Whether the sidebar of the console is folded into its rail (#326): a preference the browser keeps in a
// cookie of its own, with nothing sensitive in it and nothing kept per account. The browser writes it; the
// server only reads it, so that the page arrives already folded. The application keeps its own, under another
// name: folding one bar never folds the other, even where both are served by the same host.
const cookieName = 'gaia_provider_sidebar';
const folded = 'collapsed';

/** Read on the server, in the Cookie header of the request. */
export function sidebarCollapsedIn(cookieHeader: string | null): boolean {
  return (cookieHeader ?? '').split(';').some((pair) => pair.trim() === `${cookieName}=${folded}`);
}

/** Written in the browser, for a year, when the button of the bar is pressed. */
export function rememberSidebarCollapsed(collapsed: boolean) {
  document.cookie = `${cookieName}=${collapsed ? folded : 'open'}; Path=/; Max-Age=31536000; SameSite=Lax`;
}
