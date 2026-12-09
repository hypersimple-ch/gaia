// The usages an AI route can serve (tickets #212, #214), shared by the console's server code and its
// client editors: no runtime dependency, so a browser bundle never pulls the provider's stores.
// Condensation du contexte and mémoire persistante are singleton usages: at most one active assignment
// each per espace; neither appears in the chat selector. Memory is configuration only (no Hindsight here).
export type AiUsage = 'chat' | 'condensation' | 'memory';
export const aiUsages: readonly AiUsage[] = ['chat', 'condensation', 'memory'];
export const singletonUsages: readonly AiUsage[] = ['condensation', 'memory'];
export const usageLabels: Record<AiUsage, string> = { chat: 'Chat', condensation: 'Condensation du contexte', memory: 'Mémoire persistante' };
