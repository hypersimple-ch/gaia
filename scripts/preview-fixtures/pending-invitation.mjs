import https from 'node:https';

export async function pendingInvitation({ origin, provisionSecret, ca }) {
  const body = JSON.stringify({ name: 'Atelier Démo', logoUrl: '/gaia.svg', color: '#315c49', email: 'ada@example.test' });
  const invitation = await new Promise((resolve, reject) => {
    const request = https.request(new URL('/api/provision', origin), {
      method: 'POST', ca, family: 4,
      lookup: (_host, _options, callback) => callback(null, '127.0.0.1', 4),
      signal: AbortSignal.timeout(10_000),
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
  const url = URL.parse(invitation.invitationUrl);
  if (url?.origin !== origin || url.pathname !== '/invitation' || !new URLSearchParams(url.hash.slice(1)).get('token')) {
    throw Error('Lien d’invitation invalide');
  }
  return { url: url.href };
}
