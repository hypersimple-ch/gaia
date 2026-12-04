export function parseInvitation(invitationUrl, origin) {
  const url = URL.parse(invitationUrl);
  const token = url && new URLSearchParams(url.hash.slice(1)).get('token');
  if (url?.origin !== origin || url.pathname !== '/invitation' || !token) throw Error('Lien d’invitation invalide');
  return { url: url.href, token };
}
