async page => {
  const supplier = new URL(page.url()).origin;
  if (new URL(supplier).hostname !== '127.0.0.1') throw Error('Recette locale uniquement');
  const email = 'direction@example.invalid';
  await page.locator('[name=email]').fill('fournisseur@example.invalid');
  await page.locator('[name=password]').fill('Fictif-Recette-Gaia-29-Local');
  await page.getByRole('button', {name:'Se connecter'}).click();
  const origins = [];
  let firstRadius;
  for (const [slug, name, color] of [
    ['recette-alpe', 'Atelier des Alpes', '#983a27'],
    ['recette-jura', 'Bureau du Jura', '#175b53'],
  ]) {
    await page.goto(supplier);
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
      const row = page.locator(`#espace-${slug}`);
      await row.getByText('Corriger l’adresse e-mail', {exact:true}).click();
      const correction = row.locator('form[action$="/correct-email"]');
      await correction.locator('input[name=email]').fill(email);
      await correction.getByRole('button').click();
      const replacement = await readInvitation();
      if (replacement === invitation) throw Error('Lien non renouvelé');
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
    const passwordField = page.getByLabel('Mot de passe', {exact:true});
    const confirmation = page.locator('input[name=confirmation]');
    const activate = page.getByRole('button', {name:'Activer mon accès'});
    const style = await activate.evaluate(button => {
      const css = getComputedStyle(button);
      return [css.backgroundColor, css.borderTopLeftRadius];
    });
    const expectedColor = slug === 'recette-alpe' ? 'rgb(152, 58, 39)' : 'rgb(23, 91, 83)';
    if (style[0] !== expectedColor) throw Error(`Couleur incorrecte : ${name} (${style[0]})`);
    firstRadius ??= style[1];
    if (style[1] !== firstRadius) throw Error(`Rayon différent entre les espaces : ${style[1]} au lieu de ${firstRadius}`);
    if (needsCorrection) {
      await passwordField.fill('tropBref');
      await confirmation.fill('tropBref');
      await activate.click();
      await page.locator('form').getByRole('alert').waitFor();
      if (!await passwordField.evaluate(input => input === document.activeElement && input.getAttribute('aria-invalid') === 'true')) {
        throw Error('Mot de passe court non signalé');
      }
    }
    await passwordField.fill(password);
    await confirmation.fill('Confirmation incorrecte');
    await activate.click();
    await page.locator('form').getByRole('alert').waitFor();
    if (!await confirmation.evaluate(input => input === document.activeElement)) throw Error('Focus absent du champ invalide');
    await confirmation.fill(password);
    await activate.click();
    await page.getByLabel('Adresse e-mail').fill(email);
    await page.getByLabel('Mot de passe', {exact:true}).fill(password);
    await page.getByRole('button', {name:'Se connecter'}).click();
    await page.getByRole('heading', {name:'Espace de travail'}).waitFor();
    await page.getByText(name, {exact:true}).first().waitFor();
    origins.push(origin);
    if (needsCorrection) {
      await page.goto(supplier);
      const row = page.locator(`#espace-${slug}`);
      await row.getByText('Modifier l’apparence', {exact:true}).click();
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
