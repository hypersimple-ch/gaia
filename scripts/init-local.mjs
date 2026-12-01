import { fileURLToPath } from 'node:url';
import { initializePrimaryDev, prepareDevWorktree } from '../infra/dev-worktree.mjs';

const checkout = fileURLToPath(new URL('../', import.meta.url));
const profile = await prepareDevWorktree(checkout);
if (profile) console.log(`Configuration et identifiants de la console : ${profile.envFile}`);
else await initializePrimaryDev(checkout);
console.log('Configuration locale prête. Lancer pnpm dev pour la console, le web et le backend des espaces.');
