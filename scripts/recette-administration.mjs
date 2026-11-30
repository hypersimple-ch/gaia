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
  const usersApi = `${origin}/api/admin/users`;
  const invitationsApi = `${origin}/api/admin/invitations`;
  const button = (root, name) => root.getByRole('button', { name, exact: true });
  const link = (root, name) => root.getByRole('link', { name, exact: true });
  const rowAction = (address, name) => button(row(page, address), name);
  const row = (root, address) => root.getByRole('row').filter({ has: root.getByText(address, { exact: true }) });
  const address = root => root.getByLabel('Adresse e-mail', { exact: true });
  const dialog = page.getByRole('dialog');
  const grid = (root, name) => root.getByRole('grid', { name, exact: true });
  const inviteButton = button(page, 'Inviter une personne');
  const refreshError = 'Impossible d’actualiser cette page. Les dernières données chargées restent affichées.';
  const focused = locator => locator.evaluate(element => element === document.activeElement);
  async function expectFocus(locator, checkpoint) {
    const target = locator.page();
    const element = await locator.elementHandle({ timeout: 5000 });
    try {
      await target.waitForFunction(element => element === document.activeElement, element, { timeout: 5000 });
    } catch (error) {
      const actual = await target.evaluate(() => {
        const active = document.activeElement;
        if (!active) return 'aucun élément';
        const label = active.getAttribute('aria-label') || (active.matches('button, h1, h2') ? active.textContent?.trim() : '');
        return [active.tagName, active.getAttribute('role'), label?.slice(0, 80)].filter(Boolean).join(' / ');
      });
      throw Error(`${checkpoint} : focus attendu sur ${locator}, focus reçu sur ${actual}.`, { cause: error });
    } finally {
      await element.dispose();
    }
  }
  async function setCheckbox(checkbox, checked) {
    await checkbox.waitFor();
    if (await checkbox.isChecked() !== checked) await checkbox.press('Space');
    if (await checkbox.isChecked() !== checked) throw Error('La case ne répond pas à la touche Espace.');
  }
  async function geometry(...locators) {
    return Promise.all(locators.map(locator => locator.evaluate(async element => {
      await Promise.allSettled(element.getAnimations().map(animation => animation.finished));
      const { x, y, width, height } = element.getBoundingClientRect();
      return [x, y, width, height];
    })));
  }
  async function unchanged(subject, before, ...locators) {
    const after = await geometry(...locators);
    if (after.some((box, i) => box.some((value, j) => Math.abs(before[i][j] - value) > 1))) {
      throw Error(`${subject} s’est déplacé : ${JSON.stringify(before)} → ${JSON.stringify(after)}.`);
    }
  }
  async function delayed(target, url, response, exercise) {
    let attempts = 0;
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const handler = async route => {
      attempts++;
      await gate;
      await (response ? route.fulfill(response) : route.continue());
    };
    await target.route(url, handler);
    try {
      return await exercise(release, () => attempts);
    } finally {
      release();
      await target.unroute(url, handler);
    }
  }
  async function assertColumns(table, names) {
    await table.waitFor();
    for (const name of names) await table.getByRole('columnheader', { name, exact: true }).waitFor();
    if (!await table.getByRole('rowheader').count()) throw Error('Le tableau n’associe plus les lignes à leur en-tête.');
  }
  async function assertNavigation(target, active) {
    const nav = target.getByRole('navigation', { name: 'Administration', exact: true });
    for (const label of ['Utilisateurs', 'Journal']) {
      const tab = link(nav, label);
      await tab.hover();
      const { decoration, underline, width } = await tab.evaluate(element => {
        const styles = getComputedStyle(element);
        return { decoration: styles.textDecorationLine, underline: styles.borderBottomColor, width: parseFloat(styles.borderBottomWidth) };
      });
      const current = await tab.getAttribute('aria-current');
      if (decoration !== 'none' || (label === active ? current !== 'page' || width < 1 || underline === 'rgba(0, 0, 0, 0)'
        : current !== null || underline !== 'rgba(0, 0, 0, 0)')) {
        throw Error(`Repère de navigation inattendu pour ${label}.`);
      }
    }
    await link(nav, 'Utilisateurs').focus();
    await target.keyboard.press('Tab');
    const journalTab = link(nav, 'Journal');
    if (!await journalTab.evaluate(element => element === document.activeElement && element.matches(':focus-visible')
      && getComputedStyle(element).outlineStyle !== 'none')) throw Error('Le focus clavier du Journal n’est pas visible.');
  }
  async function assertPress(target, locator, reduced = false) {
    await target.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' });
    await locator.hover();
    await geometry(locator);
    await target.mouse.down();
    try {
      const handle = await locator.elementHandle();
      try {
        await target.waitForFunction(({ element, reduced }) => {
          const css = getComputedStyle(element);
          const scale = new DOMMatrix(css.transform === 'none' ? undefined : css.transform).a;
          return reduced ? Math.abs(scale - 1) < 0.001 && css.filter !== 'none' : scale < 0.995;
        }, { element: handle, reduced }, { timeout: 5000 });
      } finally {
        await handle.dispose();
      }
    } finally {
      await target.mouse.move(1, 1);
      await target.mouse.up();
      await target.emulateMedia({ reducedMotion: null });
    }
  }
  async function checkLoads(target, url) {
    const table = grid(target, 'Membres');
    const retry = button(target, 'Réessayer');
    const error = target.getByText('Impossible de charger cette page.', { exact: true });
    await target.clock.install();
    await delayed(target, usersApi, { status: 500 }, async release => {
      await target.goto(url);
      release();
      await error.waitFor();
    });
    await assertPress(target, retry);
    await assertPress(target, retry, true);
    await delayed(target, usersApi, null, async (release, attempts) => {
      const before = await geometry(error, retry);
      await retry.click();
      const running = button(target, 'Nouvel essai…');
      await running.waitFor();
      await unchanged('Le réessai initial', before, error, running);
      await expectFocus(running, 'Réessai initial en cours');
      await target.keyboard.press('Enter');
      release();
      await table.waitFor();
      if (attempts() !== 1) throw Error('Le réessai a envoyé plusieurs demandes.');
    });
    await delayed(target, usersApi, { status: 502 }, async release => {
      const refresh = button(target, 'Actualiser');
      const editor = button(target, 'Inviter une personne');
      const before = await geometry(table, editor, refresh);
      await refresh.click();
      await unchanged('Le tableau pendant l’actualisation', before, table, editor, button(target, 'Actualisation…'));
      release();
      await target.getByText(refreshError, { exact: true }).waitFor();
      await unchanged('Le tableau lorsque l’actualisation échoue', before, table, editor, retry);
      await target.clock.fastForward(16_000);
      if (!await target.getByText(refreshError, { exact: true }).isVisible()) throw Error('L’échec temporaire disparaît avant une nouvelle tentative.');
    });
    const refreshedAddress = 'recette.actualisation@example.invalid';
    const originalAdmin = table.getByRole('rowheader', { name: /^direction@example\.invalid/ });
    await originalAdmin.waitFor();
    await delayed(target, usersApi, {
      json: { members: [{ id: 'updated', email: refreshedAddress, role: 'admin', designer: false, budget: 0 }], invitations: [] },
    }, async release => {
      await retry.click();
      await originalAdmin.waitFor();
      release();
      await table.getByRole('rowheader', { name: refreshedAddress, exact: true }).waitFor();
      await originalAdmin.waitFor({ state: 'detached' });
      await button(target, 'Actualiser').waitFor();
      await target.getByText(refreshError, { exact: true }).waitFor({ state: 'hidden' });
    });
    for (const [status, message] of [[401, 'Votre session a expiré.'], [403, 'Vous n’avez plus accès à l’administration.']]) {
      await target.reload();
      await table.waitFor();
      await delayed(target, usersApi, { status }, async release => {
        await button(target, 'Actualiser').click();
        release();
        await target.getByText(message, { exact: true }).waitFor();
        if (await table.count() || await button(target, 'Inviter une personne').count()) {
          throw Error(`Les données protégées sont encore affichées après ${status}.`);
        }
        if (status === 401) await link(target, 'Se reconnecter').waitFor();
      });
    }
  }
  const originalViewport = page.viewportSize();
  const guest = await page.context().newPage();
  const concurrent = await page.context().newPage();
  const separate = await page.context().browser().newContext({ ignoreHTTPSErrors: true });
  try {
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.goto(origin);
    await link(page, 'Administration').click();
    await page.waitForURL(`${origin}/administration`);
    const administrationUrl = page.url();
    const members = grid(page, 'Membres');
    await assertColumns(members, ['Adresse e-mail', 'Droits', 'Actions']);
    await assertNavigation(page, 'Utilisateurs');
    const destination = `${administrationUrl}?onglet=journal`;
    const newTab = page.context().waitForEvent('page');
    await link(page, 'Journal').click({ modifiers: ['ControlOrMeta'] });
    const journalTab = await newTab;
    try {
      await journalTab.waitForURL(destination);
    } finally {
      await journalTab.close();
    }
    await link(page, 'Journal').click();
    await page.waitForURL(destination);
    await page.goBack();
    await page.waitForURL(administrationUrl);
    await checkLoads(concurrent, administrationUrl);

    const admin = page.getByRole('row').filter({ has: page.getByRole('rowheader', { name: /^direction@example\.invalid/ }) });
    const modifyAdmin = button(admin, 'Modifier les droits');
    await modifyAdmin.press('Enter');
    const onlyAdmin = dialog.getByRole('checkbox', { name: 'Administrateur', exact: true });
    if (await onlyAdmin.isEnabled() || !await onlyAdmin.isChecked()) throw Error('Le dernier administrateur n’est pas protégé.');
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    await expectFocus(modifyAdmin, 'Échap après ouverture clavier des droits du membre');
    const invite = async (recipient) => {
      await inviteButton.click();
      await address(dialog).fill(recipient);
      await address(dialog).press('Enter');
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
      await setCheckbox(action.getByRole('checkbox', { name: 'Administrateur', exact: true }), enabled);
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
    await assertColumns(grid(page, 'Invitations'), ['Adresse e-mail', 'Droits prévus', 'Lien créé le', 'Expiration', 'Actions']);
    await page.setViewportSize({ width: 1000, height: 900 });
    const compactInvitations = grid(page, 'Invitations');
    await assertColumns(compactInvitations, ['Adresse e-mail', 'Droits prévus', 'Expiration', 'Actions']);
    await compactInvitations.getByRole('columnheader', { name: 'Lien créé le', exact: true }).waitFor({ state: 'detached' });
    await compactInvitations.getByRole('rowheader', { name: /Lien créé le/ }).waitFor();
    await page.setViewportSize({ width: 1366, height: 900 });
    const cancelInvitation = rowAction(typo, 'Annuler l’invitation');
    await cancelInvitation.click();
    await expectFocus(button(dialog, 'Conserver l’invitation'), 'Ouverture du dialogue d’annulation');
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    await expectFocus(cancelInvitation, 'Échap dans le dialogue d’annulation');
    await page.clock.install();
    await cancelInvitation.click();
    await button(dialog, 'Annuler l’invitation').click();
    await row(page, typo).waitFor({ state: 'detached' });
    await expectFocus(inviteButton, 'Suppression de la ligne d’invitation');
    const journalShortcut = link(page, 'Voir le journal');
    await journalShortcut.waitFor();
    for (let index = 0; index < 24 && !await focused(journalShortcut); index++) await page.keyboard.press('Tab');
    if (!await focused(journalShortcut)) throw Error('Le raccourci du journal n’est pas accessible au clavier.');
    await page.clock.fastForward(16_000);
    await journalShortcut.press('Enter');
    await page.waitForURL(destination);
    await page.goBack();
    await page.waitForURL(administrationUrl);
    await rejectLink(wrongLink);

    await page.setViewportSize({ width: 390, height: 844 });
    await assertColumns(members, ['Adresse e-mail', 'Droits', 'Actions']);
    await assertNavigation(page, 'Utilisateurs');
    await inviteButton.click();
    const input = address(dialog);
    const submit = button(dialog, 'Créer l’invitation');
    const dismiss = button(dialog, 'Annuler');
    await expectFocus(input, 'Ouverture du formulaire d’invitation');
    const before = await geometry(input, submit, dismiss);
    await input.fill('adresse-incomplète');
    await submit.click();
    await dialog.getByRole('status').getByText('Saisissez une adresse e-mail valide.', { exact: true }).waitFor();
    await unchanged('La validation native de l’adresse', before, input, submit, dismiss);
    await input.fill(email);
    await delayed(page, invitationsApi, { status: 409, json: { error: 'invitation_pending' } }, async (release, attempts) => {
      await submit.click();
      const pendingSubmit = button(dialog, 'En cours…');
      await pendingSubmit.waitFor();
      await unchanged('La demande d’invitation en cours', before, input, pendingSubmit, dismiss);
      await page.keyboard.press('Escape');
      await expectFocus(pendingSubmit, 'Échap bloqué pendant l’envoi');
      await page.keyboard.press('Enter');
      release();
      const fieldError = dialog.getByRole('status').getByText('Une invitation est déjà en attente pour cette adresse. Vous pouvez la renvoyer depuis la liste.');
      await fieldError.waitFor();
      if (attempts() !== 1 || await input.getAttribute('aria-invalid') !== 'true'
        || !await input.evaluate(element => element.getAttribute('aria-describedby')?.split(' ')
          .some(id => document.getElementById(id)?.textContent?.includes('Une invitation est déjà en attente')))) {
        throw Error('Envoi dupliqué ou refus non associé au champ.');
      }
      await input.press('Enter');
      await fieldError.waitFor();
      if (await dialog.getByRole('status').getByText('Saisissez une adresse e-mail valide.', { exact: true }).isVisible()
        || attempts() !== 1) throw Error('Une seconde soumission a écrasé le refus de l’adresse valide.');
      await unchanged('Le refus de l’adresse dans le dialogue', before, input, submit, dismiss);
    });
    await input.fill(`${email.replace('@', '+correction@')}`);
    await delayed(page, invitationsApi, { status: 503 }, async release => {
      await submit.click();
      await button(dialog, 'En cours…').waitFor();
      release();
      await dialog.getByRole('status').getByText('L’action n’a pas été confirmée. Vérifiez la liste avant de réessayer.').waitFor();
      await unchanged('L’échec d’action dans le dialogue', before, input, submit, dismiss);
    });
    await input.fill(email);
    const original = await delayed(page, usersApi, { status: 502 }, async release => {
      await submit.click();
      release();
      const invitationLink = dialog.getByRole('textbox', { name: 'Lien d’invitation', exact: true });
      await expectFocus(dialog.getByRole('heading', { name: 'Invitation créée.', exact: true }), 'Remise du lien nominatif');
      const copy = button(dialog, 'Copier le lien');
      const close = button(dialog, 'Fermer');
      const linkStep = await geometry(invitationLink, copy, close);
      await copy.click();
      const copyResult = dialog.getByRole('status').getByText(/^(Lien copié\.|Le lien est sélectionné\.)/);
      await copyResult.waitFor();
      if (await invitationLink.isEditable()) throw Error('Le lien remis est modifiable.');
      if ((await copyResult.textContent()).startsWith('Le lien est sélectionné') && !await invitationLink.evaluate(element =>
        element === document.activeElement && element.selectionStart === 0 && element.selectionEnd === element.value.length)) {
        throw Error('Le lien ne peut pas être copié par sélection.');
      }
      await unchanged('Le retour de copie', linkStep, invitationLink, copy, close);
      const invitationUrl = await discloseLink();
      await expectFocus(inviteButton, 'Fermeture de la remise du lien');
      await page.getByText(`Invitation créée. ${refreshError}`, { exact: true }).waitFor();
      await journalShortcut.waitFor();
      return invitationUrl;
    });
    await button(page, 'Fermer la notification').click();
    await journalShortcut.waitFor({ state: 'hidden' });
    await modifyAdmin.click();
    await dialog.waitFor();
    await page.keyboard.press('Escape');
    await expectFocus(modifyAdmin, 'Fermeture du dialogue après rejet de l’actualisation');
    const retryRefresh = button(page, 'Réessayer');
    await retryRefresh.waitFor();
    if (await page.getByText(refreshError, { exact: true }).isVisible() || await journalShortcut.isVisible()) {
      throw Error('La notification fermée réapparaît après un dialogue.');
    }
    await retryRefresh.click();
    await assertColumns(grid(page, 'Invitations'), ['Adresse e-mail', 'Droits prévus', 'Lien créé le', 'Expiration', 'Actions']);
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw Error('Un tableau déborde de la fenêtre étroite.');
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
    await journalShortcut.waitFor();
    await page.clock.fastForward(16_000);
    await journalShortcut.waitFor({ state: 'hidden' });

    await rowAction(email, 'Modifier les droits').click();
    await changeAdmin(email, true);
    await setCheckbox(dialog.getByRole('checkbox', { name: 'Designer', exact: true }), true);
    await button(dialog, 'Enregistrer').click();
    await pending.getByText('Designer', { exact: true }).waitFor();
    await pending.getByText('Administrateur', { exact: true }).waitFor();
    await rowAction(email, 'Modifier les droits').click();
    await setCheckbox(dialog.getByRole('checkbox', { name: 'Administrateur', exact: true }), false);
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
    await setCheckbox(dialog.getByRole('checkbox', { name: 'Administrateur', exact: true }), true);
    await button(dialog, 'Enregistrer').click();
    await activated.getByText('Administrateur', { exact: true }).waitFor();
    await member.reload();
    await link(member, 'Administration').click();
    await member.waitForURL(administrationUrl);

    await rowAction(email, 'Modifier les droits').click();
    await changeAdmin(email, false);
    await setCheckbox(dialog.getByRole('checkbox', { name: 'Designer', exact: true }), false);
    await button(dialog, 'Enregistrer').click();
    await activated.getByText('Administrateur', { exact: true }).waitFor({ state: 'detached' });
    await activated.getByText('Designer', { exact: true }).waitFor({ state: 'detached' });
    await member.reload();
    await member.waitForURL(`${origin}/`);
    if (await link(member, 'Administration').count()) throw Error('Le retrait du rôle laisse l’accès administratif ouvert.');

    await link(page, 'Journal').click();
    await assertNavigation(page, 'Journal');
    const journal = grid(page, 'Journal des changements');
    await assertColumns(journal, ['Date', 'Par', 'Changement', 'Adresse concernée']);
    const journalAddress = address => journal.getByText(address, { exact: true }).filter({ visible: true });
    await journalAddress(email).first().waitFor();
    await journalAddress(typo).first().waitFor();
    await page.setViewportSize({ width: 1000, height: 900 });
    await assertColumns(journal, ['Date', 'Par', 'Changement']);
    await journal.getByRole('columnheader', { name: 'Adresse concernée', exact: true }).waitFor({ state: 'detached' });
    await journal.getByRole('rowheader', { name: /Invitation créée.*recette\.designer@example\.invalid/ }).waitFor();
    await page.setViewportSize({ width: 1366, height: 900 });
    await assertColumns(journal, ['Date', 'Par', 'Changement', 'Adresse concernée']);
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
