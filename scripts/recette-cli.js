// Loaded by `playwright cli run-code --filename`, not as a Node entrypoint.
async page => {
  const supplier = new URL(page.url()).origin;
  if (new URL(supplier).hostname !== '127.0.0.1') throw Error('Recette locale uniquement');
  const email = 'direction@example.invalid';
  const logo = '/icons.svg';
  const tenants = [
    { slug: 'recette-alpe', name: 'Atelier des Alpes', color: '#983a27', rgb: 'rgb(152, 58, 39)' },
    { slug: 'recette-jura', name: 'Bureau du Jura', color: '#175b53', rgb: 'rgb(23, 91, 83)' },
  ];
  const heading = name => page.getByRole('heading', { name, exact: true });
  const button = name => page.getByRole('button', { name, exact: true });
  const address = page.getByLabel('Adresse e-mail', { exact: true });
  async function signIn(password) {
    await address.fill(email);
    await button('Continuer').click();
    await page.getByLabel('Mot de passe', { exact: true }).fill(password);
    await button('Se connecter').click();
  }

  await heading('Espaces').waitFor();
  let radius;
  for (const [index, tenant] of tenants.entries()) {
    const { slug, name, color, rgb } = tenant;
    tenant.password = `Fictif-${slug}-2026!`;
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
    const deadline = Date.now() + 120_000;
    while (!await showLink.isVisible()) {
      if (Date.now() >= deadline) throw Error(`Invitation indisponible : ${slug}`);
      await page.waitForTimeout(650);
      await button('Actualiser le suivi').click();
    }
    await showLink.click();
    const invitation = await page.getByRole('dialog').getByLabel('Lien d’invitation').inputValue();
    const link = new URL(invitation);
    if (link.protocol !== 'https:' || link.hostname !== `${slug}.localhost` || !link.hash.startsWith('#token=')) {
      throw Error(`Lien d’invitation inattendu : ${slug}`);
    }
    tenant.origin = link.origin;
    await button('Confirmer la transmission').click();
    await row.getByText('Transmission confirmée', { exact: true }).waitFor();

    await page.goto(tenant.origin);
    await heading('Connexion').waitFor();
    await page.getByText(`Espace de ${name}`, { exact: true }).waitFor();
    await page.waitForFunction(src => {
      const image = document.querySelector('main header img');
      return image?.getAttribute('src') === src && image.complete && image.naturalWidth > 0;
    }, logo);
    await signIn(tenant.password);
    await page.getByText('Adresse e-mail ou mot de passe incorrect.', { exact: true }).waitFor();

    await page.goto(invitation);
    await heading('Bienvenue').waitFor();
    if (await address.inputValue() !== email || await address.isEditable()) throw Error(`Invitation non nominative : ${slug}`);
    const activate = button('Créer mon accès');
    const appearance = await activate.evaluate(element => {
      const style = getComputedStyle(element);
      return { color: style.backgroundColor, radius: style.borderTopLeftRadius };
    });
    radius ??= appearance.radius;
    if (appearance.color !== rgb || appearance.radius !== radius) throw Error(`Apparence incorrecte : ${slug}`);
    await page.getByLabel('Choisissez un mot de passe', { exact: true }).fill(tenant.password);
    await page.locator('input[name=confirmation]').fill(tenant.password);
    await activate.click();
    await page.waitForURL(`${tenant.origin}/connexion?invitation=acceptee`);

    if (index > 0) {
      await signIn(tenants[0].password);
      await page.getByText('Adresse e-mail ou mot de passe incorrect.', { exact: true }).waitFor();
      await page.goto(`${tenant.origin}/connexion`);
    }
    await signIn(tenant.password);
    await heading('Espace de travail').waitFor();
  }

  await button('Se déconnecter').click();
  await heading('Connexion').waitFor();
  await page.goto(tenants[0].origin);
  await heading('Espace de travail').waitFor();
  await page.goto(supplier);
  await heading('Espaces').waitFor();
  return 'GAIA_RECETTE_CLI_OK';
}
