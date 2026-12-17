// The tab of the browser names the page, then the product (DESIGN.md, « Composants interactifs »).
export function tabTitle(...page: string[]) {
  return [...page, 'Gaia'].join(' · ');
}

// The chat names the conversation it shows; without one, the new conversation it offers.
export function chatTabTitle(conversation: string | undefined) {
  return tabTitle(conversation?.trim() || 'Nouvelle conversation');
}

// The administration names its tab first: « Crédits · Administration · Gaia ».
export function administrationTabTitle(tab: string) {
  return tabTitle(tab, 'Administration');
}
