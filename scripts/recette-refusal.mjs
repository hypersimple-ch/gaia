// Serialized by the Playwright CLI launcher as well as imported by the Node replay.
export async function deploymentRefusal(page, row, slug, firstOrigin) {
  for (const reason of ['Sous-réseaux Docker épuisés', 'Échec du déploiement']) {
    if (!await row.getByText(reason, { exact: true }).isVisible()) continue;
    let message = `Provisionnement refusé : ${slug} — ${reason}.`;
    if (firstOrigin) {
      try {
        const response = await page.goto(firstOrigin, { timeout: 12_000, waitUntil: 'domcontentloaded' });
        if (!response?.ok() || new URL(response.url()).origin !== firstOrigin || new URL(firstOrigin).protocol !== 'https:') {
          throw Error('HTTPS indisponible');
        }
        message += ` Premier espace accessible en HTTPS après le refus : ${firstOrigin}.`;
      } catch {
        message += ` Premier espace inaccessible en HTTPS après le refus : ${firstOrigin}.`;
      }
    }
    return message;
  }
  return null;
}
