async page => {
  const supplier = new URL(page.url()).origin;
  if (new URL(supplier).hostname !== '127.0.0.1') throw Error('Recette locale uniquement');
  const email = 'direction@example.invalid';
  const rgb = (red, green, blue) => `rgb(${red}, ${green}, ${blue})`;
  function equal(actual, expected, subject) {
    if (actual !== expected) throw Error(`${subject} : ${actual} au lieu de ${expected}`);
  }
  const rendered = (locator, property) => locator.evaluate((element, property) =>
    getComputedStyle(element).getPropertyValue(property), property);
  async function renderedContrast(control, foregroundProperty, background, backgroundProperty) {
    const [foregroundColor, backgroundColor] = await Promise.all([
      rendered(control, foregroundProperty), rendered(background, backgroundProperty),
    ]);
    return control.evaluate((_, colors) => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const ctx = canvas.getContext('2d');
      const [a, b] = colors.map(color => {
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, 1, 1);
        const [r, g, b, alpha] = ctx.getImageData(0, 0, 1, 1).data;
        if (alpha !== 255) throw Error(`Couleur non opaque : ${color}`);
        const linear = [r, g, b].map(channel => {
          const value = channel / 255;
          return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
      });
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    }, [foregroundColor, backgroundColor]);
  }
  async function assertContrast(subject, threshold, control, property, surface, surfaceProperty = 'background-color') {
    const contrast = await renderedContrast(control, property, surface, surfaceProperty);
    if (contrast < threshold) throw Error(`${subject} : contraste de ${contrast.toFixed(3)}:1, seuil de ${threshold}:1`);
  }
  async function assertPaintedContrast(subject, control, edge, surface) {
    const paints = await control.evaluate((element, edge) => {
      const css = getComputedStyle(element);
      return Number.parseFloat(css.getPropertyValue(`${edge}-width`)) > 0
        && !['none', 'hidden'].includes(css.getPropertyValue(`${edge}-style`));
    }, edge);
    if (!paints) throw Error(`${subject} : contour non visible`);
    await assertContrast(subject, 3, control, `${edge}-color`, surface);
  }
  async function savePrimary(slug, color) {
    await page.goto(supplier);
    await rowAction(slug, 'Modifier l’apparence');
    await page.getByLabel('Couleur des actions').fill(color);
    await page.getByRole('button', {name:'Enregistrer l’apparence'}).click();
    await page.getByRole('heading', {name:'Espaces', exact:true}).waitFor();
  }
  async function assertPreview(color, text) {
    await page.goto(supplier);
    await rowAction('recette-alpe', 'Modifier l’apparence');
    equal(await rendered(page.locator('.preview-button'), 'color'), color, 'Texte du bouton dans l’aperçu');
    if (!(await page.locator('.preview-note').textContent()).includes(text)) throw Error('Contraste de l’aperçu incorrect');
  }
  async function assertProviderSidebar() {
    const sidebar = page.locator('aside.sidebar');
    equal(await rendered(sidebar, 'background-image'),
      `linear-gradient(${rgb(238, 242, 246)}, ${rgb(247, 249, 251)} 60%)`, 'Dégradé de la console');
    equal(await rendered(sidebar, 'border-right-color'), rgb(235, 238, 242), 'Filet de la console');
  }
  async function assertProviderHover(button) {
    await button.hover();
    equal(await rendered(button, 'background-color'), rgb(28, 48, 87), 'Survol de l’action fournisseur');
    equal(await rendered(button, 'border-top-color'), rgb(28, 48, 87), 'Bordure au survol de l’action fournisseur');
  }
  async function workspaceColors(heading) {
    const gradient = await rendered(page.getByRole('main'), 'background-image');
    const panel = page.getByRole('region', {name: await heading.textContent()});
    const shadow = await rendered(panel, 'box-shadow');
    equal(await rendered(panel, 'background-color'), rgb(255, 255, 255), 'Panneau blanc');
    equal(gradient.slice(gradient.lastIndexOf('), ') + 3), `${rgb(241, 244, 248)} 65%)`, 'Fin neutre du dégradé');
    const top = gradient.match(/^linear-gradient\((rgb\(\d+, \d+, \d+\))/)?.[1];
    const depth = shadow.match(/^rgba\((\d+), (\d+), (\d+), ([\d.]+)\) 0px ([\d.]+)px ([\d.]+)px 0px$/);
    const rootSize = Number.parseFloat(await rendered(page.locator('html'), 'font-size'));
    if (!top || !depth || !(rootSize > 0)
      || Math.abs(Number(depth[5]) - 0.75 * rootSize) > 0.001
      || Math.abs(Number(depth[6]) - 2 * rootSize) > 0.001) {
      throw Error(`Dégradé ou géométrie de l’ombre inattendus : ${gradient} / ${shadow} (1rem = ${rootSize}px)`);
    }
    if (Math.abs(Number(depth[4]) - 18 / 255) > 0.001) throw Error(`Opacité de l’ombre incorrecte : ${shadow}`);
    return [top, rgb(...depth.slice(1, 4))];
  }
  async function assertBrandedWorkspace(heading, hue) {
    for (const [index, tint] of (await workspaceColors(heading)).entries()) {
      const [red, green, blue] = tint.match(/\d+/g).map(Number);
      const matches = hue === 'warm' ? red > green && green > blue : green > blue && blue > red;
      if (!matches) {
        throw Error(`${index ? 'Ombre' : 'Dégradé'} sans la teinte de l’espace : ${tint} (${hue})`);
      }
    }
  }

  async function assertSlowFontReload(origin) {
    let release;
    const hold = new Promise(resolve => { release = resolve; });
    const fonts = /\/(?:geist|outfit)-variable\.woff2$/;
    await page.route(fonts, async route => {
      await hold;
      await route.continue();
    });
    try {
      await page.goto(`${origin}/connexion`, {waitUntil:'domcontentloaded'});
      const heading = page.getByRole('heading', {name:'Connexion'});
      const next = page.getByRole('button', {name:'Continuer'});
      await heading.waitFor();
      await next.waitFor();
      await page.waitForFunction(() => ['Geist', 'Outfit'].every(family =>
        [...document.fonts].some(font => font.family === family && font.status === 'loading')));
      const fallback = await next.boundingBox();
      release();
      await page.waitForFunction(() => ['Geist', 'Outfit'].every(family =>
        [...document.fonts].some(font => font.family === family && font.status === 'loaded')));
      const loaded = await next.boundingBox();
      if (!fallback || !loaded || fallback.width !== loaded.width || Math.abs(fallback.y - loaded.y) > 2) {
        throw Error('Le chargement des polices décale le bouton de connexion.');
      }
    } finally {
      release();
      await page.unroute(fonts);
    }
  }

  equal(await rendered(page.locator('body'), 'background-image'),
    `linear-gradient(${rgb(230, 235, 241)} 0%, ${rgb(243, 245, 248)} 38%, ${rgb(255, 255, 255)} 78%)`,
    'Dégradé de connexion fournisseur');
  const providerSignIn = page.getByRole('button', {name:'Se connecter'});
  await assertProviderHover(providerSignIn);

  async function assertRejectedInvitation(invitation, state) {
    await page.goto(invitation);
    const error = page.getByRole('alert').filter({hasText:'Ce lien d’invitation est incomplet ou n’est plus valable'});
    await error.waitFor();
    equal(await rendered(error, 'border-top-color'), rgb(189, 73, 63), 'Bordure de l’erreur d’invitation');
    equal(await rendered(error, 'background-color'), rgb(253, 245, 244), 'Fond de l’erreur d’invitation');
    equal(await rendered(error, 'color'), rgb(15, 17, 21), 'Texte de l’erreur d’invitation');
    if (await page.getByLabel('Adresse e-mail').count()) throw Error(`Adresse affichée pour un lien ${state}`);
  }
  // Une action de ligne est en clair ou derrière les trois points de la ligne.
  async function rowAction(slug, name) {
    const row = page.locator(`#espace-${slug}`);
    const action = row.getByText(name, {exact:true});
    if (await action.evaluate(element => element.closest('.menu')?.matches(':not(:popover-open)'))) {
      await row.getByRole('button', {name:/^Autres actions/}).click();
    }
    await action.click();
    return row;
  }

  const focused = locator => locator.evaluate(element => element === document.activeElement);
  async function renewByKeyboard(slug) {
    await page.goto(supplier);
    const row = page.locator(`#espace-${slug}`);
    await row.getByRole('button', {name:/^Autres actions/}).press('Enter');
    const trigger = row.getByRole('button', {name:'Renouveler le lien…', exact:true});
    const dialog = row.getByRole('dialog', {name:'Renouveler la première invitation ?'});
    const cancel = dialog.getByRole('button', {name:'Annuler'});
    const confirm = dialog.getByRole('button', {name:'Renouveler le lien'});
    await trigger.press('Enter');
    if (!await focused(cancel)) throw Error('Le renouvellement ne place pas le focus sur Annuler');
    for (const key of ['Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab']) {
      await page.keyboard.press(key);
      if (await page.evaluate(() => document.activeElement !== document.body && !document.activeElement.closest('dialog:modal'))) {
        throw Error('Focus échappé du dialogue de renouvellement');
      }
    }
    await page.keyboard.press('Escape');
    if (await dialog.isVisible() || !await focused(trigger)) throw Error('Échap ne rend pas le focus à l’action de ligne');
    await page.keyboard.press('Enter');
    await cancel.press('Enter');
    if (await dialog.isVisible() || !await focused(trigger)) throw Error('Annuler ne rend pas le focus à l’action de ligne');
    await page.keyboard.press('Enter');
    const [posted] = await Promise.all([
      page.waitForResponse(response => response.url() === `${supplier}/workspaces/${slug}/reissue` && response.request().method() === 'POST'),
      confirm.press('Enter'),
    ]);
    equal(posted.status(), 303, 'Redirection du renouvellement');
  }

  await page.locator('[name=email]').fill('fournisseur@example.invalid');
  await page.locator('[name=password]').fill('Fictif-Recette-Gaia-29-Local');
  await providerSignIn.click();
  const origins = [];
  let firstRadius;
  for (const {slug, name, color, hue} of [
    {slug:'recette-alpe', name:'Atelier des Alpes', color:'#983a27', hue:'warm'},
    {slug:'recette-jura', name:'Bureau du Jura', color:'#175b53', hue:'teal'},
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
      const url = page.getByLabel('Lien d’invitation');
      const confirm = page.getByRole('button', {name:'Confirmer la transmission'});
      await page.locator('.back-link').focus();
      await page.keyboard.press('Tab');
      if (!await url.evaluate(input => input === document.activeElement && input.matches(':focus-visible') && input.readOnly)) {
        throw Error('Lien de transmission non accessible au clavier');
      }
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], {origin: supplier});
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.press('ControlOrMeta+c');
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      if (!copied || copied !== await url.inputValue()) throw Error('Lien de transmission non copié');
      await page.keyboard.press('Tab');
      if (!await confirm.evaluate(button => button === document.activeElement)) throw Error('Confirmation non accessible après le lien');
      await page.locator('.back-link').click();
      await handoff.waitFor();
      await handoff.click();
      return copied;
    }
    let invitation = await readInvitation();
    if (needsCorrection) {
      await page.getByRole('button', {name:'Confirmer la transmission'}).click();
      const row = await rowAction(slug, 'Corriger l’adresse e-mail…');
      const endpoint = `/workspaces/${slug}/correct-email`;
      const correction = row.locator(`form[action="${endpoint}"]`);
      const address = correction.locator('input[name=email]');
      if (!await focused(address)) throw Error('Focus initial absent de la correction');
      const csrf = await correction.locator('input[name=csrf]').inputValue();
      const unauthorised = await page.request.post(`${supplier}${endpoint}`, {headers:{Origin:supplier}, form:{csrf:'invalid', email}});
      equal(unauthorised.status(), 403, 'Correction avec jeton CSRF invalide');
      if ((await unauthorised.text()).includes(`action="${endpoint}"`)) throw Error('Formulaire de correction après refus CSRF');
      const escaped = await page.request.post(`${supplier}${endpoint}`, {headers:{Origin:supplier}, form:{csrf, email:'direction"&@example.invalid'}});
      equal(escaped.status(), 400, 'Correction avec adresse invalide');
      if (!(await escaped.text()).includes('direction&quot;&amp;@example.invalid')) throw Error('Adresse refusée non échappée');
      const submitted = 'direction+retry@example.invalid';
      await address.fill(submitted);
      const [rejected] = await Promise.all([
        page.waitForResponse(response => response.url() === `${supplier}${endpoint}` && response.request().method() === 'POST'),
        correction.getByRole('button', {name:'Corriger et créer un nouveau lien'}).click(),
      ]);
      equal(rejected.status(), 400, 'Correction sans inspection du déploiement');
      const retry = page.locator(`form[action="${endpoint}"]`);
      await page.getByRole('alert').filter({hasText:'Impossible de vérifier le déploiement enregistré'}).waitFor();
      await page.getByText(name, {exact:true}).waitFor();
      equal(await retry.locator('input[name=email]').inputValue(), submitted, 'Adresse conservée pour réessayer');
      equal(await retry.getByRole('link', {name:'Annuler'}).getAttribute('href'), `/#espace-${slug}`, 'Retour à la ligne');
      if (await page.locator('input[type=password], input[name=provisionSecret], input[name=invitationUrl]').count()) {
        throw Error('Données secrètes affichées sur le formulaire de correction');
      }
      await retry.locator('input[name=email]').fill(email);
      await retry.getByRole('button', {name:'Corriger et créer un nouveau lien'}).click();
      const replacement = await readInvitation();
      if (replacement === invitation) throw Error('Lien non renouvelé');
      await page.getByRole('button', {name:'Confirmer la transmission'}).click();
      await assertRejectedInvitation(invitation, 'remplacé');
      invitation = replacement;
    } else {
      await renewByKeyboard(slug);
      const replacement = await readInvitation();
      if (replacement === invitation) throw Error('Le renouvellement a conservé l’ancien lien');
      await page.getByRole('button', {name:'Confirmer la transmission'}).click();
      await assertRejectedInvitation(invitation, 'renouvelé');
      invitation = replacement;
    }
    const origin = new URL(invitation).origin;
    if (new URL(origin).hostname !== `${slug}.localhost`) throw Error('Origine inattendue');
    await page.goto(origin);
    await page.getByRole('heading', {name:'Connexion'}).waitFor();
    if (needsCorrection) await assertSlowFontReload(origin);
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
    await assertBrandedWorkspace(page.getByRole('heading', {name:'Bienvenue'}), hue);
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
      equal(await branding.locator('[name=color]').inputValue(), color, 'Couleur enregistrée dans la console');
      await assertProviderSidebar();
      await assertProviderHover(branding.getByRole('button'));
      await branding.locator('[name=name]').fill('Atelier du Léman');
      await branding.locator('[name=color]').fill('#263e6c');
      await branding.getByRole('button').click();
      await page.getByText('Atelier du Léman', {exact:true}).first().waitFor();
      await assertPreview(rgb(255, 255, 255), 'Texte blanc sur cette couleur : 10,6:1.');
    }
  }
  await page.goto(supplier);
  const rows = page.locator('.workspace-table tbody tr');
  const [firstRow, secondRow] = [rows.nth(0), rows.nth(1)];
  const [firstMenu, secondMenu] = [firstRow, secondRow].map(row => row.getByRole('button', {name:/^Autres actions/}));
  const paint = locator => rendered(locator, 'background-color');
  const menuPaint = () => Promise.all([firstRow, firstMenu, secondRow, secondMenu].map(paint));
  const closed = await menuPaint();
  await secondMenu.press('Enter');
  const [firstRowFill, firstMenuFill, secondRowFill, secondMenuFill] = await menuPaint();
  equal([firstRowFill, firstMenuFill].join('|'), closed.slice(0, 2).join('|'), 'Première ligne inchangée');
  equal(secondRowFill, rgb(241, 244, 248), 'Fond de la ligne du menu ouvert');
  equal(secondMenuFill, secondRowFill, 'Fond du bouton du menu ouvert');
  await page.keyboard.press('Escape');
  equal((await menuPaint()).join('|'), closed.join('|'), 'Fonds rétablis après fermeture du menu');
  if (!await secondMenu.evaluate(button => button.matches(':focus-visible') && getComputedStyle(button).outlineStyle === 'solid')) {
    throw Error('Anneau de focus absent du bouton du menu');
  }

  const jura = await rowAction('recette-jura', 'Renouveler le lien…');
  await jura.getByRole('dialog').getByRole('button', {name:'Renouveler le lien'}).click();
  const refusedRenewal = jura.getByText('Renouvellement refusé', {exact:true});
  const deadline = Date.now() + 10_000;
  while (!(await refusedRenewal.isVisible())) {
    if (Date.now() > deadline) throw Error('Renouvellement d’une invitation utilisée non classé comme refusé');
    await page.waitForTimeout(200);
    await page.reload();
  }
  if (await jura.locator('form[action$="/reissue"], form[action$="/correct-email"]').count()) {
    throw Error('Action de renouvellement encore disponible après refus');
  }
  const csrf = await page.locator('form[action="/logout"] input[name=csrf]').inputValue();
  for (const slug of ['recette-jura', 'inexistant']) {
    const path = `/workspaces/${slug}/correct-email`;
    const response = await page.request.post(`${supplier}${path}`, {headers:{Origin:supplier}, form:{csrf, email}});
    equal(response.status(), 400, 'Correction impossible');
    if ((await response.text()).includes(`action="${path}"`)) throw Error('Formulaire de correction inutilisable');
  }
  await page.goto(`${supplier}/?vue=a-traiter`);
  await page.getByRole('link', {name:'À traiter 0', exact:true}).waitFor();
  if (await jura.count()) throw Error('Renouvellement refusé présent dans la file À traiter');

  await page.goto(origins[1]);
  await page.getByRole('button', {name:'Se déconnecter'}).click();
  await page.getByRole('heading', {name:'Connexion'}).waitFor();
  await page.goto(origins[0]);
  await page.getByRole('heading', {name:'Espace de travail'}).waitFor();
  await page.getByText('Atelier du Léman', {exact:true}).first().waitFor();
  const [navyTop, navyShadow] = await workspaceColors(page.getByRole('heading', {name:'Espace de travail'}));
  equal(navyTop, rgb(221, 228, 236), 'Dégradé de référence');
  equal(navyShadow, rgb(24, 43, 68), 'Ombre de référence');
  await page.getByRole('button', {name:'Se déconnecter'}).click();
  await page.getByRole('heading', {name:'Connexion'}).waitFor();

  await savePrimary('recette-alpe', '#fff9f5');
  await page.goto(`${origins[0]}/connexion`);
  const signInPanel = page.getByRole('region', {name:'Connexion'});
  const addressField = page.getByLabel('Adresse e-mail');
  const submit = page.getByRole('button', {name:'Continuer', exact:true});
  await submit.waitFor();
  equal(await rendered(submit, 'background-color'), rgb(255, 249, 245), 'Fond presque blanc conservé');
  await assertContrast('Libellé du bouton clair', 4.5, submit, 'color', submit);
  await assertPaintedContrast('Bordure du bouton clair', submit, 'border-top', signInPanel);
  await assertPaintedContrast('Bordure du champ e-mail', addressField, 'border-top', signInPanel);
  await addressField.fill(email);
  await page.keyboard.press('Tab');
  if (!await submit.evaluate(element => element.matches(':focus-visible'))) throw Error('Focus clavier absent du bouton clair');
  await assertPaintedContrast('Focus du bouton clair', submit, 'outline', signInPanel);
  await submit.click();
  const modifyAddress = page.getByRole('button', {name:'Modifier', exact:true});
  await modifyAddress.waitFor();
  await assertContrast('Action soulignée Modifier', 4.5, modifyAddress, 'color',
    modifyAddress.locator('..'));
  await page.goto(`${origins[0]}/invitation`);
  const returnLink = page.getByRole('link', {name:'Retour à la connexion'});
  const rejectedPanel = page.getByRole('region', {name:'Bienvenue'});
  await returnLink.waitFor();
  await assertContrast('Lien de retour à la connexion', 4.5, returnLink, 'color', rejectedPanel);
  await page.keyboard.press('Tab');
  if (!await returnLink.evaluate(element => element.matches(':focus-visible'))) throw Error('Focus clavier absent du lien');
  await assertPaintedContrast('Focus du lien de retour', returnLink, 'outline', rejectedPanel);

  for (const color of ['#757575', '#857779']) {
    await savePrimary('recette-alpe', color);
    await page.goto(`${origins[0]}/connexion`);
    await submit.waitFor();
    await assertContrast(`Libellé du bouton ${color}`, 4.5, submit, 'color', submit);
    const restingFill = await rendered(submit, 'background-color');
    await submit.hover();
    await page.waitForFunction(({button, restingFill}) => getComputedStyle(button).backgroundColor !== restingFill,
      {button: await submit.elementHandle(), restingFill});
    await submit.evaluate(button => Promise.all(button.getAnimations().map(animation => animation.finished)));
    await assertContrast(`Libellé du bouton ${color} au survol`, 4.5, submit, 'color', submit);
  }
  await savePrimary('recette-alpe', '#ffffff');
  await assertPreview(rgb(0, 0, 0), 'Texte noir sur cette couleur : 21,0:1.');
  return 'GAIA_RECETTE_OK';
}
