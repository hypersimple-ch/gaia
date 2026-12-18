// Whether a sidebar is folded into its rail (DESIGN.md, « Barre latérale repliée », #326): a preference the
// browser keeps in a cookie, with nothing sensitive in it and nothing kept per account. The browser writes it;
// the server only reads it, so that the page arrives already folded.

const folded = "collapsed";

/**
 * The preference of one bar, kept in the cookie `cookieName`: each application gives its own name, so that
 * folding one bar never folds another, even where both are served by the same host.
 *
 * - `collapsedIn(cookieHeader)`: read on the server, in the Cookie header of the request.
 * - `collapsed()`: read in the browser, as it keeps it now.
 * - `remember(collapsed)`: written in the browser, for a year, when the button of the bar is pressed.
 */
export function createSidebarPreference(cookieName: string, browser: () => { cookie: string } = () => document) {
  const collapsedIn = (cookieHeader: string | null): boolean =>
    (cookieHeader ?? "").split(";").some(pair => pair.trim() === `${cookieName}=${folded}`);
  return {
    collapsedIn,
    collapsed: (): boolean => collapsedIn(browser().cookie),
    remember(collapsed: boolean) {
      browser().cookie = `${cookieName}=${collapsed ? folded : "open"}; Path=/; Max-Age=31536000; SameSite=Lax`;
    },
  };
}

export type SidebarPreference = ReturnType<typeof createSidebarPreference>;
