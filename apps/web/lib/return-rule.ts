// Where one was, in the application (DESIGN.md, « Barre latérale repliée », #335): a second press on the
// command of the page shown leads back where one was; Escape does the same for what opens for a moment, never
// for a whole page; nothing leads back while a text not saved would be lost. What the rule decides is here,
// without the browser; lib/workspace-return.ts keeps where one was.

/** A page a second press on its command leaves, named as its command. A conversation is not one. */
export type WorkspacePage = "search" | "new" | "reglages" | "administration";

/** A text typed and not saved, which a return would lose. The text of a search does not count. */
export type UnsavedText = { message?: boolean; creditLimit?: boolean; invitation?: boolean };

const readAddress = (address: string) => new URL(address, "https://espace.invalid");

/** The page an address of the application shows, if a second press leaves it: the Administration is one page, whatever its tab. */
export function workspacePageOf(address: string): WorkspacePage | undefined {
  const { pathname, searchParams } = readAddress(address);
  if (pathname === "/administration") return "administration";
  if (pathname === "/reglages") return "reglages";
  if (pathname !== "/") return undefined;
  return searchParams.has("search") ? "search" : searchParams.has("new") ? "new" : undefined;
}

/** The address of a conversation, or of a new one. */
export const conversationAddress = (id?: string) => id ? `/?thread=${encodeURIComponent(id)}` : "/?new=1";

/** The address of the search, opened over a conversation or over a new one: closing it shows that one again. */
export const searchAddress = (id?: string) => conversationAddress(id).replace("/?", "/?search=1&");

/** Escape leaves only what opens for a moment, never a whole page. */
export function leftByEscape(page: WorkspacePage | undefined): page is "search" | "new" {
  return page === "search" || page === "new";
}

// Closing the search loses nothing: the message typed stays under it. The Réglages hold no text.
function losesText(page: WorkspacePage, unsaved: UnsavedText): boolean {
  if (page === "new") return Boolean(unsaved.message);
  if (page === "administration") return Boolean(unsaved.creditLimit || unsaved.invitation);
  return false;
}

/**
 * Where a second press on the command of `page` (or Escape, for what it leaves) leads; nowhere when nothing
 * must happen.
 *
 * - `by`: a second press on the command, or Escape. Escape leaves only what opens for a moment, and leads back
 *   only where one was: on a new conversation reached directly, it does nothing.
 * - `cameFrom`: where one was before entering the page; none for a page reached directly (a link, a bookmark).
 * - `unsaved`: what is typed and not saved on the page.
 * - `conversations`: in the chat, the conversations of the history, the last changed first; elsewhere the
 *   history is not known, and the chat shows a new conversation in place of one deleted since.
 * - `shown`: the conversation the search opened over.
 */
export function whereBack({ page, by = "press", cameFrom, unsaved = {}, conversations, shown }: {
  page: WorkspacePage;
  by?: "press" | "escape";
  cameFrom?: string;
  unsaved?: UnsavedText;
  conversations?: readonly string[];
  shown?: string;
}): string | undefined {
  if (by === "escape" && !leftByEscape(page)) return undefined;
  if (losesText(page, unsaved)) return undefined;
  if (cameFrom) {
    const { pathname, searchParams } = readAddress(cameFrom);
    const conversation = pathname === "/" ? searchParams.get("thread") : null;
    if (conversation === null || !conversations || conversations.includes(conversation)) return cameFrom;
  }
  // Reached directly: the last conversation. The search shows it when it closes.
  if (page === "search") return conversationAddress(shown);
  if (by === "escape") return undefined;
  if (page === "new") return conversations?.length ? conversationAddress(conversations[0]) : undefined;
  return "/";
}
