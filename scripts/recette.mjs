import { execFileSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import tenants from './recette-tenants.json' with { type: 'json' };
import { accountMenuOf } from './recette-account-menu.mjs';
import replayAdministration from './recette-administration.mjs';
import replayFeedback, { feedbackMessage } from './recette-avis.mjs';
import { deploymentRefusal } from './recette-refusal.mjs';
import { closesOn, keepsUnsavedText } from './recette-unsaved-text.mjs';

const supplier = process.env.GAIA_PROVIDER_ORIGIN;
if (!supplier || new URL(supplier).hostname !== '127.0.0.1') throw Error('Recette locale uniquement');
// What the recette must never print, not even in an error: the fictitious avis (ADR 0002), the secrets met on the way.
const sensitive = new Set([feedbackMessage]);

async function replay(page) {
  const resolution = { width: 1366, height: 900 };
  await page.setViewportSize(resolution);
  const violations = [];
  await page.exposeFunction('recordGaiaCspViolation', directive => violations.push(directive));
  await page.addInitScript(() => {
    // The Admin recipe installs a fake clock; timeOrigin no longer identifies a document.
    window.gaiaReplayDocument = crypto.randomUUID();
    document.addEventListener('securitypolicyviolation', event => {
      const publicPath = value => {
        const url = URL.parse(value);
        return url ? `${url.hostname}${url.pathname}` : value;
      };
      if (event.disposition === 'enforce') void window.recordGaiaCspViolation(
        `${event.effectiveDirective} ${publicPath(event.blockedURI)} sur ${publicPath(event.documentURI)} (${publicPath(event.sourceFile)}:${event.lineNumber}:${event.columnNumber})`,
      );
    });
  });
  const assets = new Map();
  page.on('response', response => {
    const { origin, pathname } = new URL(response.url());
    if (['font', 'stylesheet', 'image', 'script'].includes(response.request().resourceType())) {
      assets.set(`${origin}${pathname}`, response);
    }
  });
  const email = 'direction@example.invalid';
  const [correctionTenant, renewalTenant] = tenants;
  const initialLogo = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="240" height="96" viewBox="0 0 240 96">'
    + '<circle cx="48" cy="48" r="32" fill="#1F2A44"/><rect x="96" y="34" width="128" height="28" rx="14" fill="#1F2A44"/></svg>');
  const origins = [];
  const rgb = (red, green, blue) => `rgb(${red}, ${green}, ${blue})`;
  // DESIGN.md rouge-texte (#B9453B): an error under a field and the frame of an error written in red.
  const rougeTexte = rgb(185, 69, 59);
  function equal(actual, expected, subject) {
    if (actual !== expected) throw Error(`${subject} : ${actual} au lieu de ${expected}`);
  }
  const documentIdentity = () => page.evaluate(() => window.gaiaReplayDocument);
  async function expectNewDocument(previous, subject) {
    if (await documentIdentity() === previous) throw Error(`${subject} doit charger un nouveau document.`);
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
    await workspace(slug).getByRole('rowheader').getByRole('link').click();
    await page.getByLabel('Couleur des actions').fill(color);
    await page.getByRole('button', {name:'Enregistrer l’apparence'}).click();
    await page.getByText('Apparence enregistrée.', {exact:true}).waitFor();
    await page.getByRole('navigation', {name:'Fil d’Ariane'}).getByRole('link', {name:'Espaces', exact:true}).click();
    await page.getByRole('heading', {name:'Espaces', exact:true}).waitFor();
  }
  async function assertProviderAssets(response) {
    const policy = response.headers()['content-security-policy'] ?? '';
    if (!/script-src 'nonce-[^']+' 'strict-dynamic'/.test(policy)) throw Error('CSP fournisseur sans nonce');
    const resource = async (path, format, size) => {
      const asset = assets.get(`${supplier}${path}`);
      if (!asset?.ok() || !format.test(asset.headers()['content-type']) || (await asset.body()).length < size) {
        throw Error(`Ressource fournisseur indisponible : ${path}`);
      }
    };
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await page.waitForFunction(() => {
      const logo = document.querySelector('header img');
      return logo?.complete && logo.naturalWidth > 0;
    });
    await resource('/gaia.svg', /image\/svg\+xml/, 100);
    // The tab icon: declared by the page, served, and allowed to stay in the browser cache. Answered
    // no-store, it would keep Chrome from restoring a page from its back-forward cache (#280).
    const icons = await page.locator('head link[rel="icon"], head link[rel="apple-touch-icon"]')
      .evaluateAll(links => links.map(link => `${link.rel} ${link.getAttribute('href')} ${link.type}`));
    equal(icons.join(' | '), 'icon /icon.svg image/svg+xml | apple-touch-icon /apple-icon.png ', 'Icônes d’onglet déclarées');
    for (const [path, format] of [['/icon.svg', /image\/svg\+xml/], ['/apple-icon.png', /image\/png/]]) {
      const icon = await page.request.get(`${supplier}${path}`);
      const cache = icon.headers()['cache-control'] ?? '';
      if (!icon.ok() || !format.test(icon.headers()['content-type']) || /\bno-store\b/.test(cache)) {
        throw Error(`Icône d’onglet mal servie : ${path} (HTTP ${icon.status()}, ${cache})`);
      }
    }
    for (const [url, asset] of assets) {
      if (!url.startsWith(`${supplier}/_next/static/`)) continue;
      if (!asset.ok()) throw Error('Ressource Next.js non servie');
      assertImmutable(asset, url);
    }
    if (![...assets.keys()].some(url => url.startsWith(`${supplier}/_next/`) && url.endsWith('.js'))) {
      throw Error('Aucun script de la console n’a été servi.');
    }
  }
  async function workspaceColors(heading) {
    const gradient = await rendered(page.locator('.gaia-screen'), 'background-image');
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
  async function assertBrandedWorkspace(heading, primaryChannels) {
    const order = [0, 1, 2].sort((a, b) => primaryChannels[b] - primaryChannels[a]);
    for (const [index, tint] of (await workspaceColors(heading)).entries()) {
      const channels = tint.match(/\d+/g).map(Number);
      const [strongest, middle, weakest] = order.map(channel => channels[channel]);
      if (!(strongest > middle && middle > weakest)) {
        throw Error(`${index ? 'Ombre' : 'Dégradé'} sans la teinte de l’espace : ${tint} (${rgb(...primaryChannels)})`);
      }
    }
  }

  function assertImmutable(response, url) {
    const cache = response?.headers()['cache-control'] ?? '';
    if (!/\bpublic\b/.test(cache) || !/\bmax-age=[1-9]\d*\b/.test(cache) || !/\bimmutable\b/.test(cache) || /\bno-store\b/.test(cache)) {
      throw Error(`Ressource sans cache immuable : ${url} (${cache})`);
    }
  }

  async function renderedFaces(session, selectors) {
    const { root } = await session.send('DOM.getDocument');
    return Promise.all(selectors.map(async selector => {
      const { nodeId } = await session.send('DOM.querySelector', { nodeId:root.nodeId, selector });
      const { fonts } = await session.send('CSS.getPlatformFontsForNode', { nodeId });
      return fonts.map(({ familyName, isCustomFont }) => ({ familyName, isCustomFont }));
    }));
  }

  async function fontSession(target) {
    const session = await target.context().newCDPSession(target);
    await session.send('DOM.enable');
    await session.send('CSS.enable');
    return session;
  }

  const signInText = ['h1', 'button[type=submit]'];
  async function assertWarmFonts(origin) {
    const coldDocument = await documentIdentity();
    const preloads = await page.locator('link[rel=preload][as=font][type="font/woff2"][crossorigin]')
      .evaluateAll(links => links.map(link => link.href));
    // Geist, Geist Mono (the code of the chat's answers, #318) and Outfit.
    if (new Set(preloads).size !== 3 || preloads.some(url => !url.startsWith(`${origin}/_next/static/media/`) || !url.endsWith('.woff2'))) {
      throw Error(`Trois polices locales versionnées doivent être préchargées : ${preloads.join(', ')}`);
    }
    for (const url of preloads) {
      const response = assets.get(url);
      if (!response?.ok() || !/font\/woff2/.test(response.headers()['content-type'])) throw Error(`Police indisponible : ${url}`);
      assertImmutable(response, url);
    }
    await page.goto(`${origin}/connexion?recette=polices`);
    await expectNewDocument(coldDocument, 'La navigation de recette');
    const transfers = await page.evaluate(urls => urls.map(url => performance.getEntriesByName(url)
      .map(({ transferSize, decodedBodySize }) => ({ transferSize, decodedBodySize }))), preloads);
    if (transfers.some(entries => entries.length !== 1 || entries[0].transferSize !== 0 || entries[0].decodedBodySize <= 0)) {
      throw Error(`Polices non réutilisées sans transfert : ${JSON.stringify(transfers)}`);
    }
    const session = await fontSession(page);
    try {
      const faces = await renderedFaces(session, signInText);
      for (const [index, family] of ['Outfit', 'Geist'].entries()) {
        if (!faces[index].some(font => font.isCustomFont && font.familyName.startsWith(family))) {
          throw Error(`Police ${family} non rendue après navigation : ${JSON.stringify(faces[index])}`);
        }
      }
      console.log(`OK : ${origin} — Outfit/Geist rendues, transferts de polices ${transfers.map(([entry]) => entry.transferSize).join('/')} octet.`);
    } finally {
      await session.detach();
    }
    return preloads;
  }

  async function assertSlowFontReload(origin, urls) {
    // A separate browser context keeps cold-load interception out of the normal HTTP cache test.
    const context = await page.context().browser().newContext();
    const coldPage = await context.newPage();
    coldPage.setDefaultTimeout(12_000);
    let release;
    const hold = new Promise(resolve => { release = resolve; });
    const requests = new Set();
    await coldPage.route(url => urls.includes(url.href), async route => {
      requests.add(route.request().url());
      await hold;
      await route.continue();
    });
    const session = await fontSession(coldPage);
    try {
      await coldPage.goto(`${origin}/connexion`, {waitUntil:'domcontentloaded'});
      await coldPage.getByRole('heading', {name:'Connexion'}).waitFor();
      const next = coldPage.getByRole('button', {name:'Continuer'});
      await next.waitFor();
      await coldPage.waitForFunction(() => [...document.fonts].filter(font => font.status === 'loading').length >= 2);
      equal(requests.size, urls.length, 'Polices retardées');
      // Cross the short optional-font block period before releasing either response.
      await coldPage.waitForTimeout(300);
      const fallbackFonts = await renderedFaces(session, signInText);
      if (fallbackFonts.some(used => !used.length || used.some(font => font.isCustomFont))) {
        throw Error('Police de repli non utilisée pendant le chargement.');
      }
      const fallback = await next.boundingBox();
      release();
      await coldPage.waitForFunction(() => [...document.fonts].filter(font => font.status === 'loaded').length >= 2);
      const loaded = await next.boundingBox();
      if (!fallback || !loaded || fallback.width !== loaded.width || Math.abs(fallback.y - loaded.y) > 2) {
        throw Error('Le chargement des polices décale le bouton de connexion.');
      }
      equal(JSON.stringify(await renderedFaces(session, signInText)), JSON.stringify(fallbackFonts), 'Aucune substitution tardive de police');
      console.log(`OK : ${origin} — repli maintenu après 300 ms et réception des polices : ${fallbackFonts.flat().map(font => font.familyName).join('/')}.`);
    } finally {
      release();
      await coldPage.unrouteAll({behavior:'wait'});
      await session.detach();
      await context.close();
    }
  }

  await assertProviderAssets(await page.goto(`${supplier}/connexion`));
  await assertSlowFontReload(supplier, await assertWarmFonts(supplier));

  async function assertProviderSignInBrand({ desktop }) {
    const header = page.locator('.gaia-brand');
    const logo = header.getByRole('img', {name:'Gaia', exact:true});
    const panel = page.getByRole('region', {name:'Connexion'});
    equal(await header.locator('img').count(), 1, 'Un seul logo à la connexion fournisseur');
    equal((await header.innerText()).trim(), '', 'Marque fournisseur non répétée en texte');
    const image = await logo.boundingBox();
    const card = await panel.boundingBox();
    if (!image || !card || image.width <= image.height || image.y + image.height > card.y) {
      throw Error('Logo horizontal fournisseur absent au-dessus du panneau');
    }
    if (desktop) {
      equal(image.width, 150, 'Largeur du logo fournisseur');
      equal(card.width, 420, 'Largeur du panneau fournisseur');
    } else if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) {
      throw Error('Défilement horizontal de la connexion fournisseur sur mobile');
    }
  }

  // The fields of the page Apparence before they are saved (#235, #236): the colour Gaia paints for a pale or a grey
  // one, said under the field; Gaia's colour put back; the preview following each change; « Annuler les
  // modifications » coming back to the saved values; nothing saved before « Enregistrer l’apparence ».
  async function assertBrandingDraft(branding, preview) {
    const accent = branding.getByLabel('Couleur des actions');
    const title = branding.getByLabel('Nom affiché');
    const save = branding.getByRole('button', {name:'Enregistrer l’apparence', exact:true});
    const cancel = branding.getByRole('button', {name:'Annuler les modifications'});
    const reset = branding.getByRole('button', {name:'Remettre la couleur de Gaia'});
    const painted = () => preview.locator('.gaia-preview-window').first().evaluate(element =>
      getComputedStyle(element).getPropertyValue('--gaia-accent').trim().toUpperCase());
    const saved = {name:await title.inputValue(), color:await accent.inputValue()};
    // At Gaia's colour, there is nothing to put back, and nothing has changed.
    equal(saved.color, '#263e6c', 'Couleur de Gaia avant les essais');
    equal(await reset.count(), 0, '« Remettre la couleur de Gaia » à la couleur de Gaia');
    equal(await cancel.count(), 0, '« Annuler les modifications » sans modification');
    for (const [written, line, shown] of [
      ['#FDF1B8', 'Trop pâle pour se voir sur le blanc\u00a0: Gaia l’affiche en #FBE169.', '#FBE169'],
      ['#8A8A8A', 'Grise, elle paraîtrait désactivée\u00a0: Gaia l’affiche en #404040.', '#404040'],
    ]) {
      await accent.fill(written);
      await branding.getByText(line, {exact:true}).waitFor();
      equal(await accent.getAttribute('aria-invalid'), null, 'Couleur corrigée acceptée');
      await page.waitForFunction(({element, shown}) =>
        getComputedStyle(element).getPropertyValue('--gaia-accent').trim().toUpperCase() === shown,
      {element:await preview.locator('.gaia-preview-window').first().elementHandle(), shown});
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw Error(`Défilement horizontal avec la couleur ${written}`);
    }
    await cancel.waitFor();
    await reset.click();
    await waitForFocus(accent);
    equal(await accent.inputValue(), '#263e6c', 'Couleur de Gaia remise');
    await reset.waitFor({state:'hidden'});
    equal(await painted(), '#263E6C', 'Aperçu à la couleur de Gaia');
    // Changed, the fields come back to what the espace holds.
    await accent.fill('#D00013');
    await title.fill('Atelier du Léman essai');
    await preview.getByText('Atelier du Léman essai', {exact:true}).first().waitFor();
    equal(await painted(), '#D00013', 'Aperçu à la couleur écrite');
    await cancel.click();
    await waitForFocus(save);
    await cancel.waitFor({state:'hidden'});
    equal(await accent.inputValue(), saved.color, 'Couleur remise par « Annuler les modifications »');
    equal(await title.inputValue(), saved.name, 'Nom remis par « Annuler les modifications »');
    // Nothing reaches the espace before the save: the page opened again shows what it holds.
    await accent.fill('#D00013');
    await page.reload();
    await title.waitFor();
    equal(await accent.inputValue(), saved.color, 'Couleur non enregistrée avant « Enregistrer l’apparence »');
    equal(await cancel.count(), 0, 'Page rouverte sans modification');
    console.log('OK : couleur pâle et grise corrigées sous le champ, couleur de Gaia remise, aperçu en direct, modifications annulées, rien enregistré avant l’enregistrement.');
  }

  // The logo of an espace (#232–#234), on its page Apparence: a file refused under its field, a white logo that
  // Gaia shows at the couleur des actions, and a logo for a light background; saved, the espace serves them at
  // its own address, shows the logo for a light background in their place, and forgets them once removed.
  async function assertLogos(branding, origin) {
    const notifications = page.getByRole('region', {name:'Notifications'});
    const saved = notifications.getByText('Apparence enregistrée.', {exact:true});
    await page.clock.fastForward(6000);
    await saved.waitFor({state:'hidden'});
    const logo = branding.getByRole('group', {name:'Logo (facultatif)', exact:true});
    const lightLogo = branding.getByRole('group', {name:'Logo pour fond clair (facultatif)', exact:true});
    const drawing = fill => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="240" height="96" viewBox="0 0 240 96">`
      + `<circle cx="48" cy="48" r="32" fill="${fill}"/><rect x="96" y="34" width="128" height="28" rx="14" fill="${fill}"/></svg>`);
    const choose = (field, name, mimeType, buffer) => field.locator('input[type="file"]').setInputFiles({name, mimeType, buffer});
    await choose(logo, 'photo.webp', 'image/webp', Buffer.from('RIFF\0\0\0\0WEBPVP8 '));
    await logo.getByText('Ce fichier n’est pas une image SVG ou PNG.', {exact:true}).waitFor();
    await choose(logo, 'blanc.svg', 'image/svg+xml', drawing('#FFFFFF'));
    await logo.getByText('blanc.svg', {exact:true}).waitFor();
    await logo.getByText('Ce logo est blanc ou gris clair\u00a0: il ne se verrait pas sur les fonds clairs. Comme il n’a qu’une couleur, Gaia l’affiche à la couleur des actions.', {exact:true}).waitFor();
    equal(await logo.getByRole('alert').count(), 0, 'Erreur du fichier refusé effacée par le fichier suivant');
    await choose(lightLogo, 'nuit.svg', 'image/svg+xml', drawing('#1F2A44'));
    await lightLogo.getByText('nuit.svg', {exact:true}).waitFor();
    await lightLogo.getByText('Affiché à la place du logo, qui est trop clair.', {exact:true}).waitFor();
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw Error('Défilement horizontal de la page Apparence avec ses logos');
    // The logo is a symbol the employees may not recognise: the name shows under it (#235), in the preview first.
    const showName = branding.getByRole('checkbox', {name:'Afficher aussi le nom de l’entreprise'});
    await branding.getByText('Afficher aussi le nom de l’entreprise', {exact:true}).click();
    if (!await showName.isChecked()) throw Error('Case « Afficher aussi le nom de l’entreprise » non cochée');
    await page.getByRole('region', {name:'Aperçu', exact:true}).locator('.gaia-brand[data-with-name]').first().waitFor();
    await branding.getByRole('button', {name:'Enregistrer l’apparence', exact:true}).click();
    await saved.waitFor();
    if (!await showName.isChecked()) throw Error('Case « Afficher aussi le nom de l’entreprise » non enregistrée');
    // Read back from the espace: the thumbnails now come from it, through the console.
    for (const [field, variant] of [[logo, 'logo'], [lightLogo, 'light-logo']]) {
      await page.waitForFunction(({element, variant}) => {
        const image = element.querySelector('img');
        return new RegExp(`/branding/logos/${variant}\\?v=[0-9a-f]{16}$`).test(image?.getAttribute('src') ?? '') && image.complete && image.naturalWidth > 0;
      }, {element:await field.elementHandle(), variant});
    }
    // Removed and not saved, the logos come back with « Annuler les modifications » (#236).
    for (const field of [logo, lightLogo]) await field.getByRole('button', {name:'Retirer', exact:true}).click();
    await branding.getByRole('button', {name:'Annuler les modifications'}).click();
    for (const field of [logo, lightLogo]) await field.getByRole('button', {name:'Retirer', exact:true}).waitFor();
    equal(await branding.getByRole('button', {name:'Annuler les modifications'}).count(), 0, 'Logos remis par « Annuler les modifications »');
    await page.clock.fastForward(6000);
    await saved.waitFor({state:'hidden'});

    const brandingPage = page.url();
    await page.goto(origin);
    // The logo is too clear: the espace shows the logo for a light background in its place.
    await page.waitForFunction(() => {
      const image = document.querySelector('.gaia-brand img');
      return /^\/api\/branding\/light-logo\?v=[0-9a-f]{16}$/.test(image?.getAttribute('src') ?? '') && image.complete && image.naturalWidth > 0;
    });
    // The name shows under the logo, whole, and nothing covers it.
    const placed = await page.evaluate(() => {
      const brand = document.querySelector('.gaia-brand[data-with-name]');
      const name = brand?.querySelector('.gaia-brand-name');
      if (!brand || !name) return 'nom absent sous le logo';
      const logo = brand.querySelector('img').getBoundingClientRect();
      const box = name.getBoundingClientRect();
      if (box.top < logo.bottom - 1) return 'nom à côté du logo';
      if (name.scrollWidth > name.clientWidth + 1 || name.scrollHeight > name.clientHeight + 1) return 'nom tronqué';
      // The brand lets the pointer through (pointer-events: none): it takes it for the time of the reading.
      brand.style.pointerEvents = 'auto';
      const covering = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      brand.style.pointerEvents = '';
      return name.contains(covering) ? null : `nom recouvert par ${covering?.tagName.toLowerCase()}.${[...covering?.classList ?? []].join('.')}`;
    });
    if (placed) throw Error(`Nom de l’entreprise sous le logo : ${placed}`);
    equal(await page.locator('.gaia-brand-name').first().innerText(), 'Atelier du Léman', 'Nom affiché sous le logo');
    const served = await page.evaluate(async () => {
      const response = await fetch('/api/branding/logo');
      return {status:response.status, type:response.headers.get('content-type'), policy:response.headers.get('content-security-policy'),
        sniff:response.headers.get('x-content-type-options'), etag:response.headers.get('etag'), body:await response.text()};
    });
    equal(served.status, 200, 'Logo servi par l’espace');
    equal(served.type, 'image/svg+xml', 'Type du logo servi');
    equal(served.policy, 'default-src \'none\'; sandbox', 'Logo servi dans un bac à sable');
    equal(served.sniff, 'nosniff', 'Type du logo imposé');
    if (!/^"[0-9a-f]{64}"$/.test(served.etag ?? '') || !served.body.includes('#FFFFFF')) throw Error('Logo servi sans son empreinte ou sans son dessin');

    // Removed, the logos leave the espace.
    await page.goto(brandingPage);
    for (const field of [logo, lightLogo]) await field.getByRole('button', {name:'Retirer', exact:true}).click();
    await branding.getByText('Afficher aussi le nom de l’entreprise', {exact:true}).click();
    await branding.getByRole('button', {name:'Enregistrer l’apparence', exact:true}).click();
    await saved.waitFor();
    for (const field of [logo, lightLogo]) await field.getByText('Ajouter un logo', {exact:true}).waitFor();
    await page.clock.fastForward(6000);
    await saved.waitFor({state:'hidden'});
    await page.goto(origin);
    await page.locator('.gaia-brand').getByText('Atelier du Léman', {exact:true}).waitFor();
    equal(await page.locator('.gaia-brand img').count(), 0, 'Logo retiré de l’espace');
    equal(await page.evaluate(async () => (await fetch('/api/branding/logo')).status), 404, 'Logo retiré plus servi');

    // A logo with a white part and no background (#353): Gaia corrects nothing and the console warns, still
    // once the apparence is saved and its page opened again. The espace shows the logo as it is, without a plate.
    await page.goto(brandingPage);
    const whitePart = 'Une partie de ce logo est blanche et ne se verra pas. Ajoutez la version du logo avec son propre fond.';
    await choose(logo, 'alpe-texte-blanc.svg', 'image/svg+xml', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="240" height="96" viewBox="0 0 240 96">'
      + '<path d="M48 14 82 80H14Z" fill="#F59A6B"/><rect x="104" y="30" width="120" height="14" rx="7" fill="#FFFFFF"/>'
      + '<rect x="104" y="54" width="80" height="12" rx="6" fill="#FFFFFF"/></svg>'));
    await logo.getByText('alpe-texte-blanc.svg', {exact:true}).waitFor();
    await logo.getByText(whitePart, {exact:true}).waitFor();
    await branding.getByRole('button', {name:'Enregistrer l’apparence', exact:true}).click();
    await saved.waitFor();
    await page.reload();
    await logo.getByText('alpe-texte-blanc.svg', {exact:true}).waitFor();
    await logo.getByText(whitePart, {exact:true}).waitFor();
    await page.goto(origin);
    await page.waitForFunction(() => {
      const image = document.querySelector('.gaia-brand img');
      return /^\/api\/branding\/logo\?v=[0-9a-f]{16}$/.test(image?.getAttribute('src') ?? '') && image.complete && image.naturalWidth > 0;
    });
    equal(await page.locator('.gaia-brand .gaia-brand-logo').count(), 0, 'Logo en partie blanc montré tel quel, sans plaque ni masque');
    // Removed again: the espace is left without a logo.
    await page.goto(brandingPage);
    await logo.getByRole('button', {name:'Retirer', exact:true}).click();
    await branding.getByRole('button', {name:'Enregistrer l’apparence', exact:true}).click();
    await saved.waitFor();
    await logo.getByText('Ajouter un logo', {exact:true}).waitFor();
    await page.clock.fastForward(6000);
    await saved.waitFor({state:'hidden'});

    await page.goto(brandingPage);
    await branding.getByLabel('Nom affiché').waitFor();
    console.log('OK : logo refusé, logo blanc annoncé, logo pour fond clair affiché à sa place avec le nom dessous, servis par l’espace puis retirés ; logo en partie blanc averti, encore après l’enregistrement et un rechargement (#353).');
  }

  // An espace without a logo shows its name in its place (its logo is checked by assertLogos); one whose logo was
  // chosen at its creation (#237) shows it, its name kept for screen readers.
  async function assertEnterpriseSignInBrand(name, {logo = false} = {}) {
    const header = page.locator('.gaia-brand');
    await header.getByText(name, {exact:true}).waitFor({state:'attached'});
    await page.getByText(`Espace de ${name}`, {exact:true}).waitFor();
    if (logo) {
      await page.waitForFunction(() => {
        const image = document.querySelector('.gaia-brand img');
        return /^\/api\/branding\/logo\?v=[0-9a-f]{16}$/.test(image?.getAttribute('src') ?? '') && image.complete && image.naturalWidth > 0;
      });
    } else {
      equal(await header.locator('img').count(), 0, `Logo de l’espace ${name}`);
    }
  }

  await assertProviderSignInBrand({desktop:true});
  await page.setViewportSize({width:320, height:700});
  await assertProviderSignInBrand({desktop:false});
  await page.setViewportSize(resolution);

  async function dismissSignInError() {
    const notifications = page.getByRole('region', {name:'Notifications'});
    const toast = notifications.getByRole('alertdialog');
    const message = toast.getByRole('alert');
    const close = toast.getByRole('button', {name:'Fermer la notification', exact:true});
    const pictogram = toast.locator('svg[aria-hidden="true"]:has(use[href$="/icons.svg#alerte"])');
    await message.waitFor();
    equal(await toast.count(), 1, 'Une seule notification visible après les actions successives');
    const viewport = page.viewportSize();
    await page.setViewportSize({width:320, height:700});
    try {
      await pictogram.waitFor();
      const [text, button] = await Promise.all([message.elementHandle(), close.elementHandle()]);
      try {
        await page.waitForFunction(([text, button]) => {
          const target = button.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(text);
          const lines = [...range.getClientRects()].filter(line => line.width && line.height);
          return document.documentElement.scrollWidth <= innerWidth
            && target.width >= 44 && target.height >= 44
            && target.left >= 0 && target.right <= innerWidth && target.top >= 0 && target.bottom <= innerHeight
            && lines.length > 0 && lines.every(line =>
              line.left >= 0 && line.right <= innerWidth && line.top >= 0 && line.bottom <= innerHeight
              && (line.right <= target.left || line.left >= target.right || line.bottom <= target.top || line.top >= target.bottom));
        }, [text, button], {timeout:3000});
      } catch (cause) {
        if (cause.name !== 'TimeoutError') throw cause;
        throw Error('Notification illisible ou cible de fermeture inaccessible à 320 pixels', {cause});
      } finally {
        await Promise.all([text.dispose(), button.dispose()]);
      }
      const previousFocus = await page.evaluateHandle(() => document.activeElement);
      try {
        await page.keyboard.press('F6');
        await waitForFocus(notifications);
        for (let i = 0; i < 8 && !await focused(close); i++) await page.keyboard.press('Tab');
        await waitForFocus(close);
        if (!await close.evaluate(button => button.matches(':focus-visible'))) {
          throw Error('Focus clavier absent de la fermeture de la notification');
        }
        await page.keyboard.press('Enter');
        await message.waitFor({state:'hidden'});
        await toast.waitFor({state:'hidden'});
        await page.waitForFunction(previous => previous === document.activeElement, previousFocus);
      } finally {
        await previousFocus.dispose();
      }
    } finally {
      await page.setViewportSize(viewport);
    }
  }

  async function providerSignIn() {
    const address = page.getByLabel('Adresse e-mail', {exact:true});
    const next = page.getByRole('button', {name:'Continuer', exact:true});
    const password = page.getByLabel('Mot de passe', {exact:true});
    const requests = [];
    const record = request => {
      if (request.url().startsWith(`${supplier}/api/`)) requests.push(request);
    };
    page.on('request', record);
    await page.evaluate(() => document.fonts.ready);
    const labelAppearance = field => field.evaluate(input => {
      const label = input.labels[0];
      const marker = getComputedStyle(label, '::after');
      return { color:getComputedStyle(label).color, marker:marker.content, markerColor:marker.color };
    });
    const valid = await labelAppearance(address);
    if (!valid.marker.includes('*') || valid.markerColor !== valid.color) {
      throw Error('Le champ obligatoire doit être marqué sans être présenté comme invalide.');
    }
    await next.focus();
    await page.mouse.move(0, 0);
    const normal = await Promise.all(['background-color', 'border-color'].map(property => rendered(address, property)));
    await address.hover();
    const hover = await address.evaluate(async input => {
      await Promise.all(input.getAnimations().map(animation => animation.finished));
      const style = getComputedStyle(input);
      return [style.backgroundColor, style.borderColor];
    });
    if (hover.some((color, index) => color === normal[index])) throw Error('Survol non visible sur le champ modifiable.');
    const stableValidation = await preserveGeometry(next);
    await address.fill('adresse-invalide');
    await address.press('Enter');
    await page.getByRole('region', {name:'Connexion'}).getByRole('alert').waitFor();
    const invalid = await labelAppearance(address);
    if (invalid.color === valid.color || invalid.markerColor !== invalid.color) {
      throw Error('Le changement d’état du champ n’est pas visible sur son libellé.');
    }
    await stableValidation('Validation de l’adresse de connexion');
    if (await password.count() || !await focused(address)) throw Error('La connexion fournisseur accepte une adresse invalide');
    await address.fill('inconnu@example.invalid');
    await page.keyboard.press('Tab');
    if (!await next.evaluate(button => button.matches(':focus-visible'))) throw Error('Focus clavier de connexion absent');
    await page.keyboard.press('Enter');
    await waitForFocus(password);
    if (requests.length || await address.isEditable()) throw Error('Étape e-mail fournisseur non locale ou adresse encore modifiable');
    await assertProviderSignInBrand({desktop:true});
    await page.setViewportSize({width:320, height:700});
    await assertProviderSignInBrand({desktop:false});
    await page.setViewportSize(resolution);
    page.off('request', record);

    const submit = page.getByRole('button', {name:/^(Se connecter|Connexion…)$/});
    await password.fill('Mot-de-passe-fictif-incorrect!');
    const reveal = page.getByRole('button', {name:'Afficher\u00a0: mot de passe'});
    await page.keyboard.press('Tab');
    if (!await focused(reveal) || !await reveal.evaluate(button => button.matches(':focus-visible'))) {
      throw Error('Le bouton de visibilité du mot de passe n’est pas accessible au clavier');
    }
    await page.keyboard.press('Space');
    equal(await password.getAttribute('type'), 'text', 'Mot de passe fournisseur visible sur demande');
    equal(await reveal.getAttribute('aria-pressed'), 'true', 'État accessible du mot de passe visible');
    if (!await focused(reveal)) throw Error('Le focus quitte la commande de visibilité');
    await page.keyboard.press('Enter');
    equal(await password.getAttribute('type'), 'password', 'Mot de passe masqué à la soumission');
    equal(await reveal.getAttribute('aria-pressed'), 'false', 'État accessible du mot de passe masqué');
    equal(await password.inputValue(), 'Mot-de-passe-fictif-incorrect!', 'Mot de passe conservé après affichage');
    if (!await focused(reveal)) throw Error('Le focus quitte la commande après masquage');
    await assertPressFeedback(submit);
    for (const width of [resolution.width, 390]) {
      await page.setViewportSize({width, height:900});
      await password.fill('Mot-de-passe-fictif-incorrect!');
      const stableSignIn = await preserveGeometry(password, submit);
      await holdProviderPost(`${supplier}/api/login`, async release => {
        await submit.click();
        await page.getByRole('button', {name:'Connexion…', exact:true}).waitFor();
        await stableSignIn('Connexion en cours');
        await assertSpinnerMotion(submit);
        await clickAtCenter(submit);
        await waitForFocus(submit);
        release();
        await page.getByRole('alertdialog', {name: /mot de passe incorrect/i}).waitFor();
        await stableSignIn('Échec de connexion');
        await waitForFocus(submit);
      });
    }
    await page.setViewportSize(resolution);
    await dismissSignInError();
    if (await address.isEditable() || await address.inputValue() !== 'inconnu@example.invalid') {
      throw Error('Adresse fournisseur perdue ou déverrouillée après échec');
    }
    const modify = page.getByRole('button', {name:'Modifier', exact:true});
    // « Modifier » is an underlined action (DESIGN.md, button-tertiary): under the mouse its line goes to 2 px and
    // its text to Geist 650, and its width does not change.
    const modifierStyle = () => modify.evaluate(element => {
      const css = getComputedStyle(element);
      return {weight: css.fontWeight, thickness: css.textDecorationThickness, line: css.textDecorationLine, width: element.getBoundingClientRect().width};
    });
    await page.mouse.move(0, 0);
    const rest = await modifierStyle();
    await modify.hover();
    const hovered = await modifierStyle();
    if (!rest.line.includes('underline') || rest.weight !== '500' || hovered.weight !== '650' || hovered.thickness !== '2px'
      || hovered.width !== rest.width) {
      throw Error(`Le survol de Modifier ne l’épaissit pas sans bouger : ${JSON.stringify({rest, hovered})}.`);
    }
    await modify.click();
    if (!await focused(address)) throw Error('Modifier ne rend pas le focus à l’adresse fournisseur');
    requests.length = 0;
    page.on('request', record);
    await address.fill(`  ${process.env.GAIA_PROVIDER_EMAIL.toUpperCase()}  `);
    await address.press('Enter');
    await page.waitForFunction(() => document.activeElement?.matches('input[name="password"]'));
    page.off('request', record);
    if (requests.length) throw Error('L’étape e-mail du fournisseur a déclenché une requête');
    if (await password.inputValue() || await password.getAttribute('type') !== 'password') throw Error('Mot de passe conservé après Modifier');
    await password.fill(process.env.GAIA_PROVIDER_PASSWORD);
    const signInDocument = await documentIdentity();
    await password.press('Enter');
    await page.waitForURL(`${supplier}/`);
    await page.getByRole('heading', {name:'Espaces', exact:true}).waitFor();
    await expectNewDocument(signInDocument, 'La connexion du fournisseur');
  }

  async function assertRejectedInvitation(invitation, state) {
    await page.goto(invitation);
    const error = page.getByRole('alert').filter({hasText:'Ce lien d’invitation est incomplet ou n’est plus valable'});
    await error.waitFor();
    equal(await rendered(error, 'border-top-color'), rougeTexte, 'Bordure de l’erreur d’invitation');
    equal(await rendered(error, 'background-color'), rgb(253, 245, 244), 'Fond de l’erreur d’invitation');
    equal(await rendered(error, 'color'), rgb(15, 17, 21), 'Texte de l’erreur d’invitation');
    if (await page.getByLabel('Adresse e-mail').count()) throw Error(`Adresse affichée pour un lien ${state}`);
  }
  // The identifier no longer shows under the name (#230): a row is found by the link of its name.
  const workspace = slug => page.getByRole('row').filter({
    has: page.getByRole('rowheader').locator(`[id="espace-${slug}"]`),
  });

  const focused = locator => locator.evaluate(element => element === document.activeElement);
  async function clickAtCenter(locator) {
    const box = await locator.boundingBox();
    if (!box) throw Error('Commande absente du point de clic');
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  }
  async function assertPressFeedback(control) {
    for (const reduced of [false, true]) {
      await page.emulateMedia({reducedMotion: reduced ? 'reduce' : 'no-preference'});
      await control.hover();
      await page.mouse.down();
      try {
        const element = await control.elementHandle();
        try {
          await page.waitForFunction(({element, reduced}) => {
            const css = getComputedStyle(element);
            const scale = new DOMMatrix(css.transform === 'none' ? undefined : css.transform).a;
            return reduced ? Math.abs(scale - 1) < 0.001 && css.filter !== 'none' : scale < 0.995;
          }, {element, reduced}, {timeout:5000});
        } finally {
          await element.dispose();
        }
      } finally {
        // Release on the control without submitting; a long drag would scroll the page.
        await page.evaluate(() => {
          window.gaiaCancelPress = event => event.preventDefault();
          document.addEventListener('click', window.gaiaCancelPress, true);
        });
        await page.mouse.up();
        await page.evaluate(() => {
          document.removeEventListener('click', window.gaiaCancelPress, true);
          delete window.gaiaCancelPress;
        });
        await page.emulateMedia({reducedMotion:null});
      }
    }
  }
  async function assertSpinnerMotion(control) {
    try {
      await page.emulateMedia({reducedMotion:'no-preference'});
      await control.evaluate(element => {
        if (!element.getAnimations({subtree:true}).some(animation => animation.effect?.getTiming().iterations === Infinity)) {
          throw Error('Le chargement ne présente pas de mouvement continu');
        }
      });
      // Under reduced motion the ring does not turn: it pales and comes back (DESIGN.md), changing its opacity only.
      await page.emulateMedia({reducedMotion:'reduce'});
      await page.waitForFunction(element => {
        const continuous = element.getAnimations({subtree:true}).filter(animation => animation.effect?.getTiming().iterations === Infinity);
        return continuous.length > 0 && continuous.every(animation => animation.effect.getKeyframes().every(frame =>
          Object.keys(frame).every(key => ['offset', 'computedOffset', 'easing', 'composite', 'opacity'].includes(key))));
      }, await control.elementHandle());
    } finally {
      await page.emulateMedia({reducedMotion:null});
    }
  }
  async function waitForFocus(locator) {
    const element = await locator.elementHandle();
    try {
      await page.waitForFunction(element => document.activeElement === element, element);
    } catch (error) {
      const current = await locator.page().evaluate(() => {
        const element = document.activeElement;
        return [element?.tagName, element?.getAttribute('role'), element?.getAttribute('aria-label') ?? element?.textContent?.trim().slice(0, 80)].filter(Boolean).join(' / ');
      });
      throw Error(`Focus attendu sur ${locator} ; reçu sur ${current}`, { cause:error });
    } finally {
      await element.dispose();
    }
  }

  async function preserveGeometry(...controls) {
    async function boxes() {
      // FieldFeedback sizes its reservation in a ResizeObserver. Flush that
      // measurement and its finite transition before sampling adjacent controls.
      await page.evaluate(async () => {
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        await Promise.allSettled([...document.querySelectorAll('.gaia-field-feedback-reserved')]
          .flatMap(field => field.getAnimations()).map(animation => animation.finished));
      });
      return Promise.all(controls.map(control => control.evaluate(async element => {
        // A dialog grows as it enters (DESIGN.md): what it holds is measured once every finite movement has ended.
        await Promise.allSettled(element.ownerDocument.getAnimations()
          .filter(animation => animation.effect?.getTiming().iterations !== Infinity).map(animation => animation.finished));
        const {x, y, width, height} = element.getBoundingClientRect();
        if (!width || !height) throw Error('Une commande a disparu pendant l’action');
        return {x:x + scrollX, y:y + scrollY, width, height};
      })));
    }
    const before = await boxes();
    return async subject => {
      const after = await boxes();
      after.forEach((box, index) => {
        for (const key of ['x', 'y', 'width', 'height']) {
          if (Math.abs(box[key] - before[index][key]) > 0.75) throw Error(`${subject} : déplacement de la commande ${index + 1} (${key} : ${before[index][key]} → ${box[key]})`);
        }
      });
    };
  }

  async function clickOutside(dialog) {
    const box = await dialog.boundingBox();
    const {width, height} = page.viewportSize();
    const point = [[2, 2], [width - 2, 2], [2, height - 2], [width - 2, height - 2]]
      .find(([x, y]) => x < box.x || x > box.x + box.width || y < box.y || y > box.y + box.height);
    if (!point) throw Error('Aucun point du fond hors du dialogue');
    await page.mouse.click(...point);
  }

  async function holdProviderPost(endpoint, run, mockedResponse) {
    const release = Promise.withResolvers();
    let requests = 0;
    let routeError;
    const hold = async route => {
      if (route.request().method() !== 'POST') return route.continue();
      requests++;
      await release.promise;
      try {
        await (mockedResponse ? route.fulfill(mockedResponse) : route.continue());
      } catch (error) {
        routeError ??= error;
      }
    };
    await page.route(endpoint, hold);
    try {
      await run(release.resolve);
      if (routeError) throw routeError;
      equal(requests, 1, 'Un seul POST malgré les activations répétées');
    } finally {
      release.resolve();
      await page.unroute(endpoint, hold);
    }
  }

  // A dialog grows as it enters (DESIGN.md): its place is measured once every finite movement has ended.
  async function enteredFully() {
    await page.evaluate(() => Promise.allSettled(document.getAnimations()
      .filter(animation => animation.effect?.getTiming().iterations !== Infinity).map(animation => animation.finished)));
  }

  async function renewByKeyboard(slug, workspaceName) {
    await page.goto(`${supplier}/workspaces/${slug}/access`);
    const trigger = page.getByRole('button', {name:'Renouveler le lien', exact:true});
    const dialog = page.getByRole('dialog', {name:'Renouveler la première invitation\u00a0?', exact:true});
    const cancel = dialog.getByRole('button', {name:'Annuler'});
    const confirm = dialog.getByRole('button', {name:/^(Renouveler le lien|Opération en cours…)$/});
    const endpoint = `${supplier}/api/workspaces/${slug}/invitation/reissue`;
    const operations = [];
    const recordOperation = request => {
      if (request.method() === 'POST' && request.url().startsWith(`${supplier}/api/workspaces/${slug}/`)) {
        operations.push(request);
      }
    };
    page.on('request', recordOperation);
    await trigger.waitFor();
    async function openRenewal() {
      await trigger.press('Enter');
      await dialog.waitFor();
      await enteredFully();
      await waitForFocus(cancel);
    }
    await openRenewal();
    const viewport = page.viewportSize();
    for (const width of [390, 640]) {
      await page.setViewportSize({width, height:844});
      const {y, height} = await dialog.boundingBox();
      const bottom = 844 - y - height;
      if (width < 640 ? bottom < 0 || bottom > 20 : Math.abs(y - bottom) > 1) {
        throw Error(`Position du dialogue à ${width} px : marges haute et basse ${y} / ${bottom}.`);
      }
    }
    await page.setViewportSize(viewport);
    await dialog.getByText(workspaceName, {exact:true}).waitFor();
    await dialog.getByText(/même adresse/i).waitFor();
    await dialog.getByText(/lien précédent.*(?:ne fonctionnera plus|invalide)/i).waitFor();
    for (const [key, expected] of [['Tab', confirm], ['Tab', cancel], ['Shift+Tab', confirm], ['Shift+Tab', cancel]]) {
      await page.keyboard.press(key);
      if (!await focused(expected) || !await page.evaluate(() => document.hasFocus())) {
        throw Error(`Le focus du renouvellement ne suit pas le dialogue après ${key}`);
      }
    }
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
    await waitForFocus(trigger);
    await openRenewal();
    await cancel.press('Enter');
    await dialog.waitFor({state:'hidden'});
    await waitForFocus(trigger);
    await openRenewal();
    await dialog.getByRole('heading').click();
    if (!await dialog.isVisible()) throw Error('Un clic dans le dialogue a fermé le renouvellement');
    await clickOutside(dialog);
    await dialog.waitFor({state:'hidden'});
    await waitForFocus(trigger);
    equal(operations.length, 0, 'Aucun POST après fermeture extérieure du renouvellement');
    await openRenewal();
    equal(operations.length, 0, 'Opérations avant confirmation du renouvellement');
    const release = Promise.withResolvers();
    const hold = async route => {
      if (route.request().method() === 'POST') await release.promise;
      await route.continue();
    };
    await page.route(endpoint, hold);
    const stable = await preserveGeometry(dialog, confirm, cancel);
    try {
      await Promise.all([
        page.waitForRequest(request => request.url() === endpoint && request.method() === 'POST'),
        confirm.press('Enter'),
      ]);
      await dialog.getByRole('button', {name:'Opération en cours…', exact:true}).waitFor();
      await stable('Renouvellement en cours');
      await page.keyboard.press('Escape');
      if (!await dialog.isVisible()) throw Error('Échap a fermé le renouvellement en cours');
      await clickOutside(dialog);
      if (!await dialog.isVisible()) throw Error('Un clic hors du dialogue a fermé le renouvellement en cours');
      await cancel.click({force:true});
      if (!await dialog.isVisible()) throw Error('Annuler a fermé le renouvellement en cours');
      await confirm.click({force:true, clickCount:2});
      await page.keyboard.press('Enter');
      const posted = page.waitForResponse(response => response.url() === endpoint && response.request().method() === 'POST');
      release.resolve();
      equal((await posted).status(), 204, 'Confirmation du renouvellement');
      await dialog.waitFor({state:'hidden'});
      await page.getByRole('heading', {name:'Accès', exact:true}).waitFor();
      equal(operations.length, 1, 'Opérations pendant la confirmation du renouvellement');
    } finally {
      release.resolve();
      await page.unroute(endpoint, hold);
      page.off('request', recordOperation);
    }
  }

  // The fiche of an espace says which espace it is and where it stands (#227): its identifier under the
  // breadcrumb, after « Invitation transmise » while the link handed off is valid, or the status and its
  // instruction in a banner above the tabs (`banner`, the label of the status), an error box announced as an
  // alert for a problem (`problem`). No « Assistance » tab remains, nor a note that names it.
  async function assertSheetStatus(slug, {banner, problem = false, handedOff = false}) {
    const identity = page.locator('.sheet-identity');
    await identity.getByText(slug, {exact:true}).waitFor();
    equal(await identity.getByText('Invitation transmise', {exact:true}).count(), handedOff ? 1 : 0, `« Invitation transmise » sur la fiche de ${slug}`);
    if (banner) {
      await page.locator(`.provider-content > .notice${problem ? '[data-error]' : ':not([data-error])'}`)
        .and(page.getByRole(problem ? 'alert' : 'status')).getByText(`${banner}.`, {exact:true}).waitFor();
    }
    else if (await page.locator('.provider-content > .notice').count()) throw Error(`Bandeau de statut inattendu sur la fiche de ${slug}`);
    const tabs = page.getByRole('navigation', {name:'Réglages de l’espace'});
    await tabs.getByRole('link', {name:'Accès', exact:true}).waitFor();
    if (await tabs.getByRole('link', {name:'Assistance'}).count() || await page.getByText(/Assistance/).count()) {
      throw Error(`Assistance encore citée sur la fiche de ${slug}`);
    }
  }

  async function awaitStatus(slug, status) {
    const row = workspace(slug);
    const expected = row.getByText(status, {exact:true});
    const deadline = Date.now() + 120_000;
    while (!await expected.isVisible()) {
      const refusal = await deploymentRefusal(page, row, slug, origins[0]);
      if (refusal) throw Error(refusal);
      if (Date.now() > deadline) throw Error(`Suivi ${status} indisponible : ${slug}`);
      await page.waitForTimeout(650);
      if (await expected.isVisible()) break;
      await page.getByRole('button', {name:'Actualiser le suivi'}).click();
    }
    return row;
  }

  async function recoverExisting(slug, name, fromSecret) {
    const { origin, provisionSecret } = JSON.parse(execFileSync(
      process.env.GAIA_REPLAY_PROVISION, ['inspect', slug], { encoding:'utf8', stdio:['ignore', 'pipe', 'ignore'] },
    ));
    sensitive.add(provisionSecret);
    if (new URL(origin).hostname !== `${slug}.localhost`) throw Error('Origine du déploiement vérifié inattendue');
    if (!(await page.request.get(origin)).ok()) throw Error('Instance existante indisponible avant la reprise');
    const row = workspace(slug);
    const filter = fromSecret ? 'a-traiter' : 'deploiement-bloque';
    await page.getByRole('searchbox').fill(slug);
    await selectInventoryFilter(filter);
    const link = row.getByRole('link', {name:fromSecret ? 'Reprendre l’invitation' : 'Renseigner le déploiement vérifié', exact:true});
    if (await row.locator(`a[href="${origin}"]`).count()) throw Error('Origine non confirmée ouverte depuis le tableau');
    await link.click();
    const destination = `${supplier}/workspaces/${slug}/branding?vue=${filter}&q=${slug}`;
    await page.waitForURL(`${destination}#reprise`);
    const recovery = page.getByRole('region', {name:'Reprise du déploiement'});
    await page.getByRole('heading', {name, exact:true}).waitFor();
    await page.getByText('Apparence initiale non confirmée par l’instance', {exact:true}).waitFor();
    await page.getByText('Les réglages distants sont indisponibles tant que le provisionnement n’est pas confirmé.', {exact:true}).waitFor();
    await assertSheetStatus(slug, {banner:fromSecret ? 'Invitation non confirmée' : 'Déploiement non confirmé', problem:true});
    if (await page.locator(`a[href="${origin}"]`).count()) throw Error('Origine non confirmée ouverte depuis la fiche');

    const endpoint = `${supplier}/api/workspaces/${slug}/recovery`;
    const submit = recovery.getByRole('button', {name:'Reprendre sur l’instance vérifiée'});
    const secret = recovery.getByLabel('Secret de provisionnement');
    const originField = recovery.getByLabel('Origine HTTPS confirmée');
    if (await secret.getAttribute('type') !== 'password' || await secret.inputValue()) throw Error('Secret visible ou prérempli');
    async function submitSecret(value, action, feedback = '') {
      if (await originField.count()) await originField.fill(origin);
      await secret.fill(value);
      const [response] = await Promise.all([
        page.waitForResponse(response => response.url() === endpoint && response.request().method() === 'POST'),
        submit.press('Enter'),
      ]);
      const fields = new URLSearchParams(response.request().postData());
      if (!response.request().isNavigationRequest() || !fields.get('csrf') || fields.get('action') !== action) throw Error('Soumission native de reprise incorrecte');
      equal(response.status(), 303, 'Retour à la fiche après reprise');
      equal(response.headers().location, `${new URL(destination).pathname}?vue=${filter}&q=${slug}${feedback ? `&reprise=${feedback}` : ''}#reprise`, 'Destination de reprise');
      await page.waitForURL(`${destination}${feedback ? `&reprise=${feedback}` : ''}#reprise`);
    }
    async function sheetStatus(status) {
      // The fiche shows the status in its banner: « <status>. <instruction> ».
      const expected = page.getByText(`${status}.`, {exact:true});
      const deadline = Date.now() + 120_000;
      const refresh = recovery.getByRole('button', {name:'Actualiser le suivi'});
      while (Date.now() < deadline) {
        // The POST can redirect to this same URL. When the result arrives, the
        // recovery controls disappear; don't wait for a retired button to reappear.
        try {
          await expected.waitFor({timeout:650});
          return;
        } catch (error) { if (error.name !== 'TimeoutError') throw error; }
        if (await refresh.isVisible()) {
          try { await refresh.click({timeout:2000}); }
          catch (error) { if (!await expected.isVisible()) throw error; }
        }
      }
      throw Error(`Suivi de reprise ${status} indisponible : ${slug}`);
    }
    if (!fromSecret) {
      // A real refused recovery must preserve the same fiche, then expose the new
      // blockage with the saved origin but without enabling remote settings.
      await submitSecret('invalid', 'recover', 'recover');
      await recovery.getByRole('alert').waitFor();
      await sheetStatus('Déploiement non confirmé');
      if (await secret.inputValue()) throw Error('Secret gardé après erreur de validation');
      await recovery.getByRole('button', {name:'Actualiser le suivi'}).click();
      await page.waitForURL(`${destination}#reprise`);
      await recovery.getByRole('alert').waitFor({state:'hidden'});
      await submitSecret('invalid-replay-provision-secret', 'recover');
      await sheetStatus('Invitation non confirmée');
      if (await originField.count()) throw Error('Origine redemandée pour une instance connue');
      if (await page.locator(`a[href="${origin}"]`).count()) throw Error('Origine navigable après nouveau blocage');
      await page.getByText('Apparence initiale non confirmée par l’instance', {exact:true}).waitFor();
    } else if (await originField.count()) throw Error('Origine redemandée pour une instance connue');
    await submitSecret(provisionSecret, 'secret');
    await sheetStatus('Invitation prête');
    await assertSheetStatus(slug, {banner:'Invitation prête'});
    await page.getByRole('heading', {name, exact:true}).waitFor();
    await page.getByRole('link', {name:'Ouvrir l’espace du client'}).waitFor();
    if ((await page.content()).includes(provisionSecret)) throw Error('Secret présent dans la fiche après reprise');
    await page.getByRole('navigation', {name:'Fil d’Ariane'}).getByRole('link', {name:'Espaces', exact:true}).click();
    equal(await page.getByRole('searchbox').inputValue(), slug, 'Recherche conservée après reprise');
    equal(new URL(page.url()).searchParams.get('vue'), filter, 'Filtre conservé après reprise');
    await page.goto(supplier);
    await awaitStatus(slug, 'Invitation prête');
    console.log(`OK : reprise dans la fiche (${slug}), ${fromSecret ? 'secret corrigé' : 'nouveau blocage puis secret corrigé'}, invitation prête.`);
    return origin;
  }

  await providerSignIn();
  const filter = page.getByRole('button', {name:/État/i});
  async function selectInventoryFilter(value) {
    const labels = { 'tous': 'Tous les états', 'a-traiter': 'À traiter', 'deploiement-bloque': 'Déploiement bloqué' };
    await page.getByRole('button', {name:/État/i}).click();
    await page.getByRole('option', {name:labels[value], exact:true}).click();
  }
  const readTime = page.locator('.inventory-follow-up time');
  async function expectView(pending, anchor = '') {
    await page.waitForURL(`${supplier}/${pending ? '?vue=a-traiter' : ''}${anchor}`);
    // The address changes before the filter is drawn again: the filter is given the time to follow it.
    const expected = pending ? 'À traiter' : 'Tous les états';
    await filter.filter({hasText: expected}).waitFor().catch(() => {});
    equal(await filter.innerText(), expected, 'Filtre état');
  }
  await expectView(false);
  const inventorySession = await fontSession(page);
  const inventoryText = ['#main-title', '.inventory-state-trigger'];
  const initialFaces = await renderedFaces(inventorySession, inventoryText);
  async function expectInventoryFacesUnchanged(subject) {
    equal(JSON.stringify(await renderedFaces(inventorySession, inventoryText)), JSON.stringify(initialFaces), subject);
  }
  let assetRequests = 0;
  await inventorySession.send('Network.enable');
  inventorySession.on('Network.requestWillBeSent', ({ type, request }) => {
    if (type === 'Document' || type === 'Font' || new URL(request.url).pathname.endsWith('.woff2')) assetRequests++;
  });
  const inventoryDocument = await documentIdentity();
  await selectInventoryFilter('a-traiter');
  await expectView(true);
  equal(await documentIdentity(), inventoryDocument, 'Le filtre conserve le document');
  await expectInventoryFacesUnchanged('Polices inchangées après filtrage');
  const lastReading = await readTime.getAttribute('datetime');
  const [refresh] = await Promise.all([
    page.waitForResponse(response => {
      const url = new URL(response.url());
      return url.origin === supplier && url.pathname === '/' && url.searchParams.get('vue') === 'a-traiter';
    }),
    page.getByRole('button', {name:'Actualiser le suivi'}).click(),
  ]);
  equal(refresh.headers()['cache-control'], 'no-store', 'Actualisation exclue du cache HTTP');
  await page.waitForFunction(previous => document.querySelector('.inventory-follow-up time').dateTime > previous, lastReading);
  await expectView(true);
  equal(await documentIdentity(), inventoryDocument, 'L’actualisation conserve le document');
  await expectInventoryFacesUnchanged('Polices inchangées après actualisation');
  await page.goBack({waitUntil:'commit'});
  await expectView(false);
  await page.goForward({waitUntil:'commit'});
  await expectView(true);
  equal(await documentIdentity(), inventoryDocument, 'Précédent/Suivant conservent le document');
  await selectInventoryFilter('tous');
  await expectView(false);
  await expectInventoryFacesUnchanged('Polices de l’inventaire inchangées');
  equal(assetRequests, 0, 'Aucune requête de document ou police pendant le filtrage et l’actualisation');
  await inventorySession.detach();
  console.log(`OK : filtre, précédent/suivant et actualisation sans navigation ni requête de police ; ${initialFaces.flat().map(font => font.familyName).join('/')}.`);
  await page.goto(`${supplier}/?vue=a-traiter`);
  const recoveryDocument = await documentIdentity();
  const recoveryReading = await readTime.getAttribute('datetime');
  const refreshAfterRecovery = page.getByRole('button', {name:'Actualiser le suivi', exact:true});
  const canonicalView = url => url.origin === supplier && url.pathname === '/' && url.searchParams.get('vue') === 'a-traiter';
  const releaseRefresh = Promise.withResolvers();
  let refreshRequests = 0;
  async function holdRefresh(route) {
    refreshRequests++;
    await releaseRefresh.promise;
    await route.continue();
  }
  await page.route(canonicalView, holdRefresh);
  await refreshAfterRecovery.focus();
  const stableRefresh = await preserveGeometry(refreshAfterRecovery, filter, readTime);
  const assertIconOnly = async () => {
    const {width, height} = await refreshAfterRecovery.boundingBox();
    if (Math.abs(width - height) > 0.75) throw Error('Commande d’actualisation non carrée');
    equal(await refreshAfterRecovery.innerText(), '', 'Commande d’actualisation sans texte visible');
    const softCorners = await refreshAfterRecovery.evaluate(element => {
      const style = getComputedStyle(element);
      return CSS.supports('corner-shape: squircle')
        ? ['squircle', 'superellipse(2)'].includes(style.cornerShape) && parseFloat(style.borderTopLeftRadius) >= element.offsetHeight / 2
        : style.borderTopLeftRadius === '10px';
    });
    if (!softCorners) throw Error('L’actualisation du suivi ne présente pas les coins doux de Gaia.');
  };
  await assertIconOnly();
  try {
    await Promise.all([
      page.waitForRequest(request => canonicalView(new URL(request.url()))),
      refreshAfterRecovery.press('Enter'),
    ]);
    await refreshAfterRecovery.and(page.locator('[aria-disabled="true"]')).waitFor();
    await assertIconOnly();
    await stableRefresh('Actualisation en cours');
    await waitForFocus(refreshAfterRecovery);
    await page.keyboard.press('Enter');
    const {x, y, width, height} = await refreshAfterRecovery.boundingBox();
    await page.mouse.click(x + width / 2, y + height / 2);
    releaseRefresh.resolve();
    await page.waitForFunction(previous => document.querySelector('.inventory-follow-up time').dateTime > previous, recoveryReading);
    equal(refreshRequests, 1, 'Une seule lecture malgré les appuis répétés');
  } finally {
    releaseRefresh.resolve();
    await page.unroute(canonicalView, holdRefresh);
  }
  equal(page.url(), `${supplier}/?vue=a-traiter`, 'L’actualisation conserve le filtre');
  await expectView(true);
  equal(await documentIdentity(), recoveryDocument, 'L’actualisation conserve le document');
  await page.getByRole('button', {name:'Actualiser le suivi', exact:true}).waitFor();
  console.log('OK : actualisation du suivi sans quitter le filtre.');
  await page.goto(`${supplier}/#espace-${correctionTenant.slug}`);
  const anchorDocument = await documentIdentity();
  const anchorReading = await readTime.getAttribute('datetime');
  await refreshAfterRecovery.click();
  await page.waitForFunction(previous => document.querySelector('.inventory-follow-up time').dateTime > previous, anchorReading);
  await expectView(false);
  equal(await documentIdentity(), anchorDocument, 'L’actualisation depuis une ancre conserve le document');
  await page.goto(supplier);
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', {name:'Aller au contenu'});
  if (!await skip.evaluate(link => link.matches(':focus-visible'))) throw Error('Accès direct au contenu absent au clavier');
  await page.keyboard.press('Enter');
  if (!await focused(page.getByRole('heading', {name:'Espaces', exact:true}))) throw Error('Accès direct au contenu sans transfert du focus');
  for (const width of [390, resolution.width]) {
    await page.setViewportSize({...resolution, width});
    const timestampBox = await readTime.boundingBox();
    const refreshBox = await refreshAfterRecovery.boundingBox();
    if (timestampBox.y >= refreshBox.y + refreshBox.height || refreshBox.y >= timestampBox.y + timestampBox.height) {
      throw Error('Le relevé et son actualisation ne sont pas groupés');
    }
    await assertIconOnly();
    const link = page.getByRole('navigation', {name:'Console fournisseur'}).getByRole('link', {name:'Espaces'});
    // On a phone, the navigation is in the drawer behind « Menu » (#348), closed until it is opened.
    const menu = page.getByRole('button', {name:'Menu', exact:true});
    const drawer = page.getByRole('dialog', {name:'Navigation', exact:true});
    if (width === 390) {
      if (await link.isVisible()) throw Error('Navigation visible avant l’ouverture du tiroir à 390 px');
      await menu.click();
      await drawer.waitFor();
      await page.waitForFunction(() => document.getAnimations().every(animation => animation.playState !== 'running'));
      equal((await drawer.boundingBox()).width, 326, 'Tiroir « Menu » de 326 px à 390 px');
    }
    await link.hover();
    equal(await rendered(link, 'text-decoration-line'), 'none', 'Lien de navigation sans soulignement au survol');
    await page.keyboard.press('Tab');
    await link.focus();
    if (!await link.evaluate(element => element.matches(':focus-visible'))) throw Error('Lien Espaces sans focus clavier');
    equal(await link.getAttribute('aria-current'), 'page', 'Lien Espaces courant');
    if (width === 390) {
      await page.keyboard.press('Escape');
      await drawer.waitFor({state:'detached'});
      await waitForFocus(menu);
      equal(await menu.getAttribute('aria-expanded'), 'false', 'Tiroir « Menu » fermé par Échap');
    }
  }
  console.log('OK : tiroir « Menu » à 390 px, fermé par Échap, focus rendu à « Menu ».');
  let firstRadius;
  for (const {slug, name: baseName, color, password} of tenants) {
    const invitationEndpoint = `${supplier}/api/workspaces/${slug}/invitation`;
    const handoffRequests = [];
    const recordHandoff = request => {
      if (request.method() !== 'POST') return;
      for (const operation of ['handoff', 'acknowledge']) {
        if (request.url() === `${invitationEndpoint}/${operation}`) handoffRequests.push(operation);
      }
    };
    page.on('request', recordHandoff);
    const needsCorrection = slug === correctionTenant.slug;
    const name = needsCorrection ? `${baseName} ${'W'.repeat(82)}` : baseName;
    if (!needsCorrection) await page.setViewportSize({width:390, height:844});
    await page.goto(supplier);
    await page.getByRole('link', {name:'Créer un espace'}).click();
    const form = page.getByRole('form', {name:'Nouvel espace'});
    if (await form.getByLabel('Rayon des angles (px)', {exact:true}).count()) throw Error('Rayon encore configurable à la création');
    if (needsCorrection) {
      const slugField = form.getByLabel('Identifiant de l’espace');
      const nameField = form.getByLabel('Nom de l’entreprise', {exact:true});
      const colorField = form.getByLabel('Couleur des actions');
      const address = form.getByLabel('Adresse e-mail');
      const submit = form.getByRole('button', {name:'Créer l’espace'});
      const cancel = form.getByRole('link', {name:'Annuler'});
      const fields = [
        [slugField, 'INVALIDE', slug, 'Utilisez 1 à 30 lettres minuscules, chiffres ou tirets, en commençant par une lettre.'],
        [nameField, '', name, 'Saisissez le nom de l’entreprise.'],
        [colorField, 'rouge', color, 'Saisissez la couleur au format #RRGGBB.'],
        [address, 'invalide', email, 'Saisissez une adresse e-mail valide.'],
      ];
      let submissions = 0;
      const recordCreation = request => {
        if (request.method() === 'POST' && request.url() === `${supplier}/api/workspaces`) submissions++;
      };
      page.on('request', recordCreation);
      try {
        for (const width of [390, resolution.width]) {
          await page.setViewportSize({...resolution, width});
          for (const [field, invalid] of fields) await field.fill(invalid);
          equal(await form.getByRole('alert').count(), 0, 'Pas d’erreur avant la tentative de création');
          await submit.focus();
          await page.evaluate(() => window.scrollTo(0, 0));
          const stable = await preserveGeometry(form, ...fields.map(([field]) => field), submit, cancel);
          await submit.press('Enter');
          await waitForFocus(slugField);
          for (const [field, , , message] of fields) {
            await form.getByRole('alert').filter({hasText:message}).waitFor();
            equal(await field.getAttribute('aria-invalid'), 'true', `Champ invalide : ${message}`);
            equal(await field.evaluate(input => getComputedStyle(input.labels[0]).color),
              rougeTexte, 'Le libellé signale également le champ invalide');
            const described = await field.evaluate(element => (element.getAttribute('aria-describedby') ?? '')
              .split(/\s+/).map(id => document.getElementById(id)?.textContent).join(' '));
            if (!described.includes(message)) throw Error(`Erreur non associée au champ : ${message}`);
          }
          await nameField.fill(' ');
          equal(await nameField.getAttribute('aria-invalid'), 'true', 'Nom composé d’espaces toujours invalide');
          await address.fill('camille@menuiserie');
          equal(await address.getAttribute('aria-invalid'), 'true', 'Adresse acceptée par HTML mais invalide pour le provisionnement');
          await page.evaluate(() => window.scrollTo(0, 0));
          await stable('Erreurs de création');
          for (const [field, , valid, message] of fields) {
            await field.fill(valid);
            await form.getByRole('alert').filter({hasText:message}).waitFor({state:'hidden'});
            if (await field.getAttribute('aria-invalid') === 'true') throw Error(`Champ corrigé encore invalide : ${message}`);
            await page.evaluate(() => window.scrollTo(0, 0));
            await stable('Correction des erreurs de création');
          }
        }
        equal(submissions, 0, 'Aucune création avec des champs invalides');
      } finally {
        page.off('request', recordCreation);
      }
    }
    await form.getByLabel('Identifiant de l’espace').fill(slug);
    await form.getByLabel('Nom de l’entreprise', {exact:true}).fill(name);
    const firstAddress = needsCorrection ? 'direction-erronee@example.invalid' : email;
    await form.getByLabel('Adresse e-mail').fill(firstAddress);
    await form.getByLabel('Couleur des actions').fill(color);
    if (!needsCorrection) {
      // A logo chosen before the espace exists waits in the console, then goes to it with its initial apparence
      // (#237); the preview shows it at once.
      const logo = form.getByRole('group', {name:'Logo (facultatif)', exact:true});
      await logo.locator('input[type="file"]').setInputFiles({name:'nuit.svg', mimeType:'image/svg+xml', buffer:initialLogo});
      await logo.getByText('nuit.svg', {exact:true}).waitFor();
      await form.getByRole('region', {name:'Aperçu', exact:true}).locator('.gaia-brand img').first().waitFor();
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw Error('Défilement horizontal de Nouvel espace avec son logo');
    }
    async function serverFieldRejection(field, invalid, corrected, fieldName) {
      await field.fill(invalid);
      const [response] = await Promise.all([
        page.waitForResponse(response => response.url() === `${supplier}/api/workspaces` && response.request().method() === 'POST'),
        form.getByRole('button', {name:'Créer l’espace'}).click(),
      ]);
      equal(response.status(), 422, `Refus réel de création : ${fieldName}`);
      const result = await response.json();
      equal(result.field, fieldName, 'Champ identifié par le serveur');
      const alert = form.getByRole('alert').filter({hasText:result.error});
      await alert.waitFor();
      await waitForFocus(field);
      equal(await field.getAttribute('aria-invalid'), 'true', 'Refus serveur associé au champ');
      await page.getByRole('region', {name:'Notifications'}).getByRole('alertdialog').waitFor({state:'hidden'});
      if (fieldName === 'slug') {
        await field.fill('INVALIDE');
        await field.fill(invalid);
        await alert.waitFor();
        equal(await field.getAttribute('aria-invalid'), 'true', 'Identifiant déjà pris, même après une édition intermédiaire');
      }
      await field.fill(corrected);
      await form.getByRole('alert').waitFor({state:'hidden'});
      if (await field.getAttribute('aria-invalid') === 'true') throw Error(`Refus serveur non corrigé : ${fieldName}`);
    }
    if (needsCorrection) {
      await serverFieldRejection(form.getByLabel('Nom de l’entreprise', {exact:true}), '   ', name, 'name');
    } else {
      await serverFieldRejection(form.getByLabel('Identifiant de l’espace'), correctionTenant.slug, slug, 'slug');
    }
    if (!needsCorrection) {
      const submit = form.getByRole('button', {name:/^(Créer l’espace|Création en cours…)$/});
      const address = form.getByLabel('Adresse e-mail');
      const cancel = form.getByRole('link', {name:'Annuler'});
      const message = 'La création a été refusée. Les valeurs saisies restent disponibles : vérifiez les informations de l’espace et la configuration enregistrée avant de réessayer.';
      await submit.focus();
      const stable = await preserveGeometry(address, submit, cancel);
      await holdProviderPost(`${supplier}/api/workspaces`, async release => {
        await submit.press('Enter');
        await form.getByRole('button', {name:'Création en cours…', exact:true}).waitFor();
        await stable('Création en cours');
        await page.keyboard.press('Enter');
        release();
        const notification = page.getByRole('region', {name:'Notifications'}).getByText(message, {exact:true});
        await notification.waitFor();
        await stable('Refus de création');
        await waitForFocus(submit);
        equal(await address.inputValue(), firstAddress, 'Adresse conservée après le refus de création');
        equal(await form.getByLabel('Identifiant de l’espace').inputValue(), slug, 'Identifiant conservé après le refus de création');
        await notification.hover();
        await page.getByRole('button', {name:'Fermer la notification'}).click();
        await notification.waitFor({state:'hidden'});
      }, {status:422, json:{error:message}});
    }
    await form.getByRole('button', {name:'Créer l’espace'}).click();
    await page.getByRole('heading', {name:'Espaces', exact:true}).waitFor();
    await awaitStatus(slug, needsCorrection ? 'Déploiement non confirmé' : 'Invitation non confirmée');
    if (needsCorrection) {
      await page.getByRole('searchbox').fill(slug);
      await selectInventoryFilter('deploiement-bloque');
      await workspace(slug).getByRole('rowheader').getByRole('link').click();
      await page.getByRole('heading', {name, exact:true}).waitFor();
      await page.getByText('Apparence initiale non confirmée par l’instance', {exact:true}).waitFor();
      await page.getByText(color, {exact:true}).waitFor();
      if (await page.getByRole('button', {name:'Enregistrer l’apparence'}).count()) throw Error('Édition possible avant confirmation du déploiement');
      await page.getByRole('navigation', {name:'Fil d’Ariane'}).getByRole('link', {name:'Espaces', exact:true}).click();
      equal(await page.getByRole('searchbox').inputValue(), slug, 'Recherche conservée après fiche bloquée');
      equal(new URL(page.url()).searchParams.get('vue'), 'deploiement-bloque', 'Filtre conservé après fiche bloquée');
      await page.goto(supplier);
    }
    if (!needsCorrection) {
      const storageState = await page.context().storageState();
      const context = await page.context().browser().newContext({storageState, javaScriptEnabled:false});
      try {
        const nativePage = await context.newPage();
        nativePage.setDefaultTimeout(12_000);
        const endpoint = `${supplier}/api/workspaces/${slug}/recovery`;
        await nativePage.goto(`${supplier}/?vue=a-traiter&q=${slug}`);
        await nativePage.getByRole('link', {name:'Reprendre l’invitation', exact:true}).click();
        await nativePage.waitForURL(`${supplier}/workspaces/${slug}/branding?vue=a-traiter&q=${slug}#reprise`);
        const [response] = await Promise.all([
          nativePage.waitForResponse(response => response.url() === endpoint && response.request().method() === 'POST'),
          nativePage.getByRole('button', {name:'Reprendre l’invitation'}).click(),
        ]);
        const request = response.request();
        equal(response.status(), 303, 'Reprise native autorisée sans JavaScript');
        equal(response.headers().location, `/workspaces/${slug}/branding?vue=a-traiter&q=${slug}#reprise`, 'Retour scoped sans JavaScript');
        const fields = new URLSearchParams(request.postData());
        if (!request.isNavigationRequest() || !fields.get('csrf') || fields.get('action') !== 'resume') {
          throw Error('Reprise directe incorrecte sans JavaScript');
        }
        await nativePage.waitForURL(`${supplier}/workspaces/${slug}/branding?vue=a-traiter&q=${slug}#reprise`);
        const deadline = Date.now() + 120_000;
        while (!await nativePage.getByText('Invitation non confirmée.', {exact:true}).isVisible()) {
          if (Date.now() > deadline) throw Error('Reprise sans JavaScript : nouveau blocage non observable');
          await nativePage.waitForTimeout(650);
          await nativePage.reload();
        }
        console.log('OK : reprise native sans JavaScript sur instance isolée, nouveau blocage observable.');
      } finally {
        await context.close();
      }
    }
    const recoveredOrigin = await recoverExisting(slug, name, !needsCorrection);
    if (!needsCorrection) {
      // Once its invitation is ready, the espace holds the logo chosen with it (#237).
      const deadline = Date.now() + 120_000;
      let served;
      while ((served = await page.request.get(`${recoveredOrigin}/api/branding/logo`, {failOnStatusCode:false})).status() !== 200) {
        if (Date.now() > deadline) throw Error('Logo choisi à la création non servi par l’espace');
        await page.waitForTimeout(650);
      }
      if (!(await served.text()).includes('#1F2A44')) throw Error('Logo servi différent de celui choisi à la création');
      console.log('OK : logo choisi à la création gardé par la console, puis servi par l’espace avec son apparence initiale.');
    }
    if (!needsCorrection) {
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) {
        throw Error('Défilement horizontal de l’inventaire sur mobile');
      }
    }

    const handoff = page.getByRole('dialog', {name:'Transmettre la première invitation', exact:true});
    const showLink = workspace(slug).getByRole('button', {name:'Afficher le lien'});
    const readyRow = workspace(slug);

    if (!needsCorrection) {
      const retained = await readyRow.innerText();
      const gate = Promise.withResolvers();
      const inventoryRequest = url => url.origin === supplier && url.pathname === '/';
      const hold = async route => { await gate.promise; await route.continue(); };
      await page.route(inventoryRequest, hold);
      try {
        await refreshAfterRecovery.press('Enter');
        await refreshAfterRecovery.and(page.locator('[aria-disabled="true"]')).waitFor();
        equal(await readyRow.innerText(), retained, 'L’espace, son suivi et ses actions restent disponibles pendant la lecture');
        await assertSpinnerMotion(refreshAfterRecovery);
      } finally {
        gate.resolve();
        await refreshAfterRecovery.and(page.locator(':not([aria-disabled="true"])')).waitFor();
        await page.unroute(inventoryRequest, hold);
      }
    }
    const disclosedLink = handoff.getByLabel('Lien d’invitation');
    async function readInvitation(recipient) {
      await awaitStatus(slug, 'Invitation prête');
      const [disclosed] = await Promise.all([
        page.waitForResponse(response => response.url() === `${invitationEndpoint}/handoff` && response.request().method() === 'POST'),
        showLink.click(),
      ]);
      equal(disclosed.status(), 200, 'Affichage volontaire de l’invitation');
      equal(disclosed.headers()['cache-control'], 'no-store', 'Invitation exclue du cache');
      await disclosedLink.waitFor();
      await handoff.getByText(recipient, {exact:true}).waitFor();
      const invitation = await disclosedLink.inputValue();
      sensitive.add(invitation);
      if (await disclosedLink.isEditable() || !new URL(invitation).hash.startsWith('#token=')) {
        throw Error('Lien d’invitation invalide ou modifiable');
      }
      return invitation;
    }

    async function closeBeforeDisclosure(disclosure) {
      const endpoint = `${invitationEndpoint}/handoff`;
      const fetched = Promise.withResolvers();
      const release = Promise.withResolvers();
      const delivered = Promise.withResolvers();
      const hold = async route => {
        try {
          const response = await route.fetch({timeout:12_000});
          fetched.resolve(response.status());
          await release.promise;
          await route.fulfill({response});
          delivered.resolve(null);
        } catch (error) {
          fetched.resolve(error);
          delivered.resolve(error);
        }
      };
      await page.route(endpoint, hold, {times:1});
      try {
        await showLink.press('Enter');
        await handoff.getByRole('status').filter({hasText:'Chargement de l’invitation…'}).waitFor();
        const status = await fetched.promise;
        if (status instanceof Error) throw status;
        equal(status, 200, 'Réponse de transmission différée');
        await page.keyboard.press('Escape');
        await handoff.waitFor({state:'hidden'});
        await waitForFocus(showLink);
        release.resolve();
        const deliveryError = await delivered.promise;
        if (deliveryError) throw deliveryError;
        if (await handoff.isVisible() || !await page.evaluate(handoffIsCleared, disclosure)) {
          throw Error('Une réponse tardive a réaffiché l’invitation');
        }
      } finally {
        release.resolve();
        await page.unroute(endpoint, hold);
      }
      console.log('OK : réponse de transmission différée jusqu’après la fermeture, sans divulgation.');
    }

    async function assertHandoffPresentation() {
      if (needsCorrection) equal(await rendered(handoff, 'width'), '520px', 'Largeur du dialogue sur grand écran');
      else {
        const viewport = page.viewportSize();
        try {
          for (const size of [viewport, {width:320, height:568}]) {
            await page.setViewportSize(size);
            if (!await handoff.evaluate(element => {
              const {top, right, bottom, left} = element.getBoundingClientRect();
              return left > 0 && right < innerWidth && top >= 0 && bottom <= innerHeight
                && element.scrollWidth <= element.clientWidth;
            })) throw Error(`Dialogue de transmission hors de la fenêtre à ${size.width} px`);
          }
        } finally {
          await page.setViewportSize(viewport);
        }
      }
      equal(await rendered(handoff.getByRole('heading', {level:1}), 'font-size'), '20px', 'Taille du titre du dialogue');
      const rounded = await handoff.evaluate(element => {
        const css = getComputedStyle(element);
        if (Number.parseFloat(css.borderTopLeftRadius) <= 0) return false;
        if (!CSS.supports('corner-shape', 'squircle')) return true;
        return ['squircle', 'superellipse(2)'].includes(css.getPropertyValue('corner-shape'));
      });
      if (!rounded) throw Error('Coins du dialogue non arrondis ou non continus');
      await enteredFully();
      const viewport = page.viewportSize();
      const cancel = handoff.getByRole('button', {name:'Annuler', exact:true});
      const confirm = handoff.getByRole('button', {name:'Confirmer la transmission', exact:true});
      try {
        await page.setViewportSize(resolution);
        const [cancelBox, confirmBox] = await Promise.all([cancel.boundingBox(), confirm.boundingBox()]);
        if (Math.abs(cancelBox.height - confirmBox.height) > 0.75 || confirmBox.width <= cancelBox.width) {
          throw Error('Les actions de transmission doivent avoir la même hauteur et une largeur naturelle');
        }
        const edges = await handoff.evaluate(element => {
          const rect = element.getBoundingClientRect();
          const css = getComputedStyle(element);
          return [rect.left + parseFloat(css.paddingLeft) + parseFloat(css.borderLeftWidth),
            rect.right - parseFloat(css.paddingRight) - parseFloat(css.borderRightWidth)];
        });
        if (Math.abs(cancelBox.y - confirmBox.y) > 1 || cancelBox.x <= edges[0] + 1
          || confirmBox.x <= cancelBox.x + cancelBox.width || Math.abs(confirmBox.x + confirmBox.width - edges[1]) > 1) {
          throw Error('Actions de transmission étirées ou non alignées à droite sur bureau');
        }
        for (const button of [cancel, confirm]) {
          if (!await button.evaluate(element => {
            const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
            for (let node; (node = walker.nextNode());) {
              if (!node.textContent.trim() || node.parentElement.closest('[aria-hidden="true"]')) continue;
              const range = document.createRange();
              range.selectNodeContents(node);
              if (range.getClientRects().length !== 1) return false;
            }
            return true;
          })) throw Error('Libellé de transmission sur plusieurs lignes en grand écran');
        }
        await page.setViewportSize({width:390, height:844});
        const panel = await handoff.boundingBox();
        for (const button of [cancel, confirm]) {
          const box = await button.boundingBox();
          if (box.x < panel.x || box.y < panel.y || box.x + box.width > panel.x + panel.width
            || box.y + box.height > panel.y + panel.height) {
            throw Error('Action de transmission hors du dialogue à 390 px');
          }
        }
      } finally {
        await page.setViewportSize(viewport);
      }
    }

    function handoffIsCleared({invitation, recipient, recordOnPageHide}) {
      function cleared() {
        const html = document.documentElement.innerHTML;
        return !html.includes(invitation) && !html.includes(recipient)
          && !Array.from(document.querySelectorAll('input')).some(input => [invitation, recipient].includes(input.value));
      }
      if (!recordOnPageHide) return cleared();
      window.addEventListener('pagehide', () => {
        sessionStorage.setItem(recordOnPageHide, String(cleared()));
      }, {once:true});
      window.addEventListener('pageshow', ({persisted}) => {
        if (persisted) sessionStorage.setItem(`${recordOnPageHide}-restored`, 'true');
      }, {once:true});
    }

    async function assertHistoryCleanup(disclosure) {
      // Observe pagehide after the application and distinguish restoration from a reload.
      const observed = 'recette-transmission-pagehide';
      const requestCount = handoffRequests.length;
      const inventoryDocument = await documentIdentity();
      await page.evaluate(handoffIsCleared, {...disclosure, recordOnPageHide:observed});
      await page.goBack({waitUntil:'commit'});
      await form.waitFor();
      equal(handoffRequests.length, requestCount, 'Aucune requête au départ par l’historique');
      // A bfcache restore commits a navigation without firing another load event.
      await page.goForward({waitUntil:'commit'});
      await showLink.waitFor();
      if (await documentIdentity() === inventoryDocument) {
        await page.waitForFunction(key => sessionStorage.getItem(`${key}-restored`) === 'true', observed);
      }
      const {cleared, restored} = await page.evaluate(key => {
        const result = {cleared:sessionStorage.getItem(key), restored:sessionStorage.getItem(`${key}-restored`)};
        sessionStorage.removeItem(key);
        sessionStorage.removeItem(`${key}-restored`);
        return result;
      }, observed);
      equal(cleared, 'true', 'Lien et destinataire effacés au départ de l’inventaire');
      if (await handoff.isVisible() || !await page.evaluate(handoffIsCleared, disclosure)) {
        throw Error('Invitation restaurée par l’historique');
      }
      equal(handoffRequests.length, requestCount, 'Aucune requête au retour par l’historique');
      return restored === 'true';
    }

    async function assertCopyAndOpen(invitation, recipient) {
      const copy = handoff.getByRole('button', {name:'Copier le lien'});
      const cancel = handoff.getByRole('button', {name:'Annuler'});
      await waitForFocus(cancel);
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], {origin:supplier});
      // Copy must be reachable from the initial focus without leaving the modal.
      for (let steps = 0; steps < 5 && !await focused(copy); steps++) await page.keyboard.press('Shift+Tab');
      if (!await focused(copy)) throw Error('Copie du lien inaccessible au clavier');
      const panelColor = await rendered(handoff, 'background-color');
      const outlined = await cancel.evaluate((button, panelColor) => {
        if (button === document.activeElement) return false;
        const css = getComputedStyle(button);
        return ['border-top', 'outline'].some(edge => {
          const color = css.getPropertyValue(`${edge}-color`);
          return Number.parseFloat(css.getPropertyValue(`${edge}-width`)) > 0
            && !['none', 'hidden'].includes(css.getPropertyValue(`${edge}-style`))
            && color !== 'rgba(0, 0, 0, 0)' && color !== panelColor;
        });
      }, panelColor);
      if (!outlined) throw Error('Annuler sans contour lorsqu’il ne détient pas le focus');
      const stable = await preserveGeometry(handoff, disclosedLink, copy, cancel);
      await page.keyboard.press('Enter');
      await handoff.getByRole('status').getByText('Copié', { exact: true }).waitFor();
      if (await disclosedLink.inputValue() !== 'Copié') throw Error('Le champ copiable n’affiche pas « Copié ».');
      await stable('Confirmation de copie du lien');
      if (await page.evaluate(() => navigator.clipboard.readText()) !== invitation) throw Error('Lien de transmission non copié');
      equal(handoffRequests.join(','), 'handoff', 'La copie ne confirme pas la transmission');
      const invitee = await page.context().newPage();
      try {
        await invitee.goto(invitation);
        const invitedAddress = invitee.getByLabel('Adresse e-mail');
        await invitedAddress.waitFor();
        equal(await invitedAddress.inputValue(), recipient, 'Le lien ouvre la première invitation du destinataire');
      } finally {
        await invitee.close();
      }
      if (!await handoff.isVisible()) throw Error('L’ouverture du lien a fermé la transmission');
      equal(handoffRequests.join(','), 'handoff', 'L’ouverture du lien ne confirme pas la transmission');
    }
    async function acknowledge() {
      const [response] = await Promise.all([
        page.waitForResponse(response => response.url() === `${invitationEndpoint}/acknowledge` && response.request().method() === 'POST'),
        handoff.getByRole('button', {name:'Confirmer la transmission'}).click(),
      ]);
      equal(response.status(), 204, 'Confirmation de transmission');
      const row = await awaitStatus(slug, 'Invitation transmise');
      if (await row.getByRole('button', {name:'Afficher le lien'}).count()) throw Error('Lien encore disponible après confirmation');
    }
    if (needsCorrection) {
      // Give the browser a known preceding page, then leave the disclosed inventory through history.
      await page.goto(`${supplier}/workspaces/new`);
      await page.goto(supplier);
    }
    const inventory = await page.request.get(supplier);
    equal(inventory.headers()['cache-control'], 'no-store', 'Inventaire exclu du cache HTTP');
    const refused = await page.request.get(`${invitationEndpoint}/handoff`);
    const inventoryHtml = await inventory.text();
    if (refused.ok() || inventoryHtml.includes('#token=') || inventoryHtml.includes(firstAddress)) {
      throw Error('Lien ou destinataire divulgué en lecture');
    }
    if (await page.getByLabel('Lien d’invitation').count()) throw Error('Lien d’invitation affiché sans demande');
    equal(handoffRequests.length, 0, 'Requêtes de transmission avant ouverture volontaire');
    let invitation = await readInvitation(firstAddress);
    await assertHandoffPresentation();
    if (needsCorrection) {
      await assertCopyAndOpen(invitation, firstAddress);
      const disclosure = {invitation, recipient:firstAddress};
      await page.keyboard.press('Escape');
      await handoff.waitFor({state:'hidden'});
      await waitForFocus(showLink);
      await page.waitForFunction(handoffIsCleared, disclosure);
      equal(handoffRequests.join(','), 'handoff', 'Aucune requête après fermeture du dialogue');
      if (await readInvitation(firstAddress) !== invitation) throw Error('Lien changé après fermeture');

      if (await assertHistoryCleanup(disclosure)) {
        console.log('OK : transmission effacée lors d’une restauration effective depuis le bfcache.');
      } else {
        console.log('OK : transmission effacée au retour par l’historique avec les en-têtes de production.');
        await page.goto(`${supplier}/workspaces/new`);
        // Chromium excludes no-store documents that fetch a no-store response. Change only this
        // disposable navigation's document header; the application, CSP and handoff stay real.
        await page.route(new URL(supplier).href, async route => {
          const response = await route.fetch({headers:{...route.request().headers(), 'accept-encoding':'identity'}});
          await route.fulfill({response, headers:{...response.headers(), 'cache-control':'private, no-cache'}});
        }, {times:1});
        await page.goto(supplier);
        if (await readInvitation(firstAddress) !== invitation) throw Error('Lien changé avant la restauration depuis le bfcache');
        if (!await assertHistoryCleanup(disclosure)) throw Error('L’inventaire de recette n’a pas été restauré du bfcache');
        console.log('OK : restauration effective (pageshow.persisted) avec l’en-tête du document adapté uniquement dans la recette.');
      }

      const beforeDelayed = handoffRequests.length;
      await closeBeforeDisclosure(disclosure);
      equal(handoffRequests.slice(beforeDelayed).join(','), 'handoff', 'Seule la transmission retardée a été demandée');
      if (await readInvitation(firstAddress) !== invitation) throw Error('Lien changé après retour par l’historique');
      equal(handoffRequests.slice(beforeDelayed).join(','), 'handoff,handoff', 'Rechargement du lien uniquement à la réouverture');
    }
    await acknowledge();
    if (needsCorrection) {
      await page.goto(`${supplier}/workspaces/${slug}/access`);
      await assertSheetStatus(slug, {handedOff:true});
      await page.getByRole('button', {name:'Corriger l’adresse e-mail', exact:true}).click();
      const correction = page.getByRole('dialog', {name:'Corriger l’adresse e-mail', exact:true});
      const address = correction.getByLabel('Nouvelle adresse e-mail');
      await waitForFocus(address);
      const submitted = 'direction+retry@example.invalid';
      const correct = correction.getByRole('button', {name:'Corriger et créer un nouveau lien'});
      const trigger = page.getByRole('button', {name:'Corriger l’adresse e-mail', exact:true});
      const correctionPosts = [];
      const recordCorrection = request => {
        if (request.method() === 'POST' && request.url() === `${invitationEndpoint}/correct-email`) correctionPosts.push(request);
      };
      page.on('request', recordCorrection);
      try {
        await address.fill(submitted);
        await keepsUnsavedText(correction, [address], 'Correction commencée');
        await closesOn('Annuler', correction, trigger, 'Correction commencée');
        equal(correctionPosts.length, 0, 'Aucun POST après l’abandon du brouillon de correction');
        await trigger.click();
        await waitForFocus(address);
        equal(await address.inputValue(), '', 'Adresse abandonnée à la réouverture de la correction');
        await closesOn('Échap', correction, trigger, 'Correction vide');
        await trigger.click();
        await waitForFocus(address);
        await address.fill('adresse-invalide');
        await correct.click();
        if (!await correction.isVisible() || await address.evaluate(input => input.validity.valid)) {
          throw Error('La soumission invalide doit conserver le dialogue de correction ouvert');
        }
        await keepsUnsavedText(correction, [address], 'Correction refusée par la validation');
        equal(correctionPosts.length, 0, 'Aucun POST après soumission invalide de la correction');
      } finally {
        page.off('request', recordCorrection);
      }
      await address.fill(submitted);
      const stable = await preserveGeometry(correction, address, correct, correction.getByRole('button', {name:'Annuler'}));
      await writeFile(process.env.GAIA_REPLAY_REFUSE_INSPECTION_FILE, '', { flag: 'wx' });
      const [rejected] = await Promise.all([
        page.waitForResponse(response => response.url() === `${invitationEndpoint}/correct-email`),
        correct.click(),
      ]);
      equal(rejected.status(), 400, 'Correction sans inspection du déploiement');
      await correction.getByRole('alert').filter({hasText:'Impossible de vérifier le déploiement enregistré'}).waitFor();
      await stable('Refus de correction de l’adresse');
      equal(await address.inputValue(), submitted, 'Adresse conservée pour réessayer');
      await address.fill(email);
      await correct.click();
      await page.getByRole('heading', {name:'Accès', exact:true}).waitFor();
    } else {
      await renewByKeyboard(slug, name);
    }
    await page.goto(supplier);
    const replacement = await readInvitation(email);
    if (replacement === invitation) throw Error('Le remplacement a conservé l’ancien lien');
    await acknowledge();
    page.off('request', recordHandoff);
    await assertRejectedInvitation(invitation, 'remplacé');
    invitation = replacement;
    const origin = new URL(invitation).origin;
    if (new URL(origin).hostname !== `${slug}.localhost` || (recoveredOrigin && origin !== recoveredOrigin)) {
      throw Error('L’invitation ne pointe pas vers l’instance attendue');
    }
    await page.goto(origin);
    await page.getByRole('heading', {name:'Connexion'}).waitFor();
    await assertEnterpriseSignInBrand(name, {logo:!needsCorrection});
    if (!needsCorrection && await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) {
      throw Error('Défilement horizontal de la connexion de l’espace sur mobile');
    }
    if (needsCorrection) await assertSlowFontReload(origin, await assertWarmFonts(origin));
    await page.goto(invitation);
    await page.locator('.gaia-brand').getByText(name, {exact:true}).waitFor();
    const lockedAddress = page.getByLabel('Adresse e-mail');
    const passwordField = page.getByLabel('Choisissez un mot de passe', {exact:true});
    const confirmation = page.locator('input[name=confirmation]');
    const activate = page.getByRole('button', {name:/^(Créer mon accès|Activation…)$/});
    await lockedAddress.waitFor();
    if (await lockedAddress.inputValue() !== email || await lockedAddress.isEditable()) throw Error('Adresse invitée absente ou modifiable');
    if (await page.getByRole('button', {name:'Modifier', exact:true}).count()) throw Error('Action Modifier sur l’invitation');
    const primaryChannels = [1, 3, 5].map(start => Number.parseInt(color.slice(start, start + 2), 16));
    await assertBrandedWorkspace(page.getByRole('heading', {name:'Bienvenue'}), primaryChannels);
    const style = await activate.evaluate(button => {
      const css = getComputedStyle(button);
      return [css.backgroundColor, css.borderTopLeftRadius];
    });
    const expectedColor = rgb(...primaryChannels);
    if (style[0] !== expectedColor) throw Error(`Couleur incorrecte : ${name} (${style[0]})`);
    firstRadius ??= style[1];
    if (style[1] !== firstRadius) throw Error(`Rayon différent entre les espaces : ${style[1]} au lieu de ${firstRadius}`);
    await page.evaluate(() => document.fonts.ready);
    if (needsCorrection) {
      const stableConfirmation = await preserveGeometry(confirmation, activate);
      await passwordField.fill('court');
      await confirmation.fill('court');
      await activate.click();
      await page.locator('form').getByRole('alert').waitFor();
      await page.locator('.gaia-field-feedback-reserved').evaluateAll(slots =>
        Promise.all(slots.flatMap(slot => slot.getAnimations().map(animation => animation.finished))));
      await stableConfirmation('Mot de passe trop court');
      if (!await passwordField.evaluate(input => input === document.activeElement && input.getAttribute('aria-invalid') === 'true')) {
        throw Error('Mot de passe court non signalé');
      }
      await passwordField.fill('court1');
      if (!await page.locator('form').getByRole('alert').isVisible() || await passwordField.getAttribute('aria-invalid') !== 'true') {
        throw Error('Le message de mot de passe trop court disparaît avant correction');
      }
      await passwordField.fill(password);
      await confirmation.clear();
      await activate.click();
      const missing = page.locator('form').getByRole('alert');
      await missing.waitFor();
      await passwordField.fill('Un premier mot de passe différent');
      if (!await missing.isVisible() || await confirmation.getAttribute('aria-invalid') !== 'true') throw Error('Modifier le premier mot de passe efface la confirmation manquante');
    }
    await passwordField.fill(password);
    const differentPassword = 'Confirmation incorrecte';
    await confirmation.fill(differentPassword);
    const revealPassword = page.getByRole('button', {name:'Afficher\u00a0: choisissez un mot de passe'});
    const revealConfirmation = page.getByRole('button', {name:'Afficher\u00a0: répétez-le'});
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
    const stableActivation = await preserveGeometry(activate);
    const mismatch = page.locator('form').getByRole('alert');
    async function assertMismatch() {
      await mismatch.waitFor();
      if (await confirmation.getAttribute('aria-invalid') !== 'true') throw Error('Confirmation différente non signalée');
      const describedBy = (await confirmation.getAttribute('aria-describedby'))?.split(/\s+/) ?? [];
      const errorId = await mismatch.evaluate(element => element.closest('[id]')?.id);
      if (!errorId || !describedBy.includes(errorId)) throw Error('Erreur de confirmation non associée au champ');
    }
    async function assertMismatchCleared() {
      await mismatch.waitFor({state:'hidden'});
      if (await confirmation.getAttribute('aria-invalid') === 'true') {
        throw Error('Confirmation corrigée encore signalée avant une nouvelle soumission');
      }
    }
    await activate.click();
    await assertMismatch();
    await stableActivation('Mots de passe différents');
    if (!await focused(confirmation)) throw Error('Focus absent du champ invalide');
    if (needsCorrection) {
      await passwordField.fill('Un autre mot de passe différent');
      await assertMismatch();
      await passwordField.fill(differentPassword);
      await assertMismatchCleared();
      await passwordField.fill(password);
      await activate.click();
      await assertMismatch();
      await confirmation.fill('Une autre confirmation incorrecte');
      await assertMismatch();
    }
    await confirmation.fill(password);
    await assertMismatchCleared();
    if (needsCorrection) {
      const activationApi = `${origin}/api/invitations/accept`;
      const failure = page.getByRole('region', {name:'Notifications'}).getByRole('alertdialog');
      await assertPressFeedback(activate);
      await holdProviderPost(activationApi, async release => {
        await activate.click();
        await page.getByRole('button', {name:'Activation…', exact:true}).waitFor();
        await stableActivation('Activation en cours');
        await clickAtCenter(activate);
        await waitForFocus(activate);
        release();
        await failure.waitFor();
        await stableActivation('Échec d’activation');
        await waitForFocus(activate);
        equal(await confirmation.inputValue(), password, 'Confirmation conservée après un échec d’activation');
      }, {status:503, body:'{}', contentType:'application/json'});
    }
    await activate.click();
    await page.waitForURL('**/connexion?invitation=acceptee');
    await assertRejectedInvitation(invitation, 'utilisé');
    await page.goto(`${origin}/connexion`);
    const address = page.getByLabel('Adresse e-mail', {exact:true});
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
        for (const invalid of ['adresse-invalide', 'camille@menuiserie', 'ops/support@example.invalid']) {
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
      await dismissSignInError();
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
    await signInPassword.waitFor();
    await assertEnterpriseSignInBrand(name, {logo:!needsCorrection});
    await signInPassword.fill(password);
    const reveal = page.getByRole('button', {name:'Afficher\u00a0: mot de passe'});
    await reveal.click();
    if (await signInPassword.getAttribute('type') !== 'text' || await signInPassword.inputValue() !== password) {
      throw Error('Mot de passe non affiché ou effacé');
    }
    await reveal.click();
    const signInSubmit = page.getByRole('button', {name:/^(Se connecter|Connexion…)$/});
    await assertPressFeedback(signInSubmit);

    const signInNotifications = page.getByRole('region', {name:'Notifications'});
    for (const width of [resolution.width, 390]) {
      await page.setViewportSize({width, height:900});
      await signInPassword.fill(password);
      const stableSignIn = await preserveGeometry(signInPassword, signInSubmit);
      await holdProviderPost(`${origin}/api/auth/sign-in/email`, async release => {
        await signInSubmit.click();
        await page.getByRole('button', {name:'Connexion…', exact:true}).waitFor();
        await stableSignIn('Connexion en cours');
        await clickAtCenter(signInSubmit);
        await waitForFocus(signInSubmit);
        release();
        await signInNotifications.getByRole('alertdialog', {name: /connexion momentanément indisponible/i}).waitFor();
        await stableSignIn('Échec de connexion');
        await waitForFocus(signInSubmit);
      }, {status:503, body:'{}', contentType:'application/json'});
    }
    await page.setViewportSize(resolution);
    await dismissSignInError();
    const signInDocument = await documentIdentity();
    await signInSubmit.click();
    await page.waitForURL(`${origin}/`);
    await page.getByRole('textbox', {name:'Votre message'}).waitFor();
    await expectNewDocument(signInDocument, 'La connexion à l’espace');
    await page.getByText(name, {exact:true}).first().waitFor();
    origins.push(origin);
    if (needsCorrection) {
      // A read the console cannot make is said once, in the box that offers to read again, without a notification.
      const lapsed = 'La session n’est plus valide. Retournez à la console avant de réessayer.';
      await page.route(`${supplier}/api/workspaces/${slug}/branding/verify`, route => route.fulfill({status:401}), {times:1});
      await page.goto(`${supplier}/workspaces/${slug}/branding`);
      await page.getByRole('alert').filter({hasText:lapsed}).waitFor();
      await page.getByRole('button', {name:'Recharger l’apparence'}).waitFor();
      equal(await page.getByText(lapsed).count(), 1, 'Échec de lecture de l’apparence affiché une seule fois');
      equal(await page.getByRole('region', {name:'Notifications'}).getByText(lapsed).count(), 0, 'Échec de lecture sans notification');
      console.log('OK : échec de lecture de l’apparence affiché une seule fois, dans l’encadré.');
      // Exercise the notification timers without spending 6 seconds of wall time per check.
      await page.clock.install();
      await page.goto(supplier);
      await page.getByRole('searchbox').fill(slug);
      await workspace(slug).getByRole('rowheader').getByRole('link').click();
      await page.getByRole('heading', {name, exact:true}).waitFor();
      const branding = page.getByRole('form', {name:'Réglages de l’espace'});
      if (await branding.getByLabel('Rayon des angles (px)', {exact:true}).count()) throw Error('Rayon encore configurable après création');
      equal(await branding.getByLabel('Couleur des actions').inputValue(), color, 'Couleur enregistrée dans la console');
      const preview = page.getByRole('region', {name:'Aperçu', exact:true});
      const verify = page.getByRole('button', {name:'Vérifier l’apparence'});
      const cancel = branding.getByRole('button', {name:'Annuler les modifications'});
      const save = branding.getByRole('button', {name:/^(Enregistrer l’apparence|Enregistrement…)$/});
      const title = branding.getByLabel('Nom affiché');
      const notifications = page.getByRole('region', {name:'Notifications'});
      const endpoint = `${supplier}/api/workspaces/${slug}/branding`;
      const logo = branding.getByRole('group', {name:'Logo (facultatif)', exact:true});
      const accent = branding.getByLabel('Couleur des actions');
      let savedColor = color;
      for (const width of [resolution.width, 390]) {
        await page.setViewportSize({width, height:900});
        await title.fill('Atelier du Léman');
        await accent.fill('inval');
        await save.focus();
        await page.evaluate(() => window.scrollTo(0, 0));
        const stable = await preserveGeometry(title, logo, accent, preview, save, cancel);
        const invalidPost = [];
        const recordInvalidPost = request => {
          if (request.url() === endpoint && request.method() === 'POST') invalidPost.push(request);
        };
        page.on('request', recordInvalidPost);
        try {
          for (const {field, invalid, corrected, message} of [
            {field:accent, invalid:'inval', corrected:'#24624d', message:'Saisissez la couleur au format #RRGGBB.'},
            {field:title, invalid:'   ', corrected:'Atelier du Léman', message:'Saisissez le nom affiché.'},
          ]) {
            await field.fill(invalid);
            await save.press('Enter');
            await waitForFocus(field);
            equal(await field.getAttribute('aria-invalid'), 'true', 'Champ annoncé invalide');
            const error = branding.getByText(message, {exact:true});
            await error.waitFor();
            await notifications.getByRole('alertdialog').waitFor({state:'hidden'});
            const description = await field.getAttribute('aria-describedby');
            if (!description || !await field.evaluate((element, {ids, message}) => ids.split(/\s+/).some(id =>
              document.getElementById(id)?.textContent.includes(message)), {ids:description, message})) {
              throw Error('Erreur non associée au champ');
            }
            if (!await error.evaluate(async element => {
              const range = document.createRange();
              range.selectNodeContents(element);
              for (let parent = element; parent; parent = parent.parentElement) {
                const style = getComputedStyle(parent);
                const clipsX = ['hidden', 'clip'].includes(style.overflowX);
                const clipsY = ['hidden', 'clip'].includes(style.overflowY);
                if (!clipsX && !clipsY) continue;
                await Promise.allSettled(parent.getAnimations().map(animation => animation.finished));
                const box = parent.getBoundingClientRect();
                if ([...range.getClientRects()].some(line =>
                  (clipsX && (line.left < box.left - 1 || line.right > box.right + 1))
                  || (clipsY && (line.top < box.top - 1 || line.bottom > box.bottom + 1)))) return false;
              }
              return true;
            })) throw Error('Message de champ tronqué');
            await page.evaluate(() => window.scrollTo(0, 0));
            await stable(`Erreur visible : ${message}`);
            await field.fill(corrected);
            await error.waitFor({state:'hidden'});
            if (await field.getAttribute('aria-invalid') === 'true') throw Error('Champ corrigé encore annoncé invalide');
            await save.focus();
            await page.evaluate(() => window.scrollTo(0, 0));
            await stable('Champ corrigé');
          }
          if (width === 390) {
            const logoTop = await logo.evaluate(group => group.getBoundingClientRect().top + scrollY);
            await title.fill(' ');
            await save.press('Enter');
            const alert = branding.getByRole('alert');
            await alert.waitFor();
            const textHeight = () => alert.evaluate(element => {
              const range = document.createRange();
              range.selectNodeContents(element);
              return range.getBoundingClientRect().height;
            });
            const compactHeight = await textHeight();
            await title.fill('A\u0007B');
            await branding.getByText('Saisissez un nom de 1 à 100 caractères, sans caractères de contrôle.', {exact:true}).waitFor();
            equal(await alert.count(), 1, 'Une seule annonce pour le nom encore invalide');
            if (await textHeight() <= compactHeight) {
              throw Error('Message long non remis à la ligne');
            }
            await title.fill('Atelier du Léman');
            await alert.waitFor({state:'hidden'});
            const logoGroup = await logo.elementHandle();
            try {
              await page.waitForFunction(({group, top}) =>
                Math.abs(group.getBoundingClientRect().top + scrollY - top) <= 0.75, {group:logoGroup, top:logoTop});
            } finally {
              await logoGroup.dispose();
            }
          }
          equal(invalidPost.length, 0, 'Aucun POST lors de la saisie invalide');
        } finally {
          page.off('request', recordInvalidPost);
        }
        await title.fill('Atelier du Léman');
        await accent.fill('#263e6c');
        // « Vérifier l’apparence » shows only once a save is not confirmed (#236).
        equal(await verify.count(), 0, 'Vérification proposée sans enregistrement non confirmé');
        const refusedMessage = 'Impossible d’enregistrer ces réglages : vérifiez le nom, le logo et la couleur, puis réessayez sans quitter l’éditeur.';
        await save.focus();
        const stableSave = await preserveGeometry(title, logo, accent, preview, save);
        await holdProviderPost(endpoint, async release => {
          await save.press('Enter');
          await branding.getByRole('button', {name:'Enregistrement…', exact:true}).waitFor();
          await stableSave('Enregistrement de l’apparence en cours');
          await waitForFocus(save);
          await page.keyboard.press('Enter');
          release();
          await notifications.getByRole('alertdialog', {name:/Enregistrement refusé/}).getByText(refusedMessage, {exact:true}).waitFor();
          await stableSave('Refus d’enregistrement de l’apparence');
          await waitForFocus(save);
          equal(await verify.count(), 0, 'Vérification proposée après un refus, qui ne change pas l’espace');
          equal(await title.inputValue(), 'Atelier du Léman', 'Nom conservé après échec d’enregistrement');
          await logo.getByText('Ajouter un logo', {exact:true}).waitFor();
          equal(await accent.inputValue(), '#263e6c', 'Couleur conservée après échec d’enregistrement');
          await page.clock.fastForward(6000);
          if (!await notifications.getByText(refusedMessage, {exact:true}).isVisible()) throw Error('Erreur d’enregistrement non persistante');
        }, {status:400, body:refusedMessage});
        // The espace may hold the change, but the console could not confirm it: « Vérifier l’apparence » shows.
        await holdProviderPost(endpoint, async release => {
          await save.press('Enter');
          await branding.getByRole('button', {name:'Enregistrement…', exact:true}).waitFor();
          release();
          const failed = notifications.getByRole('alertdialog', {name:/Enregistrement non confirmé/});
          await failed.getByText('Vérifiez l’apparence avant de réessayer.', {exact:true}).waitFor();
          await verify.waitFor();
          await waitForFocus(save);
          equal(await accent.inputValue(), '#263e6c', 'Couleur conservée après un enregistrement non confirmé');
        }, {status:502, body:'La modification n’est pas confirmée.'});
        await verify.focus();
        const stableVerify = await preserveGeometry(title, logo, accent, preview, save, verify);
        await holdProviderPost(`${endpoint}/verify`, async release => {
          await verify.press('Enter');
          await branding.getByRole('button', {name:'Vérifier l’apparence', exact:true}).and(page.locator('[data-pending]')).waitFor();
          await stableVerify('Vérification de l’apparence en cours');
          await waitForFocus(verify);
          await page.keyboard.press('Enter');
          release();
          const failed = notifications.getByRole('alertdialog', {name:/Chargement de l’apparence impossible/i});
          await failed.waitFor();
          await stableVerify('Échec de vérification de l’apparence');
          await waitForFocus(verify);
          equal(await title.inputValue(), 'Atelier du Léman', 'Nom conservé après échec de vérification');
          await logo.getByText('Ajouter un logo', {exact:true}).waitFor();
          equal(await accent.inputValue(), '#263e6c', 'Couleur conservée après échec de vérification');
          await page.clock.fastForward(6000);
          if (!await failed.isVisible()) throw Error('Erreur de vérification non persistante');
        }, {status:503, body:'{}', contentType:'application/json'});
        await holdProviderPost(`${endpoint}/verify`, async release => {
          await verify.press('Enter');
          await branding.getByRole('button', {name:'Vérifier l’apparence', exact:true}).and(page.locator('[data-pending]')).waitFor();
          release();
          const confirmed = notifications.getByRole('alertdialog', {name:'Apparence confirmée'});
          await confirmed.waitFor();
          // Confirmed, nothing is left to check: the button leaves, and the focus goes to the save.
          await verify.waitFor({state:'hidden'});
          await waitForFocus(save);
          equal(await accent.inputValue(), savedColor, 'Valeurs enregistrées rechargées');
          await page.clock.fastForward(6000);
          await confirmed.waitFor({state:'hidden'});
        });
        await title.fill('Atelier du Léman');
        await accent.fill('#263e6c');
        await save.focus();
        await holdProviderPost(endpoint, async release => {
          await save.press('Enter');
          await branding.getByRole('button', {name:'Enregistrement…', exact:true}).waitFor();
          await stableSave('Nouvel enregistrement de l’apparence en cours');
          await page.keyboard.press('Enter');
          release();
          await notifications.getByText('Apparence enregistrée.', {exact:true}).waitFor();
          await preview.getByText('Atelier du Léman', {exact:true}).first().waitFor();
          await cancel.waitFor({state:'hidden'});
          await page.getByRole('navigation', {name:'Fil d’Ariane'}).getByRole('link', {name:'Espaces', exact:true}).click();
          await workspace(slug).getByRole('rowheader').getByText('Atelier du Léman', {exact:true}).waitFor();
        });
        equal(await page.getByRole('searchbox').inputValue(), slug, 'Recherche conservée après modification');
        await workspace(slug).getByRole('rowheader').getByRole('link').click();
        await preview.getByText('Atelier du Léman', {exact:true}).first().waitFor();
        savedColor = '#263e6c';
      }
      await assertBrandingDraft(branding, preview);
      const sample = preview.getByText('Continuer', {exact:true});
      await assertContrast('Aperçu de l’action de connexion', 4.5, sample, 'color', sample);
      await assertLogos(branding, origin);
    }
  }
  await page.setViewportSize(resolution);
  await page.goto(`${supplier}/workspaces/${renewalTenant.slug}/access`);
  await page.getByRole('button', {name:'Renouveler le lien', exact:true}).click();
  await page.getByRole('dialog', {name:'Renouveler la première invitation\u00a0?', exact:true})
    .getByRole('button', {name:'Renouveler le lien'}).click();
  await page.getByRole('dialog').waitFor({state:'hidden'});
  const refusalDeadline = Date.now() + 120_000;
  // A refused renewal has no banner: the Accès tab explains it.
  const refusal = 'L’instance refuse le renouvellement\u00a0: la première invitation a déjà été utilisée ou n’existe pas.';
  while (!await page.getByText(refusal, {exact:true}).isVisible()) {
    if (Date.now() > refusalDeadline) throw Error('Renouvellement refusé non confirmé');
    await page.waitForTimeout(650);
    await page.reload();
  }
  await assertSheetStatus(renewalTenant.slug, {});
  if (await page.getByRole('button', {name:/^(Renouveler le lien|Corriger l’adresse e-mail)$/}).count()) {
    throw Error('Action de remplacement encore disponible après refus');
  }
  await page.getByRole('navigation', {name:'Fil d’Ariane'}).getByRole('link', {name:'Espaces', exact:true}).click();
  const jura = workspace(renewalTenant.slug);
  await awaitStatus(renewalTenant.slug, 'Renouvellement refusé');
  await selectInventoryFilter('a-traiter');
  await page.getByText('Aucun espace correspondant.', {exact:true}).waitFor();
  if (await jura.count()) throw Error('Renouvellement refusé présent dans la file À traiter');
  await page.goBack({waitUntil:'commit'});
  await expectView(false, `#espace-${renewalTenant.slug}`);
  await jura.waitFor();
  await page.goForward({waitUntil:'commit'});
  await expectView(true);
  await jura.waitFor({state:'detached'});
  await page.goto(`${supplier}/?vue=a-traiter`);
  await expectView(true);
  await jura.waitFor({state:'detached'});

  await import('./recette-credit-cycle.mjs');
  await replayAdministration(page, origins);
  // The Alpes carry the name their apparence gave them; the Jura kept its own.
  await replayFeedback(page, {supplier, email, workspaces:[
    {slug:correctionTenant.slug, origin:origins[0], name:'Atelier du Léman'},
    {slug:renewalTenant.slug, origin:origins[1], name:renewalTenant.name},
  ]});

  await page.goto(origins[1]);
  if (await page.getByText('Atelier du Léman', {exact:true}).count()) throw Error('Apparence des Alpes visible dans le Jura');
  const tenantDocument = await documentIdentity();
  // « Se déconnecter » is the last entry of the menu of the account (#345), which the line of the account opens.
  const tenantAccount = accountMenuOf(page);
  const tenantSignOut = tenantAccount.menu.getByRole('menuitem', {name:/^(Se déconnecter|Déconnexion…)$/});

  // Without JavaScript the line of the account opens nothing (the menu is made by React): signing out is out of
  // reach, and nothing leaves for the JSON-only Better Auth endpoint.
  const browserInstance = page.context().browser();
  if (!browserInstance) throw Error('Navigateur indisponible pour la déconnexion native');
  const fallbackContext = await browserInstance.newContext({
    javaScriptEnabled: false, storageState: await page.context().storageState(),
  });
  try {
    const fallbackPage = await fallbackContext.newPage();
    const nativeRequests = [];
    fallbackPage.on('request', request => {
      if (request.method() !== 'GET' || new URL(request.url()).pathname.startsWith('/api/auth/')) nativeRequests.push(`${request.method()} ${new URL(request.url()).pathname}`);
    });
    await fallbackPage.goto(origins[1]);
    const fallbackAddress = fallbackPage.url();
    await fallbackPage.getByRole('button', {name:/^Compte : /}).click();
    // Longer than a menu takes to open.
    await fallbackPage.waitForTimeout(600);
    if (await fallbackPage.getByRole('menu').count() || await fallbackPage.getByText(/Se déconnecter|Déconnexion/).count()) {
      throw Error('Sans JavaScript, la ligne du compte montre une déconnexion');
    }
    if (fallbackPage.url() !== fallbackAddress) throw Error('Sans JavaScript, la ligne du compte quitte la page');
    if (nativeRequests.length) throw Error(`Sans JavaScript, la ligne du compte envoie ${nativeRequests.join(', ')}`);
    await fallbackPage.getByRole('textbox', {name:'Votre message'}).waitFor();
  } finally {
    await fallbackContext.close();
  }

  await tenantAccount.open();
  await tenantSignOut.waitFor();
  await page.evaluate(() => document.fonts.ready);
  const stableSignOut = await preserveGeometry(tenantSignOut);
  const signOutContentTypes = [];
  const releaseSignOut = Promise.withResolvers();
  await page.route(url => url.pathname === '/api/auth/sign-out' && url.hostname.endsWith('.localhost'), async route => {
    signOutContentTypes.push(route.request().headers()['content-type']);
    await releaseSignOut.promise;
    await route.fulfill({ status: 503 });
  }, { times: 1 });
  // The menu stays open: its entry says « Déconnexion… » and answers no more, to a press as to Enter.
  await tenantSignOut.click();
  await tenantAccount.entry('Déconnexion…').waitFor();
  await clickAtCenter(tenantSignOut);
  await waitForFocus(tenantSignOut);
  await page.keyboard.press('Enter');
  releaseSignOut.resolve();
  const signOutRefused = page.getByRole('region', {name:'Notifications'}).getByRole('alertdialog');
  await signOutRefused.getByText('Déconnexion non confirmée', {exact:true}).waitFor();
  await signOutRefused.getByText('Réessayez dans un instant.', {exact:true}).waitFor();
  // Refused: the entry is « Se déconnecter » again, in the menu still open, where it was.
  await tenantAccount.entry('Se déconnecter').waitFor();
  await stableSignOut('Échec de déconnexion');
  await waitForFocus(tenantSignOut);
  equal(signOutContentTypes.length, 1, 'Une seule déconnexion envoyée');
  equal(signOutContentTypes[0], 'application/json', 'Type de contenu de déconnexion Better Auth');
  // Closing the menu while the espace answers cancels nothing: refused again, the notification still comes down.
  const releaseClosed = Promise.withResolvers();
  await page.route(url => url.pathname === '/api/auth/sign-out' && url.hostname.endsWith('.localhost'), async route => {
    await releaseClosed.promise;
    await route.fulfill({ status: 503 });
  }, { times: 1 });
  await tenantSignOut.click();
  await tenantAccount.entry('Déconnexion…').waitFor();
  await signOutRefused.waitFor({state:'detached'});
  await tenantAccount.close();
  releaseClosed.resolve();
  await signOutRefused.getByText('Déconnexion non confirmée', {exact:true}).waitFor();
  await tenantAccount.open();
  await tenantSignOut.click();
  await page.getByRole('heading', {name:'Connexion'}).waitFor();
  await expectNewDocument(tenantDocument, 'La déconnexion de l’espace');
  await page.goto(origins[0]);
  await page.getByRole('textbox', {name:'Votre message'}).waitFor();
  await page.getByText('Atelier du Léman', {exact:true}).first().waitFor();
  await accountMenuOf(page).choose('Se déconnecter');
  await page.getByRole('heading', {name:'Connexion'}).waitFor();

  await savePrimary(correctionTenant.slug, '#fff9f5');
  await page.goto(`${origins[0]}/connexion`);
  const signInPanel = page.getByRole('region', {name:'Connexion'});
  const addressField = page.getByLabel('Adresse e-mail');
  const submit = page.getByRole('button', {name:'Continuer', exact:true});
  await submit.waitFor();
  await assertEnterpriseSignInBrand('Atelier du Léman');
  // The couleur primaire corrigée: an almost white colour is darkened until white sets it off at 1.30:1, hue
  // and saturation kept (#FFDAC2 is 1.308:1 on white), and no border of another tint goes around it.
  const paleFill = rgb(255, 218, 194);
  equal(await rendered(submit, 'background-color'), paleFill, 'Fond presque blanc assombri');
  equal(await rendered(submit, 'border-top-color'), paleFill, 'Bouton clair sans contour d’une autre teinte');
  await assertContrast('Fond du bouton clair', 1.3, submit, 'background-color', signInPanel);
  await assertContrast('Libellé du bouton clair', 4.5, submit, 'color', submit);
  await assertPaintedContrast('Bordure du champ e-mail', addressField, 'border-top', signInPanel);
  await addressField.fill(email);
  await page.keyboard.press('Tab');
  if (!await submit.evaluate(element => element.matches(':focus-visible'))) throw Error('Focus clavier absent du bouton clair');
  await assertPaintedContrast('Focus du bouton clair', submit, 'outline', signInPanel);
  await submit.click();
  const modifyAddress = page.getByRole('button', {name:'Modifier', exact:true});
  await modifyAddress.waitFor();
  await assertEnterpriseSignInBrand('Atelier du Léman');
  await assertContrast('Action soulignée Modifier', 4.5, modifyAddress, 'color',
    page.locator('.gaia-readonly-control', { has: modifyAddress }));
  await page.goto(`${origins[0]}/invitation`);
  const returnLink = page.getByRole('link', {name:'Retour à la connexion'});
  const rejectedPanel = page.getByRole('region', {name:'Bienvenue'});
  await returnLink.waitFor();
  await assertContrast('Lien de retour à la connexion', 4.5, returnLink, 'color', rejectedPanel);
  await page.keyboard.press('Tab');
  if (!await returnLink.evaluate(element => element.matches(':focus-visible'))) throw Error('Focus clavier absent du lien');
  await assertPaintedContrast('Focus du lien de retour', returnLink, 'outline', rejectedPanel);

  for (const color of ['#757575', '#857779']) {
    await savePrimary(correctionTenant.slug, color);
    await page.goto(`${origins[0]}/connexion`);
    await submit.waitFor();
    await assertContrast(`Libellé du bouton ${color}`, 4.5, submit, 'color', submit);
    const restingFill = await rendered(submit, 'background-color');
    await submit.hover();
    await page.waitForFunction(({button, restingFill}) => getComputedStyle(button).backgroundColor !== restingFill,
      {button: await submit.elementHandle(), restingFill});
    await submit.evaluate(button => Promise.allSettled(button.getAnimations().map(animation => animation.finished)));
    await assertContrast(`Libellé du bouton ${color} au survol`, 4.5, submit, 'color', submit);
  }
  await savePrimary(correctionTenant.slug, '#ffffff');
  await workspace(correctionTenant.slug).getByRole('rowheader').getByRole('link').click();
  const whitePreview = page.getByRole('region', {name:'Aperçu', exact:true}).getByText('Continuer', {exact:true});
  await assertContrast('Aperçu de l’action blanche', 4.5, whitePreview, 'color', whitePreview);
  const providerDocument = await documentIdentity();
  // « Se déconnecter » is an entry of the menu of the account, behind the line of the account (#346).
  await page.getByRole('button', {name:/^Compte : /}).click();
  await page.getByRole('menu', {name:'Compte'}).getByRole('menuitem', {name:'Se déconnecter'}).click();
  await page.getByRole('heading', {name:'Connexion'}).waitFor();
  await expectNewDocument(providerDocument, 'La déconnexion du fournisseur');
  await page.goto(`${supplier}/workspaces/new`);
  await page.waitForURL(`${supplier}/connexion`);
  if (violations.length) throw Error(`Politique de contenu : ${[...new Set(violations)].join(', ')}`);
}

// A new profile and a loopback-only certificate exception keep fixture state out of user sessions.
const browser = await chromium.launch({
  channel:'chrome',
  args:['--allow-insecure-localhost'],
  ignoreDefaultArgs:['--disable-back-forward-cache'],
});
let page;
try {
  const context = await browser.newContext();
  page = await context.newPage();
  page.setDefaultTimeout(12_000);
  await replay(page);
} catch (error) {
  let message = error instanceof Error ? error.stack ?? error.message : String(error);
  // Where the page stood when the step failed: its path, its width, what covers it and what it says of itself.
  // Structure only, no text of a field and no address beyond the path: the log of the CI is public.
  const state = await page?.evaluate(() => {
    const said = (selector) => [...document.querySelectorAll(selector)].map(element => (element.getAttribute('aria-label') ?? element.textContent ?? '').trim().slice(0, 80));
    const preview = document.querySelector('section[aria-label="Aperçu"], [role="region"][aria-label="Aperçu"]');
    return {
      path: location.pathname,
      width: innerWidth,
      title: document.title,
      headings: said('h1, h2'),
      dialogs: said('[role="dialog"], [role="alertdialog"], dialog[open]'),
      alerts: said('[role="alert"]'),
      drawer: document.querySelector('.gaia-drawer-overlay')?.getAttributeNames().join(' ') ?? null,
      hidden: document.querySelectorAll('[inert], [aria-hidden="true"]').length,
      busy: document.querySelectorAll('[aria-busy="true"], [data-pending]').length,
      preview: preview ? { covered: Boolean(preview.closest('[inert], [aria-hidden="true"]')), names: said('.gaia-brand-name') } : null,
      focus: document.activeElement?.tagName ?? null,
    };
  }).catch(failure => ({ unreadable: String(failure).slice(0, 200) }));
  if (state) message += `\nÉtat de la page : ${JSON.stringify(state)}`;
  for (const value of sensitive) if (value) message = message.replaceAll(value, '[masqué]');
  console.error(message.replace(/#token=[\w.-]+/g, '#token=[masqué]'));
  process.exitCode = 1;
} finally {
  await browser.close();
}
