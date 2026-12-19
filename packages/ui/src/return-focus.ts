/**
 * Back on a page that is not a conversation, the focus goes on its title, without a ring (DESIGN.md, « Barre
 * latérale repliée », #335): the title says where one is to a screen reader, and Tab goes on from there. The
 * title keeps the ring of the browser for any other focus (a link « Aller au contenu »).
 */
export function focusPageTitle(title: HTMLElement | null) {
  if (!title) return;
  if (!title.hasAttribute("tabindex")) title.tabIndex = -1;
  title.style.outline = "none";
  title.addEventListener("blur", () => { title.style.outline = ""; }, { once: true });
  title.focus();
}
