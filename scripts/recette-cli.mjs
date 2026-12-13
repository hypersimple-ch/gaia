// Shared browser provisioning path: password and Google acceptance differ only
// after the provider issues its real nominative invitation.
export async function createWorkspaceInvitation(page, supplier, tenant, email, logo, deploymentRefusal, previousOrigin, provisioningTimeout = 25 * 60_000 + 20_000 + 10_000) {
  const { slug, name, color } = tenant;
  const button = name => page.getByRole('button', { name, exact: true });
  await page.goto(supplier);
  await page.getByRole('link', { name: 'Créer un espace', exact: true }).click();
  const form = page.getByRole('form', { name: 'Nouvel espace' });
  for (const [label, value] of [
    ['Identifiant de l’espace', slug], ['Nom de l’entreprise', name], ['Adresse e-mail', email],
    ['Couleur des actions', color], ['Logo (facultatif)', logo],
  ]) await form.getByLabel(label, { exact: true }).fill(value);
  await button('Créer l’espace').click();
  await page.getByRole('heading', { name: 'Espaces', exact: true }).waitFor();
  // The identifier no longer shows under the name (#230): a row is found by the link of its name.
  const row = page.getByRole('row').filter({ has: page.getByRole('rowheader').locator(`[id="espace-${slug}"]`) });
  const showLink = row.getByRole('button', { name: 'Afficher le lien', exact: true });
  const failed = row.getByText(/^(Déploiement non confirmé|Invitation non confirmée|Reprise refusée)$/);
  const refresh = button('Actualiser le suivi');
  const deadline = Date.now() + provisioningTimeout;
  while (!await showLink.isVisible()) {
    const refusal = await deploymentRefusal(page, row, slug, previousOrigin);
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
  await button('Confirmer la transmission').click();
  await row.getByText('Invitation transmise', { exact: true }).waitFor();
  return { invitation, origin: link.origin };
}

// The launcher serializes this function for `playwright cli run-code`.
export default async function replayCli(page, tenants, deploymentRefusal, provisionInvitation = createWorkspaceInvitation) {
  const supplier = new URL(page.url()).origin;
  if (new URL(supplier).hostname !== '127.0.0.1') throw Error('Recette locale uniquement');
  const email = 'direction@example.invalid';
  const logo = '/icons.svg';
  const origins = new Map();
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
    const { refusal, invitation, origin } = await provisionInvitation(page, supplier, tenant, email, logo, deploymentRefusal, origins.values().next().value);
    if (refusal) return { refusal };
    origins.set(slug, origin);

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
  if (replayAdministration) await replayAdministration(page, origins);
  // Representative cross-console budget transition (all data from the fictitious recipe).
  const address = 'direction@example.invalid';
  await page.goto(`${origins[0]}/administration?onglet=credits`);
  await button('Modifier les budgets').click();
  const currentBudget = page.getByRole('spinbutton', { name: `Budget en crédits pour ${address}`, exact: true });
  await currentBudget.fill('125');
  await page.getByLabel('Motif de la modification (obligatoire)', { exact: true }).fill('Budget actuel fictif');
  await button('Enregistrer les budgets').click();
  await page.getByText('Budgets enregistrés', { exact: true }).waitFor();
  const slug = new URL(origins[0]).hostname.split('.')[0];
  await page.goto(`${supplier}/workspaces/${slug}/credits?vue=tous`);
  await heading('Crédits IA').waitFor();
  const amount = page.getByRole('spinbutton', { name: 'Enveloppe récurrente (crédits)' });
  const reason = page.getByLabel('Motif de l’ajustement (obligatoire)', { exact: true });
  await amount.fill('800');
  await reason.fill('Baisse fictive au prochain cycle');
  await button('Appliquer l’ajustement').click();
  await page.getByRole('region', { name: 'Enveloppe actuelle et renouvellement' })
    .getByText('800 crédits', { exact: true }).waitFor();
  await page.getByText('Supplément ponctuel', { exact: true }).click();
  await page.getByRole('spinbutton', { name: 'Crédits supplémentaires', exact: true }).fill('100');
  await reason.fill('Achat ponctuel fictif hors application');
  await button('Appliquer l’ajustement').click();
  await page.getByRole('region', { name: 'Enveloppe actuelle et renouvellement' })
    .getByText('100 crédits', { exact: true }).waitFor();
  await page.reload();
  const envelope = page.getByRole('region', { name: 'Enveloppe actuelle et renouvellement' });
  await envelope.getByText('800 crédits', { exact: true }).waitFor();
  await envelope.getByText('100 crédits', { exact: true }).waitFor();
  await page.goto(`${origins[0]}/administration?onglet=credits`);
  const next = page.getByRole('region', { name: 'Prochain cycle', exact: true });
  await next.getByText('800', { exact: true }).waitFor();
  await next.getByRole('button', { name: 'Modifier les budgets du prochain cycle', exact: true }).click();
  await next.getByRole('spinbutton', { name: `Budget en crédits pour ${address}`, exact: true }).fill('120');
  await next.getByLabel('Motif de la modification (obligatoire)', { exact: true }).fill('Répartition future fictive');
  await next.getByRole('button', { name: 'Enregistrer les budgets du prochain cycle', exact: true }).click();
  await next.getByRole('row').filter({ hasText: address }).getByRole('cell', { name: '120', exact: true }).waitFor();
  const summary = await (await page.request.get(`${origins[0]}/api/admin/credits`)).json();
  if (summary.cycle.envelope !== 1100 || summary.next.envelope !== 800 ||
      summary.members.find(member => member.email === address).budget !== 125 ||
      summary.next.members.find(member => member.email === address).budget !== 120) {
    throw Error('L’ajustement fournisseur et la répartition future ne correspondent pas aux budgets observés.');
  }
  await page.goto(`${origins[0]}/administration?onglet=journal`);
  const supplement = page.getByRole('row').filter({ hasText: 'Achat ponctuel fictif hors application' });
  await supplement.getByText('ops/support@example.invalid', { exact: true }).waitFor();
  const futureBudget = page.getByRole('row').filter({ hasText: 'Répartition future fictive' });
  await futureBudget.getByText('Budget du prochain cycle modifié', { exact: false }).waitFor();
  await page.goto(origins[1]);
  await page.locator('.workspace-account summary').click();

  await button('Se déconnecter').click();
  await heading('Connexion').waitFor();
  await page.goto(origins[0]);
  await page.getByRole('textbox', { name: 'Votre message', exact: true }).waitFor();
  await page.goto(supplier);
  await heading('Espaces').waitFor();
  return 'GAIA_RECETTE_CLI_OK';
}
