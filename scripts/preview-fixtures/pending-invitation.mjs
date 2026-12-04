import https from 'node:https';
import { parseInvitation } from './invitation.mjs';

export async function pendingInvitation({ origin, provisionSecret, ca, signal }) {
  const body = JSON.stringify({ name: 'Atelier Démo', logoUrl: '/gaia.svg', color: '#315c49', email: 'ada@example.test' });
  const invitation = await new Promise((resolve, reject) => {
    const request = https.request(new URL('/api/provision', origin), {
      method: 'POST', ca, family: 4,
      lookup: (_host, _options, callback) => callback(null, '127.0.0.1', 4),
      signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
      headers: { Authorization: `Bearer ${provisionSecret}`, Origin: origin,
        'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
    }, response => {
      let output = '';
      response.setEncoding('utf8');
      response.on('data', chunk => { output += chunk; });
      response.on('error', reject);
      response.on('end', () => {
        if (response.statusCode !== 200 && response.statusCode !== 201) {
          reject(Error(`Création de l’invitation : HTTP ${response.statusCode}`));
          return;
        }
        try { resolve(JSON.parse(output)); }
        catch { reject(Error('Réponse d’invitation invalide')); }
      });
    });
    request.on('error', reject);
    request.end(body);
  });
  const { url } = parseInvitation(invitation.invitationUrl, origin);
  return { url };
}
