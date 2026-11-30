// Also serialized by replay.sh for Playwright CLI; keep the scenario self-contained.
export default async function replayAdministration(page, [origin, otherOrigin]) {
  for (const value of [origin, otherOrigin]) {
    const url = new URL(value);
    if (url.protocol !== 'https:' || !/^recette-[a-z0-9-]+\.localhost$/.test(url.hostname) || url.origin !== value) {
      throw Error('Recette administration locale uniquement.');
    }
  }
  if (origin === otherOrigin) throw Error('Deux espaces distincts attendus.');

  const email = 'recette.designer@example.invalid';
  const typo = 'recette.desginer@example.invalid';
  const password = 'Accès fictif de recette Gaia !';
  const button = (root, name) => root.getByRole('button', { name, exact: true });
  const link = (root, name) => root.getByRole('link', { name, exact: true });
  const rowAction = (address, name) => button(row(page, address), name);
  const row = (root, address) => root.getByRole('row').filter({ has: root.getByText(address, { exact: true }) });
  const address = root => root.getByLabel('Adresse e-mail', { exact: true });
  const dialog = page.getByRole('dialog');
  const originalViewport = page.viewportSize();
  const guest = await page.context().newPage();
  const concurrent = await page.context().newPage();
  const separate = await page.context().browser().newContext({ ignoreHTTPSErrors: true });
  try {
    await page.goto(origin);
    await link(page, 'Administration').click();
    const admin = page.getByRole('row').filter({
      has: page.getByRole('rowheader', { name: /^direction@example\.invalid/ }),
    });
    await admin.getByRole('button', { name: /^Modifier les droits/ }).click();
    const onlyAdmin = dialog.getByRole('checkbox', { name: 'Administrateur', exact: true });
    if (await onlyAdmin.isEnabled() || !await onlyAdmin.isChecked()) throw Error('Le dernier administrateur n’est pas protégé.');
    await button(dialog, 'Annuler').click();
    await page.getByRole('heading', { name: 'Administration', exact: true }).waitFor();
    const administrationUrl = page.url();
    const invite = async (recipient) => {
      await button(page, 'Inviter une personne').click();
      await address(dialog).fill(recipient);
      await button(dialog, 'Créer l’invitation').click();
      return discloseLink();
    };
    const discloseLink = async () => {
      const value = await dialog.getByLabel('Lien d’invitation', { exact: true }).inputValue();
      const url = new URL(value);
      if (url.origin !== origin || url.pathname !== '/invitation' || !/^#token=[\w-]{43}$/.test(url.hash)) {
        throw Error('Lien nominatif absent ou extérieur à l’espace de recette.');
      }
      await button(dialog, 'Fermer').click();
      return value;
    };
    const changeAdmin = async (address, enabled) => {
      await concurrent.goto(administrationUrl);
      const action = concurrent.getByRole('dialog');
      await button(row(concurrent, address), 'Modifier les droits').click();
      await action.getByRole('checkbox', { name: 'Administrateur', exact: true }).setChecked(enabled);
      await button(action, 'Enregistrer').click();
      await action.waitFor({ state: 'hidden' });
    };

    const rejectLink = async (url) => {
      await guest.goto('about:blank');
      await guest.goto(url);
      await link(guest, 'Retour à la connexion').waitFor();
      if (await address(guest).count()) throw Error('Adresse divulguée par un lien invalidé.');
    };
    const wrongLink = await invite(typo);
    await rowAction(typo, 'Annuler l’invitation').click();
    await button(dialog, 'Annuler l’invitation').click();
    await row(page, typo).waitFor({ state: 'detached' });
    await rejectLink(wrongLink);

    await page.setViewportSize({ width: 390, height: 844 });
    const original = await invite(email);
    await guest.goto('about:blank');
    await guest.goto(original);
    if (await address(guest).inputValue() !== email || await address(guest).isEditable()) {
      throw Error('L’invitation ne verrouille pas l’adresse nominative.');
    }
    const pending = row(page, email);
    await rowAction(email, 'Renvoyer').click();
    await button(dialog, 'Renvoyer').click();
    const replacement = await discloseLink();
    await rejectLink(original);

    await rowAction(email, 'Modifier les droits').click();
    await changeAdmin(email, true);
    await dialog.getByRole('checkbox', { name: /^Designer/ }).check();
    await button(dialog, 'Enregistrer').click();
    await pending.getByText('Designer', { exact: true }).waitFor();
    await pending.getByText('Administrateur', { exact: true }).waitFor();
    await rowAction(email, 'Modifier les droits').click();
    await dialog.getByRole('checkbox', { name: 'Administrateur', exact: true }).uncheck();
    await button(dialog, 'Enregistrer').click();
    await pending.getByText('Membre', { exact: true }).waitFor();

    const member = await separate.newPage();
    await member.goto(replacement);
    await member.getByLabel('Choisissez un mot de passe', { exact: true }).fill(password);
    await member.locator('input[name=confirmation]').fill(password);
    await button(member, 'Créer mon accès').click();
    await member.waitForURL(`${origin}/connexion?invitation=acceptee`);
    await rejectLink(replacement);
    await address(member).fill(email);
    await button(member, 'Continuer').click();
    await member.getByLabel('Mot de passe', { exact: true }).fill(password);
    await button(member, 'Se connecter').click();
    await member.getByRole('heading', { name: 'Espace de travail', exact: true }).waitFor();
    if (await link(member, 'Administration').count()) throw Error('L’autorisation designer donne accès à l’administration.');
    await page.reload();
    const activated = row(page, email);
    await activated.getByText('Designer', { exact: true }).waitFor();
    await rowAction(email, 'Modifier les droits').click();
    if (!await dialog.getByRole('checkbox', { name: /^Designer/ }).isChecked()) {
      throw Error('Le droit fixé avant acceptation n’a pas été conservé.');
    }
    await dialog.getByRole('checkbox', { name: /^Administrateur/ }).check();
    await button(dialog, 'Enregistrer').click();
    await activated.getByText('Administrateur', { exact: true }).waitFor();
    await member.reload();
    await link(member, 'Administration').click();
    await member.waitForURL(administrationUrl);

    await rowAction(email, 'Modifier les droits').click();
    await changeAdmin(email, false);
    await dialog.getByRole('checkbox', { name: 'Designer', exact: true }).uncheck();
    await button(dialog, 'Enregistrer').click();
    await activated.getByText('Administrateur', { exact: true }).waitFor({ state: 'detached' });
    await activated.getByText('Designer', { exact: true }).waitFor({ state: 'detached' });
    await member.reload();
    await member.waitForURL(`${origin}/`);
    if (await link(member, 'Administration').count()) throw Error('Le retrait du rôle laisse l’accès administratif ouvert.');

    await link(page, 'Journal').click();
    const journal = page.getByRole('table', { name: 'Journal des changements', exact: true });
    const journalAddress = address => journal.getByText(address, { exact: true }).filter({ visible: true });
    await journalAddress(email).first().waitFor();
    await journalAddress(typo).first().waitFor();
    await page.goto(otherOrigin);
    await link(page, 'Administration').click();
    await link(page, 'Journal').click();
    await journalAddress('direction@example.invalid').first().waitFor();
    if (await page.getByText(email, { exact: true }).count() || await page.getByText(typo, { exact: true }).count()) {
      throw Error('Le journal présente des changements de l’autre espace.');
    }
  } finally {
    if (originalViewport) await page.setViewportSize(originalViewport);
    await guest.close();
    await concurrent.close();
    await separate.close();
  }
}
