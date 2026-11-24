async page => {
  const supplier = new URL(page.url()).origin;
  if (new URL(supplier).hostname !== '127.0.0.1') throw Error('Recette locale uniquement');
  const email = 'direction@example.invalid';
  await page.locator('[name=email]').fill('fournisseur@example.invalid');
  await page.locator('[name=password]').fill('Fictif-Recette-Gaia-29-Local');
  await page.getByRole('button', {name:'Se connecter'}).click();
  const origins = [];
  for (const [slug, name, color, radius] of [
    ['recette-alpe', 'Atelier des Alpes', '#983a27', '8'],
    ['recette-jura', 'Bureau du Jura', '#175b53', '16'],
  ]) {
    await page.goto(supplier);
    const form = page.locator('form[action="/workspaces"]');
    for (const [key, value] of Object.entries({slug,name,color,radius,email,logoUrl:'/gaia.svg'})) {
      await form.locator(`[name=${key}]`).fill(value);
    }
    await form.getByRole('button').click();
    const handoff = page.locator(`form[action="/workspaces/${slug}/handoff"] button`);
    const deadline = Date.now() + 120000;
    while (!(await handoff.isVisible())) {
      if (Date.now() > deadline) throw Error(`Provisionnement incomplet : ${slug}`);
      await page.waitForTimeout(800);
      await page.goto(supplier);
    }
    await handoff.click();
    const invitation = await page.locator('[readonly]').inputValue();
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
    await page.getByLabel('Mot de passe', {exact:true}).fill(password);
    await page.getByLabel('Confirmer le mot de passe').fill(password);
    await page.getByRole('button', {name:'Activer mon accès'}).click();
    await page.getByLabel('Adresse e-mail').fill(email);
    await page.getByLabel('Mot de passe', {exact:true}).fill(password);
    await page.getByRole('button', {name:'Se connecter'}).click();
    await page.getByRole('heading', {name:'Espace de travail'}).waitFor();
    await page.getByText(name, {exact:true}).first().waitFor();
    origins.push(origin);
  }
  await page.getByRole('button', {name:'Se déconnecter'}).click();
  await page.getByRole('heading', {name:'Connexion'}).waitFor();
  await page.goto(origins[0]);
  await page.getByRole('heading', {name:'Espace de travail'}).waitFor();
  await page.getByText('Atelier des Alpes', {exact:true}).first().waitFor();
  return 'GAIA_RECETTE_OK';
}
