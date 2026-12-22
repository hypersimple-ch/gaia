// The key a message of the chat is drawn under (#374). A stopped answer changes identifier when the espace
// stores it, a moment after « Génération arrêtée. »: drawn under its identifier, it would be drawn again, « Copié »
// erased and the focus of its buttons lost.

// `key` is given by the page, never by the espace: what the message is drawn under, when not its identifier.
type Message = { id: string; key?: string; role: string };
type Shown = { id: string; variantId: string; messages: Message[] };

export const isVisible = (message: { role: string }) => message.role === 'user' || message.role === 'assistant';
export const keyOf = (message: Message) => message.key ?? message.id;

// What the espace says of a conversation, with the keys of what the page already shows of it. In the same
// variant of the same conversation, a message the page already has keeps its key; one it does not know takes
// the key of the message it replaces, at the same place among those shown, once that one is gone. No key is
// ever given twice. What is sent to the espace (« Régénérer », « Modifier ») stays the identifier.
export function keepKeys<Conversation extends Shown>(previous: Conversation | undefined, next: Conversation): Conversation {
  if (previous?.id !== next.id || previous.variantId !== next.variantId) return next;
  const before = previous.messages.filter(isVisible);
  const known = new Map(before.map(message => [message.id, message]));
  const stillThere = new Set(next.messages.map(message => message.id));
  let place = 0;
  return { ...next, messages: next.messages.map(message => {
    if (!isVisible(message)) return message;
    const replaced = before[place++];
    const same = known.get(message.id);
    if (same) return { ...message, key: same.key };
    return replaced?.role === message.role && !stillThere.has(replaced.id) ? { ...message, key: keyOf(replaced) } : message;
  }) };
}
