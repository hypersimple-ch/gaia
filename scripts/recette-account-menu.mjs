// The menu of the account of the application (#345), for the browser recettes. At the foot of the bar, the line of
// the account (bar folded, the initials of the rail; one of the two shows at a time) opens it: Réglages,
// Administration for an administrateur d’entreprise, « Donner votre avis » where the espace collects avis, then
// « Se déconnecter ». None of them is a command of the bar any more.
//
// `keyboard`: opened by Enter and not by a press, for a page served by `next dev`, which lays the indicator of
// Next.js over its bottom left corner, where the account is.
export function accountMenuOf(page, { keyboard = false } = {}) {
  const opener = page.getByRole('button', { name: /^Compte : / });
  const menu = page.getByRole('menu', { name: 'Compte', exact: true });
  const entry = name => menu.getByRole('menuitem', { name, exact: true });

  // Opened by a press, once React answers it: before that, a press reaches the server-rendered markup only, and
  // opens nothing.
  async function open() {
    await opener.waitFor();
    await page.waitForFunction(element => Object.keys(element).some(key => key.startsWith('__reactProps$')), await opener.elementHandle());
    if (keyboard) await opener.press('Enter'); else await opener.click();
    await menu.waitFor();
    return menu;
  }
  // Closed by Escape, which gives the focus back to what opened it.
  async function close() {
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'detached' });
  }
  // The menu opened, then the entry pressed.
  async function choose(name) {
    await open();
    await entry(name).click();
  }
  // Whether the menu offers this entry: opened, read, closed.
  async function offers(name) {
    await open();
    const offered = await entry(name).count() > 0;
    await close();
    return offered;
  }
  return { opener, menu, entry, open, close, choose, offers };
}
