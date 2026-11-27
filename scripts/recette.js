async page => {
  const supplier = new URL(page.url()).origin;
  if (new URL(supplier).hostname !== '127.0.0.1') throw Error('Recette locale uniquement');
  const email = 'direction@example.invalid';
  async function assertRejectedInvitation(invitation, state) {
    await page.goto(invitation);
    await page.getByText(/Ce lien d’invitation est incomplet ou n’est plus valable/).waitFor();
    if (await page.getByLabel('Adresse e-mail').count()) throw Error(`Adresse affichée pour un lien ${state}`);
  }
  // Une action de ligne est en clair ou derrière les trois points de la ligne.
  async function rowAction(slug, name) {
    const row = page.locator(`#espace-${slug}`);
    const action = row.getByText(name, {exact:true});
    if (!(await action.isVisible())) await row.getByRole('button', {name:/^Autres actions/}).click();
    await action.click();
    return row;
  }

  await page.locator('[name=email]').fill('fournisseur@example.invalid');
  await page.locator('[name=password]').fill('Fictif-Recette-Gaia-29-Local');
  await page.getByRole('button', {name:'Se connecter'}).click();
  const origins = [];
  let firstRadius;
  for (const [slug, name, color] of [
    ['recette-alpe', 'Atelier des Alpes', '#983a27'],
    ['recette-jura', 'Bureau du Jura', '#175b53'],
  ]) {
    await page.goto(`${supplier}/workspaces/new`);
    const form = page.locator('form[action="/workspaces"]');
    const needsCorrection = slug === 'recette-alpe';
    if (await form.getByLabel('Rayon des angles (px)', {exact:true}).count()) throw Error('Rayon encore configurable à la création');
    for (const [key, value] of Object.entries({slug,name,color,email: needsCorrection ? 'direction-erronee@example.invalid' : email,logoUrl:'/gaia.svg'})) {
      await form.locator(`[name=${key}]`).fill(value);
    }
    await form.getByRole('button').click();
    const handoff = page.locator(`form[action="/workspaces/${slug}/handoff"] button`);
    async function readInvitation() {
      const deadline = Date.now() + 120000;
      while (!(await handoff.isVisible())) {
        if (Date.now() > deadline) throw Error(`Invitation indisponible : ${slug}`);
        await page.waitForTimeout(800);
        await page.goto(supplier);
      }
      await handoff.click();
      return page.getByLabel('Lien d’invitation').inputValue();
    }
    let invitation = await readInvitation();
    if (needsCorrection) {
      await page.getByRole('button', {name:'Confirmer la transmission'}).click();
      const row = await rowAction(slug, 'Corriger l’adresse e-mail…');
      const correction = row.locator('form[action$="/correct-email"]');
      await correction.locator('input[name=email]').fill(email);
      await correction.getByRole('button', {name:'Corriger et créer un nouveau lien'}).click();
      const replacement = await readInvitation();
      if (replacement === invitation) throw Error('Lien non renouvelé');
      await assertRejectedInvitation(invitation, 'remplacé');
      invitation = replacement;
    }
    const origin = new URL(invitation).origin;
    if (new URL(origin).hostname !== `${slug}.localhost`) throw Error('Origine inattendue');
    await page.goto(origin);
    await page.getByRole('heading', {name:'Connexion'}).waitFor();
    await page.goto(invitation);
    const password = `Fictif-${slug}-2026!`;
    await page.waitForFunction(() => {
      const logo = document.querySelector('header img');
      return logo?.complete && logo.naturalWidth > 0;
    });
    const lockedAddress = page.getByLabel('Adresse e-mail');
    const passwordField = page.getByLabel('Choisissez un mot de passe', {exact:true});
    const confirmation = page.locator('input[name=confirmation]');
    const activate = page.getByRole('button', {name:'Créer mon accès'});
    await lockedAddress.waitFor();
    if (await lockedAddress.inputValue() !== email || await lockedAddress.isEditable()) throw Error('Adresse invitée absente ou modifiable');
    if (await page.getByRole('button', {name:'Modifier', exact:true}).count()) throw Error('Action Modifier sur l’invitation');
    const style = await activate.evaluate(button => {
      const css = getComputedStyle(button);
      return [css.backgroundColor, css.borderTopLeftRadius];
    });
    const expectedColor = slug === 'recette-alpe' ? 'rgb(152, 58, 39)' : 'rgb(23, 91, 83)';
    if (style[0] !== expectedColor) throw Error(`Couleur incorrecte : ${name} (${style[0]})`);
    firstRadius ??= style[1];
    if (style[1] !== firstRadius) throw Error(`Rayon différent entre les espaces : ${style[1]} au lieu de ${firstRadius}`);
    if (needsCorrection) {
      await passwordField.fill('court');
      await confirmation.fill('court');
      await activate.click();
      await page.locator('form').getByRole('alert').waitFor();
      if (!await passwordField.evaluate(input => input === document.activeElement && input.getAttribute('aria-invalid') === 'true')) {
        throw Error('Mot de passe court non signalé');
      }
    }
    await passwordField.fill(password);
    await confirmation.fill('Confirmation incorrecte');
    const revealPassword = page.getByRole('button', {name:'Afficher : choisissez un mot de passe'});
    const revealConfirmation = page.getByRole('button', {name:'Afficher : répétez-le'});
    await revealPassword.click();
    if (await passwordField.getAttribute('type') !== 'text' || await confirmation.getAttribute('type') !== 'password') {
      throw Error('Visibilité du premier mot de passe non indépendante');
    }
    await revealConfirmation.click();
    await revealPassword.click();
    if (await passwordField.getAttribute('type') !== 'password' || await confirmation.getAttribute('type') !== 'text') {
      throw Error('Visibilité de la confirmation non indépendante');
    }
    await revealConfirmation.click();
    await activate.click();
    await page.locator('form').getByRole('alert').waitFor();
    if (!await confirmation.evaluate(input => input === document.activeElement)) throw Error('Focus absent du champ invalide');
    await confirmation.fill(password);
    await activate.click();
    await page.waitForURL('**/connexion?invitation=acceptee');
    await assertRejectedInvitation(invitation, 'utilisé');
    await page.goto(`${origin}/connexion`);
    const address = page.getByLabel('Adresse e-mail');
    const signInPassword = page.getByLabel('Mot de passe', {exact:true});
    const continueButton = page.getByRole('button', {name:'Continuer', exact:true});
    const modify = page.getByRole('button', {name:'Modifier', exact:true});
    if (needsCorrection) {
      const emailError = page.locator('form').getByRole('alert');
      const apiRequests = [];
      const recordApiRequest = request => {
        const url = new URL(request.url());
        if (url.origin === origin && url.pathname.startsWith('/api/')) apiRequests.push(url.pathname);
      };
      const unknown = 'compte-inconnu@example.invalid';
      page.on('request', recordApiRequest);
      try {
        for (const invalid of ['adresse-invalide', 'camille@menuiserie']) {
          await address.fill(invalid);
          await continueButton.click();
          await emailError.waitFor();
          if (await signInPassword.count()) throw Error(`Adresse mal formée acceptée : ${invalid}`);
          const describedBy = (await address.getAttribute('aria-describedby'))?.split(/\s+/) ?? [];
          const errorId = await emailError.evaluate(element => element.closest('[id]')?.id);
          if (!errorId || !describedBy.includes(errorId) || !await address.evaluate(input =>
            input === document.activeElement && input.getAttribute('aria-invalid') === 'true'
          )) throw Error(`Erreur d’adresse non associée au champ ciblé : ${invalid}`);
          await address.fill(unknown);
          await emailError.waitFor({state:'hidden'});
          if (await address.getAttribute('aria-invalid') === 'true') throw Error('Adresse corrigée encore signalée');
        }
        if (apiRequests.length) throw Error(`Appel API pendant la saisie de l’adresse : ${apiRequests.join(', ')}`);
      } finally {
        page.off('request', recordApiRequest);
      }
      await continueButton.click();
      await signInPassword.fill(password);
      await page.getByRole('button', {name:'Se connecter'}).click();
      await page.getByText('Adresse e-mail ou mot de passe incorrect.').waitFor();
      if (await address.inputValue() !== unknown || await address.isEditable()) throw Error('Adresse perdue ou déverrouillée après échec');
      await modify.click();
      if (await address.inputValue() !== unknown || !await address.evaluate(input => document.activeElement === input)) {
        throw Error('Adresse non rétablie ou non ciblée');
      }
      await continueButton.click();
      if (await signInPassword.inputValue() || await signInPassword.getAttribute('type') !== 'password') {
        throw Error('Mot de passe conservé après Modifier');
      }
      await page.reload();
      await continueButton.waitFor();
      if (await address.inputValue() || page.url() !== `${origin}/connexion`) throw Error('Adresse conservée après rechargement');
    }
    await address.fill(email);
    await continueButton.click();
    await signInPassword.fill(password);
    const reveal = page.getByRole('button', {name:'Afficher : mot de passe'});
    await reveal.click();
    if (await signInPassword.getAttribute('type') !== 'text' || await signInPassword.inputValue() !== password) {
      throw Error('Mot de passe non affiché ou effacé');
    }
    await reveal.click();
    await page.getByRole('button', {name:'Se connecter'}).click();
    await page.getByRole('heading', {name:'Espace de travail'}).waitFor();
    await page.getByText(name, {exact:true}).first().waitFor();
    origins.push(origin);
    if (needsCorrection) {
      await page.goto(supplier);
      await rowAction(slug, 'Modifier l’apparence');
      const branding = page.locator('form[action$="/branding"]');
      if (await branding.getByLabel('Rayon des angles (px)', {exact:true}).count()) throw Error('Rayon encore configurable après création');
      await branding.locator('[name=name]').fill('Atelier du Léman');
      await branding.locator('[name=color]').fill('#152b46');
      await branding.getByRole('button').click();
      await page.getByText('Atelier du Léman', {exact:true}).first().waitFor();
    }
  }
  await page.getByRole('button', {name:'Se déconnecter'}).click();
  await page.getByRole('heading', {name:'Connexion'}).waitFor();
  await page.goto(origins[0]);
  await page.getByRole('heading', {name:'Espace de travail'}).waitFor();
  await page.getByText('Atelier du Léman', {exact:true}).first().waitFor();
  return 'GAIA_RECETTE_OK';
}
