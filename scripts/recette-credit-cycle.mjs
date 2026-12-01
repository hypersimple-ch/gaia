import { execFileSync } from 'node:child_process';
import tenants from './recette-tenants.json' with { type: 'json' };

// Called only after the provider has registered the workspace inside the real tenant.
const { slug } = tenants[0];
const { origin, provisionSecret } = JSON.parse(execFileSync(process.env.GAIA_REPLAY_PROVISION, ['inspect', slug], {
  encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
}));
const url = new URL(origin);
if (url.protocol !== 'https:' || url.hostname !== `${slug}.localhost` || url.origin !== origin) {
  throw Error('Origine inattendue pour le cycle de recette.');
}
const today = new Date();
const tomorrow = new Date(today);
tomorrow.setUTCDate(today.getUTCDate() + 1);
const response = await fetch(`${origin}/api/credits/initialize`, {
  method: 'POST', redirect: 'error',
  headers: { Authorization: `Bearer ${provisionSecret}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ startsOn: today.toISOString().slice(0, 10), endsOn: tomorrow.toISOString().slice(0, 10), envelope: 1000 }),
});
if (!response.ok) throw Error(`Initialisation des crédits de recette : ${response.status}`);
