// The launcher serializes this function for `playwright cli run-code`.
export default async function replayCli(page, tenants, deploymentRefusal) {
  const supplier = new URL(page.url()).origin;
  if (new URL(supplier).hostname !== '127.0.0.1') throw Error('Recette locale uniquement');
  const email = 'direction@example.invalid';
  const logo = '/icons.svg';
  const origins = new Map();
  // Provider deployment command (25 min), invitation request (20 s), then inventory refresh.
  const provisioningTimeout = 25 * 60_000 + 20_000 + 10_000;
  const heading = name => page.getByRole('heading', { name, exact: true });
  const button = name => page.getByRole('button', { name, exact: true });
  const address = page.getByLabel('Adresse e-mail', { exact: true });
  async function submitCredentials(password) {
    await address.fill(email);
    await button('Continuer').click();
    await page.getByLabel('Mot de passe', { exact: true }).fill(password);
    await button('Se connecter').click();
  }

  await heading('Espaces').waitFor();
  for (const [index, tenant] of tenants.entries()) {
    const { slug, name, color, password } = tenant;
    const rgb = `rgb(${color.slice(1).match(/../g).map(hex => Number.parseInt(hex, 16)).join(', ')})`;
    await page.goto(supplier);
    await page.getByRole('link', { name: 'Nouvel espace', exact: true }).click();
    const form = page.getByRole('form', { name: 'Nouvel espace' });
    for (const [label, value] of [
      ['Identifiant de l’espace', slug], ['Nom de l’entreprise', name], ['Adresse e-mail', email],
      ['Couleur des actions', color], ['Logo (facultatif)', logo],
    ]) await form.getByLabel(label, { exact: true }).fill(value);
    await button('Créer l’espace').click();
    await heading('Espaces').waitFor();

    const row = page.getByRole('row').filter({ has: page.getByRole('rowheader').getByText(slug, { exact: true }) });
    const showLink = row.getByRole('button', { name: 'Afficher le lien', exact: true });
    const failed = row.getByText(/^(Déploiement non confirmé|Invitation non confirmée|Reprise refusée)$/);
    const refresh = button('Actualiser le suivi');
    const deadline = Date.now() + provisioningTimeout;
    while (!await showLink.isVisible()) {
      const refusal = await deploymentRefusal(page, row, slug, origins.values().next().value);
      if (refusal) return { refusal };
      if (await failed.isVisible()) throw Error(`Invitation indisponible : ${slug} (${await failed.textContent()})`);
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw Error(`Invitation indisponible : ${slug}`);
      await page.waitForTimeout(Math.min(650, remaining));
      const refreshTimeout = Math.min(10_000, deadline - Date.now());
      if (refreshTimeout > 0) await refresh.click({ timeout: refreshTimeout });
    }
    await showLink.click();
    const invitation = await page.getByRole('dialog').getByLabel('Lien d’invitation').inputValue();
    const link = new URL(invitation);
    if (link.protocol !== 'https:' || link.hostname !== `${slug}.localhost` || !link.hash.startsWith('#token=')) {
      throw Error(`Lien d’invitation inattendu : ${slug}`);
    }
    const origin = link.origin;
    origins.set(slug, origin);
    await button('Confirmer la transmission').click();
    await row.getByText('Transmission confirmée', { exact: true }).waitFor();

    await page.goto(origin);
    await heading('Connexion').waitFor();
    await page.getByText(`Espace de ${name}`, { exact: true }).waitFor();
    await page.waitForFunction(src => {
      const image = document.querySelector('main header img');
      return image?.getAttribute('src') === src && image.complete && image.naturalWidth > 0;
    }, logo);
    await submitCredentials(password);
    await page.getByRole('alertdialog', { name: /mot de passe incorrect/i }).waitFor();

    await page.goto(invitation);
    await heading('Bienvenue').waitFor();
    if (await address.inputValue() !== email || await address.isEditable()) throw Error(`Invitation non nominative : ${slug}`);
    const activate = button('Créer mon accès');
    const appearance = await activate.evaluate(element => {
      const style = getComputedStyle(element);
      return {
        color: style.backgroundColor,
        radii: [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius],
        // DESIGN.md, Shapes: the continuous controls use 999px; the 44px auth button falls back to 12px.
        expectedRadius: CSS.supports('corner-shape', 'squircle') ? '999px' : '12px',
      };
    });
    if (appearance.color !== rgb || appearance.radii.some(radius => radius !== appearance.expectedRadius)) {
      throw Error(`Apparence incorrecte : ${slug} (${appearance.color} / ${appearance.radii.join(', ')})`);
    }
    await page.getByLabel('Choisissez un mot de passe', { exact: true }).fill(password);
    await page.locator('input[name=confirmation]').fill(password);
    await activate.click();
    await page.waitForURL(`${origin}/connexion?invitation=acceptee`);

    if (index > 0) {
      await submitCredentials(tenants[0].password);
      await page.getByRole('alertdialog', { name: /mot de passe incorrect/i }).waitFor();
      await page.goto(`${origin}/connexion`);
    }
    await submitCredentials(password);
    await page.getByRole('textbox', { name: 'Votre message', exact: true }).waitFor();
  }

  return [...origins.values()];
}

export async function finishReplay(page, origins, supplier, replayAdministration) {
  const heading = name => page.getByRole('heading', { name, exact: true });
  const button = name => page.getByRole('button', { name, exact: true });
  await replayAdministration(page, origins);
  await page.goto(origins[1]);

  await button('Se déconnecter').click();
  await heading('Connexion').waitFor();
  await page.goto(origins[0]);
  await page.getByRole('textbox', { name: 'Votre message', exact: true }).waitFor();
  await page.goto(supplier);
  await heading('Espaces').waitFor();
  return 'GAIA_RECETTE_CLI_OK';
}
