// Whether the sidebar of the application is folded into its rail (#326): a preference the browser keeps in a
// cookie of its own, with nothing sensitive in it and nothing kept per account. The browser writes it; the
// server only reads it, so that the page arrives already folded. The console keeps its own.
const cookieName = "gaia_app_sidebar";
const folded = "collapsed";

/** Read on the server, in the Cookie header of the request. */
export function sidebarCollapsedIn(cookieHeader: string | null): boolean {
  return (cookieHeader ?? "").split(";").some(pair => pair.trim() === `${cookieName}=${folded}`);
}

/** Written in the browser, for a year, when the button of the bar is pressed. */
export function rememberSidebarCollapsed(collapsed: boolean) {
  document.cookie = `${cookieName}=${collapsed ? folded : "open"}; Path=/; Max-Age=31536000; SameSite=Lax`;
}
