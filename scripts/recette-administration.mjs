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
  const creditsApi = `${origin}/api/admin/credits`;
  const button = (root, name) => root.getByRole('button', { name, exact: true });
  const link = (root, name) => root.getByRole('link', { name, exact: true });
  // « Administration » is an entry of the menu of the account (#345), for an administrateur d’entreprise only. The
  // line of the account, at the foot of the bar, opens that menu, once React answers a press. (As
  // recette-account-menu.mjs, written here: this scenario is serialized whole, see above.)
  const accountMenu = root => root.getByRole('menu', { name: 'Compte', exact: true });
  const administrationEntry = root => accountMenu(root).getByRole('menuitem', { name: 'Administration', exact: true });
  async function openAccountMenu(root) {
    const opener = root.getByRole('button', { name: /^Compte : / });
    await opener.waitFor();
    await root.waitForFunction(element => Object.keys(element).some(key => key.startsWith('__reactProps$')), await opener.elementHandle());
    await opener.click();
    await accountMenu(root).waitFor();
  }
  async function openAdministration(root) {
    await openAccountMenu(root);
    await administrationEntry(root).click();
  }
  async function offersAdministration(root) {
    await openAccountMenu(root);
    const offered = await administrationEntry(root).count() > 0;
    await root.keyboard.press('Escape');
    await accountMenu(root).waitFor({ state: 'detached' });
    return offered;
  }
  const rowAction = (address, name) => button(row(page, address), name);
  const row = (root, address) => root.getByRole('row').filter({ has: root.getByText(address, { exact: true }) });
  const address = root => root.getByLabel('Adresse e-mail', { exact: true });
  const dialog = page.getByRole('dialog');
  const grid = (root, name) => root.getByRole('grid', { name, exact: true });
  const inviteButton = button(page, 'Inviter une personne');
  const refreshError = 'Actualisation impossible';
  const refreshDetail = 'Les dernières données chargées restent affichées.';
  const combinedRefreshDetail = `${refreshError}. ${refreshDetail}`;
  // A session that has lapsed is no error of the administration: the page leaves for the connexion screen (`lapsed`).
  const accessErrors = [
    [403, 'Vous n’avez plus accès à l’administration.'],
  ];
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
      // A dialog grows as it enters (DESIGN.md): what it holds is measured once every finite movement has ended.
      await Promise.allSettled(element.ownerDocument.getAnimations()
        .filter(animation => animation.effect?.getTiming().iterations !== Infinity).map(animation => animation.finished));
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
  // A message longer than the room kept for it (DESIGN.md, #249: one line under a field, none above the buttons)
  // grows the dialog, on a phone upwards from its buttons: they stay, the field rises with it and keeps its size.
  async function grewUpwards(subject, before, field, ...buttons) {
    await unchanged(subject, before.slice(1), ...buttons);
    const [[x, , width, height]] = await geometry(field);
    if ([x - before[0][0], width - before[0][2], height - before[0][3]].some(delta => Math.abs(delta) > 1)) {
      throw Error(`${subject} a changé la taille du champ : ${JSON.stringify(before[0])} → ${JSON.stringify([x, width, height])}.`);
    }
  }
  // `touch`: the side of the zone a finger reaches it in, which may be wider than the button (DESIGN.md,
  // button-icon: 32 px, in a zone of 44 px on a touch screen).
  async function squareRefresh(refresh, touch = 0) {
    const [,, width, height] = (await geometry(refresh))[0];
    const text = (await refresh.innerText()).trim();
    // Layout size is unaffected by the button's transient pressed transform.
    const [layoutWidth, layoutHeight] = await refresh.evaluate(element => [element.offsetWidth, element.offsetHeight]);
    const reached = !touch || await refresh.evaluate((element, reach) => {
      const box = element.getBoundingClientRect();
      const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
      return [[x, y - reach], [x, y + reach], [x - reach, y], [x + reach, y]]
        .every(([left, top]) => element.contains(document.elementFromPoint(left, top)));
    }, touch / 2 - 1);
    if (Math.abs(width - height) > 1 || !reached || text) {
      throw Error(`L’actualisation n’est pas un bouton carré sans texte, de taille suffisante (${width} × ${height}, ${layoutWidth} × ${layoutHeight}, "${text}").`);
    }
    const softCorners = await refresh.evaluate(element => {
      const style = getComputedStyle(element);
      return CSS.supports('corner-shape: squircle')
        ? ['squircle', 'superellipse(2)'].includes(style.cornerShape) && parseFloat(style.borderTopLeftRadius) >= element.offsetHeight / 2
        : style.borderTopLeftRadius === '10px';
    });
    if (!softCorners) throw Error('L’actualisation ne présente pas les coins doux de Gaia.');
  }
  async function pendingRefresh(refresh, touch = 0) {
    await refresh.and(refresh.page().locator('[aria-disabled="true"]')).waitFor();
    await squareRefresh(refresh, touch);
  }
  async function delayed(target, url, response, exercise) {
    let attempts = 0;
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    let complete;
    const firstCompletion = new Promise(resolve => { complete = resolve; });
    const pending = new Set();
    let routeError;
    const handler = route => {
      attempts++;
      const task = gate.then(() => response ? route.fulfill(response) : route.continue())
        .catch(error => { routeError ??= error; })
        .finally(() => {
          pending.delete(task);
          complete();
        });
      pending.add(task);
      return task;
    };
    await target.route(url, handler);
    let result;
    try {
      result = await exercise(release, () => attempts, firstCompletion);
    } finally {
      release();
      // Removing an active Playwright route can forward it before its handler replies.
      while (pending.size) await Promise.all(pending);
      await target.unroute(url, handler);
    }
    if (routeError) throw routeError;
    return result;
  }
  // A session that lapses while the administration is open takes the page to the connexion screen, which says why
  // (#249). Here the browser answers the 401 and the espace still knows the session: that screen sends the page on to
  // the chat. What counts is that the page asked for it.
  async function lapsed(target, url, exercise) {
    await delayed(target, url, { status: 401 }, async release => {
      const left = target.waitForRequest(request => request.isNavigationRequest()
        && request.url() === `${origin}/connexion?session=expiree`);
      await exercise();
      release();
      await left;
      await target.waitForURL(address => new URL(address).pathname === '/');
    });
  }
  async function assertColumns(table, names) {
    await table.waitFor();
    for (const name of names) await table.getByRole('columnheader', { name, exact: true }).waitFor();
    if (!await table.getByRole('rowheader').count()) throw Error('Le tableau n’associe plus les lignes à leur en-tête.');
  }
  async function assertNavigation(target, active) {
    const nav = target.getByRole('navigation', { name: 'Administration', exact: true });
    for (const label of ['Utilisateurs', 'Crédits', 'Journal']) {
      const tab = link(nav, label);
      await tab.hover();
      const current = await tab.getAttribute('aria-current');
      if (current !== (label === active ? 'page' : null)) {
        throw Error(`Repère de navigation inattendu pour ${label}.`);
      }
    }
    await link(nav, 'Crédits').focus();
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
  async function checkTabNavigation(target, url) {
    const journalUrl = `${url}?onglet=journal`;
    const creditsUrl = `${url}?onglet=credits`;
    await target.emulateMedia({ reducedMotion: 'reduce' });
    await delayed(target, usersApi, null, async release => {
      await target.goto(url);
      const users = target.getByRole('region', { name: 'Utilisateurs', exact: true });
      await users.getByRole('heading', { name: 'Membres', exact: true }).waitFor();
      await users.getByRole('status').waitFor();
      if (await users.getByRole('button').count() || await users.getByRole('grid').count()
        || await users.evaluate(element => element.getAnimations({ subtree: true }).length)) {
        throw Error('Le chargement initial anime les formes en mouvement réduit ou affiche des contrôles actifs.');
      }
      release();
      await grid(target, 'Membres').waitFor();
      if (await users.evaluate(element => element.getAnimations({ subtree: true }).length)) {
        throw Error('Le contenu apparaît avec une animation en mouvement réduit.');
      }
    });
    await target.emulateMedia({ reducedMotion: null });
    const frame = await target.getByRole('heading', { name: 'Administration', exact: true }).elementHandle();
    const selection = name => link(target.getByRole('navigation', { name: 'Administration' }), name);
    async function panel(name, heading) {
      const region = target.getByRole('region', { name, exact: true });
      await region.getByRole('heading', { name: heading, exact: true }).waitFor();
      if (await selection(name).getAttribute('aria-current') !== 'page') throw Error(`Sélection incorrecte : ${name}`);
      if (!await frame.evaluate(element => element.isConnected)) throw Error('Le cadre Administration a été remonté.');
      return region;
    }
    await delayed(target, `${origin}/api/admin/journal`, { json: { events: [] } }, async (releaseJournal, _attempts, journalCompletion) => {
      const journalRequest = target.waitForRequest(`${origin}/api/admin/journal`);
      await selection('Journal').click();
      await target.waitForURL(journalUrl);
      const journal = await panel('Journal', 'Journal des changements');
      await journal.getByRole('status').waitFor();
      await journalRequest;
      if (await journal.getByRole('button').count() || await journal.getByRole('grid').count()) throw Error('Contrôles actifs pendant le chargement.');
      await delayed(target, creditsApi, { json: { cycle: null, alerts: [] } }, async releaseCredits => {
        const creditsRequest = target.waitForRequest(creditsApi);
        await selection('Crédits').click();
        await target.waitForURL(creditsUrl);
        const credits = await panel('Crédits', 'Enveloppe de crédits IA');
        await credits.getByRole('status').waitFor();
        await creditsRequest;
        releaseCredits();
        await credits.getByText(/Aucun cycle de crédits/).waitFor();
        await credits.getByRole('status').waitFor({ state: 'detached' });
        releaseJournal();
        await journalCompletion;
        await panel('Crédits', 'Enveloppe de crédits IA');
        await target.goBack();
        await target.waitForURL(journalUrl);
        await panel('Journal', 'Journal des changements');
        await journal.getByText('Aucun changement administratif n’a encore été enregistré.', { exact: true }).waitFor();
        await target.goForward();
        await target.waitForURL(creditsUrl);
        await panel('Crédits', 'Enveloppe de crédits IA');
        await credits.getByText(/Aucun cycle de crédits/).waitFor();
      });
    });
    await target.reload();
    await target.getByRole('region', { name: 'Crédits', exact: true }).getByRole('heading', { name: 'Enveloppe de crédits IA' }).waitFor();
    // The server-rendered navigation is visible before React hydrates it.
    await target.getByRole('table', { name: 'Limites individuelles' }).or(target.getByText(/Aucun cycle de crédits/)).waitFor();
    if (await selection('Crédits').getAttribute('aria-current') !== 'page') throw Error('La sélection directe n’est pas conservée au rechargement.');
    const users = grid(target, 'Membres');
    const cachedAddress = 'recette.cache@example.invalid';
    const replacementAddress = 'recette.cache-renouvele@example.invalid';
    const snapshot = email => ({ members: [{ id: email, email, role: 'admin', designer: false }], invitations: [] });
    const journalApi = `${origin}/api/admin/journal`;
    await delayed(target, usersApi, { json: snapshot(cachedAddress) }, async release => {
      const request = target.waitForRequest(usersApi);
      await selection('Utilisateurs').click();
      await request;
      release();
      await users.getByText(cachedAddress, { exact: true }).waitFor();
    });
    await selection('Journal').click();
    await grid(target, 'Journal des changements').or(target.getByText('Aucun changement administratif n’a encore été enregistré.', { exact: true })).waitFor();
    await delayed(target, usersApi, { status: 502 }, async release => {
      const pending = target.waitForRequest(usersApi);
      await selection('Utilisateurs').click();
      await pending;
      await users.getByText(cachedAddress, { exact: true }).waitFor();
      await pendingRefresh(button(target, 'Actualiser'));
      if (await target.getByText('Chargement des membres et des invitations…', { exact: true }).count()) {
        throw Error('Le dernier résultat a été remplacé par un squelette.');
      }
      release();
      await target.getByText(refreshError, { exact: true }).waitFor();
      await target.getByText(refreshDetail, { exact: true }).waitFor();
      await users.getByText(cachedAddress, { exact: true }).waitFor();
    });
    await delayed(target, usersApi, { json: snapshot(replacementAddress) }, async release => {
      await button(target, 'Réessayer').click();
      await users.getByText(cachedAddress, { exact: true }).waitFor();
      release();
      await users.getByText(replacementAddress, { exact: true }).waitFor();
      await users.getByText(cachedAddress, { exact: true }).waitFor({ state: 'detached' });
    });
    await delayed(target, creditsApi, { json: { cycle: null, alerts: [] } }, async release => {
      await selection('Crédits').click();
      release();
      await target.getByText(/Aucun cycle de crédits/).waitFor();
    });
    await selection('Journal').click();
    await delayed(target, creditsApi, { status: 502 }, async release => {
      const request = target.waitForRequest(creditsApi);
      await selection('Crédits').click();
      await request;
      await target.getByText(/Aucun cycle de crédits/).waitFor();
      if (await button(target, 'Actualiser').count() || await button(target, 'Réessayer').count()) {
        throw Error('La relecture ordinaire modifie l’en-tête sans cycle de crédits.');
      }
      release();
      await target.getByText(refreshError, { exact: true }).waitFor();
      await target.getByText(/Aucun cycle de crédits/).waitFor();
    });
    await delayed(target, creditsApi, { json: { cycle: null, alerts: [] } }, async release => {
      await button(target, 'Réessayer').click();
      release();
      await target.getByText(refreshError, { exact: true }).waitFor({ state: 'hidden' });
      await target.getByText(/Aucun cycle de crédits/).waitFor();
      await button(target, 'Réessayer').waitFor({ state: 'detached' });
    });
    await selection('Journal').click();
    for (const [status, message] of accessErrors) {
      // A previous users read must stay invalidated, even if its delayed response arrives after denial in Journal.
      await delayed(target, usersApi, { json: snapshot(cachedAddress) }, async (releaseUsers, _attempts, completion) => {
        const pending = target.waitForRequest(usersApi);
        await selection('Utilisateurs').click();
        await pending;
        await users.waitFor();
        await delayed(target, journalApi, { status }, async releaseJournal => {
          const request = target.waitForRequest(journalApi);
          await selection('Journal').click();
          await request;
          releaseJournal();
          await target.getByText(message, { exact: true }).waitFor();
          await selection('Utilisateurs').click();
          releaseUsers();
          await completion;
          await target.getByText(message, { exact: true }).waitFor();
          if (await users.count()) throw Error(`Le résultat protégé a été restauré après ${status}.`);
          await selection('Crédits').click();
          await target.getByText(message, { exact: true }).waitFor();
          if (await target.getByText(/Aucun cycle de crédits/).count() || await target.getByRole('table').count()) {
            throw Error(`Les crédits sont restés accessibles après ${status}.`);
          }
        });
      });
      await target.goto(url);
      await users.waitFor();
      await selection('Journal').click();
      await target.getByRole('region', { name: 'Journal', exact: true }).getByRole('heading', { name: 'Journal des changements' }).waitFor();
    }
    await delayed(target, usersApi, { json: snapshot(cachedAddress) }, async release => {
      const pending = target.waitForRequest(usersApi);
      await selection('Utilisateurs').click();
      await pending;
      release();
      await users.getByText(cachedAddress, { exact: true }).waitFor();
    });
    await link(target, 'Espace de travail').click();
    // The chat is loaded, its styles too: before them, the bar and its rail (#326) both show the account.
    await target.waitForURL(new URL('/', url).href);
    await delayed(target, usersApi, null, async release => {
      await openAdministration(target);
      await target.getByText('Chargement des membres et des invitations…', { exact: true }).waitFor();
      if (await users.count()) throw Error('Une nouvelle visite a réutilisé les données précédentes.');
      release();
      await users.getByRole('rowheader', { name: /^direction@example\.invalid/ }).waitFor();
    });
    await delayed(target, `${otherOrigin}/api/admin/users`, null, async release => {
      await target.goto(`${otherOrigin}/administration`);
      await target.getByText('Chargement des membres et des invitations…', { exact: true }).waitFor();
      if (await users.count()) throw Error('Un autre espace a réutilisé le résultat précédent.');
      release();
      await users.waitFor();
    });
    await frame.dispose();
  }
  async function checkLoads(target, url) {
    const table = grid(target, 'Membres');
    const retry = button(target, 'Réessayer');
    const refresh = button(target, 'Actualiser');
    const error = target.getByText('Impossible de charger cette page.', { exact: true });
    await target.clock.install();
    await delayed(target, usersApi, { status: 500 }, async release => {
      await target.goto(url);
      const waiting = target.getByRole('region', { name: 'Utilisateurs', exact: true }).getByRole('status');
      await waiting.waitFor();
      release();
      await error.waitFor();
      if ((await retry.innerText()).trim() !== 'Réessayer') throw Error('Le réessai initial doit rester libellé.');
      await waiting.waitFor({ state: 'detached' });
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
    await delayed(target, usersApi, { status: 502 }, async (release, attempts) => {
      const editor = button(target, 'Inviter une personne');
      const before = await geometry(table, editor, refresh);
      await squareRefresh(refresh);
      await refresh.press('Enter');
      await pendingRefresh(refresh);
      await expectFocus(refresh, 'Actualisation en cours');
      await refresh.press('Space');
      await unchanged('Le tableau pendant l’actualisation', before, table, editor, refresh);
      release();
      await target.getByText(refreshError, { exact: true }).waitFor();
      if (attempts() !== 1) throw Error('L’actualisation a envoyé plusieurs demandes.');
      await unchanged('Le tableau lorsque l’actualisation échoue', before, table, editor, retry);
      await target.clock.fastForward(16_000);
      if (!await target.getByText(refreshError, { exact: true }).isVisible()) throw Error('L’échec temporaire disparaît avant une nouvelle tentative.');
    });
    const refreshedAddress = 'recette.actualisation@example.invalid';
    const originalAdmin = table.getByRole('rowheader', { name: /^direction@example\.invalid/ });
    await originalAdmin.waitFor();
    await delayed(target, usersApi, {
      json: { members: [{ id: 'updated', email: refreshedAddress, role: 'admin', designer: false }], invitations: [] },
    }, async release => {
      await retry.click();
      await originalAdmin.waitFor();
      await pendingRefresh(retry);
      await target.getByText(refreshError, { exact: true }).waitFor({ state: 'hidden' });
      release();
      await table.getByRole('rowheader', { name: refreshedAddress, exact: true }).waitFor();
      await originalAdmin.waitFor({ state: 'detached' });
      await button(target, 'Actualiser').waitFor();
      await target.getByText(refreshError, { exact: true }).waitFor({ state: 'hidden' });
    });
    for (const [status, message] of accessErrors) {
      await target.reload();
      await table.waitFor();
      await delayed(target, usersApi, { status }, async release => {
        await button(target, 'Actualiser').click();
        release();
        await target.getByText(message, { exact: true }).waitFor();
        if (await table.count() || await button(target, 'Inviter une personne').count()) {
          throw Error(`Les données protégées sont encore affichées après ${status}.`);
        }
      });
    }
    await target.reload();
    await table.waitFor();
    await lapsed(target, usersApi, () => button(target, 'Actualiser').click());
  }
  async function checkCredits(administrationUrl) {
    const creditsUrl = `${administrationUrl}?onglet=credits`;
    const journalUrl = `${administrationUrl}?onglet=journal`;
    const heading = page.getByRole('heading', { name: 'Enveloppe de crédits IA', exact: true });
    const table = page.getByRole('table', { name: 'Limites individuelles', exact: true });
    const limitRow = table.getByRole('row').filter({
      has: page.getByRole('rowheader', { name: email, exact: true }),
    });
    const limitInput = target => target.getByRole('spinbutton', { name: `Limite en crédits pour ${email}`, exact: true });
    const modify = target => button(target, 'Modifier les limites');
    const save = target => button(target, 'Enregistrer les limites');
    const readLimit = value => limitRow.getByRole('cell').first().filter({ hasText: new RegExp(`^${value}$`) }).waitFor();
    const editLimit = async (target, amount) => {
      await modify(target).click();
      await limitInput(target).fill(amount);
    };
    const loadError = page.getByText('Impossible de charger cette page.', { exact: true });
    const retry = button(page, 'Réessayer');
    await delayed(page, creditsApi, { status: 500 }, async release => {
      await link(page, 'Crédits').click();
      await page.waitForURL(creditsUrl);
      const waiting = page.getByText('Chargement des crédits…', { exact: true });
      await waiting.waitFor();
      await heading.waitFor();
      release();
      await loadError.waitFor();
      await waiting.waitFor({ state: 'detached' });
      await heading.waitFor();
      await retry.waitFor();
    });
    await delayed(page, creditsApi, null, async release => {
      const before = await geometry(loadError, retry);
      await retry.click();
      const running = button(page, 'Nouvel essai…');
      await running.waitFor();
      await page.getByText('Chargement des crédits…', { exact: true }).waitFor({ state: 'hidden' });
      await unchanged('Le réessai initial des crédits', before, loadError, running);
      await expectFocus(running, 'Réessai initial des crédits en cours');
      release();
      await readLimit('Aucune');
      await limitRow.getByRole('cell').last().filter({ hasText: /^—$/ }).waitFor();
      if (await limitRow.locator('meter').count() !== 0) {
        throw Error('Un membre sans limite individuelle ne doit pas afficher de jauge.');
      }
      if (await page.getByRole('heading', { name: 'Prochain cycle' }).count() !== 0) {
        throw Error('La section Prochain cycle ne doit plus apparaître.');
      }
      await loadError.waitFor({ state: 'hidden' });
    });

    await page.setViewportSize({ width: 1366, height: 900 });
    await editLimit(page, '120');
    const [refreshBox, cancelBox, saveBox] = await Promise.all([
      button(page, 'Actualiser les limites'), button(page, 'Annuler'), save(page),
    ].map(action => action.boundingBox()));
    if (Math.abs(cancelBox.y - saveBox.y) > 1
      || Math.abs(cancelBox.y + cancelBox.height - saveBox.y - saveBox.height) > 1
      || Math.abs(refreshBox.y + refreshBox.height / 2 - cancelBox.y - cancelBox.height / 2) > 1
      || refreshBox.x + refreshBox.width >= cancelBox.x || cancelBox.x + cancelBox.width >= saveBox.x) {
      throw Error('Les actions d’édition des limites ne sont pas alignées et espacées sur une ligne.');
    }
    await save(page).click();
    const confirmation = page.getByText('Limites enregistrées', { exact: true });
    const journalShortcut = link(page, 'Voir le journal');
    await confirmation.waitFor();
    await readLimit('120');
    await journalShortcut.click();
    await page.waitForURL(journalUrl);
    const journal = grid(page, 'Journal des changements');
    const event = journal.getByRole('row').filter({
      has: page.getByRole('rowheader', { name: /^Limite individuelle modifiée(?:\s|$)/ }),
    }).first();
    await event.waitFor();
    const refresh = button(page, 'Actualiser');
    const readyRefresh = refresh.and(page.locator(':not([aria-disabled="true"])'));
    await readyRefresh.waitFor();
    async function checkRetainedRefresh(api, content, assertData, key, subject) {
      await delayed(page, api, null, async (release, attempts) => {
        const before = await geometry(content, refresh);
        await refresh.press(key);
        await pendingRefresh(refresh);
        await assertData();
        await unchanged(subject, before, content, refresh);
        await expectFocus(refresh, `${subject} : la commande en cours conserve le focus`);
        await refresh.press('Enter');
        release();
        await readyRefresh.waitFor();
        await assertData();
        if (attempts() !== 1) throw Error(`${subject} : plusieurs demandes ont été envoyées.`);
      });
    }
    await checkRetainedRefresh(`${origin}/api/admin/journal`, journal, () => event.waitFor(), 'Space',
      'Le journal pendant son actualisation');
    for (const width of [390, 1000, 1366]) {
      await page.setViewportSize({ width, height: 900 });
      await journal.getByRole('columnheader', { name: 'Adresse concernée', exact: true })
        .waitFor({ state: width === 1000 ? 'detached' : 'attached' });
      const change = event.getByRole('rowheader', { name: /^Limite individuelle modifiée(?:\s|$)/ });
      await change.waitFor();
      const cells = event.getByRole('gridcell');
      const date = await cells.first().boundingBox();
      const actor = await cells.nth(1).boundingBox();
      if (width === 390 ? actor.y < date.y + date.height - 1 : actor.x < date.x + date.width - 1) {
        throw Error(`La date et l’auteur du changement ne suivent plus la largeur disponible à ${width} px.`);
      }
      if (width === 1000) await change.getByText(email, { exact: true }).waitFor();
      else if (await cells.last().innerText() !== email) throw Error(`Adresse concernée absente à ${width} px.`);
    }
    await link(page, 'Crédits').click();
    await readLimit('120');
    await assertColumns(table, ['Membre', 'Limite', 'Consommé', 'Restant']);
    await readyRefresh.waitFor();
    await checkRetainedRefresh(creditsApi, table, () => readLimit('120'), 'Enter',
      'Les limites pendant leur actualisation');
    for (const width of [390, 1000, 1366]) {
      await page.setViewportSize({ width, height: 900 });
      // « 0 % », its sign after a no-break space: never alone on the next line, on a phone either.
      await limitRow.getByText(/\(0\u00a0%\)/).waitFor();
      await limitRow.locator('meter').waitFor({ state: width === 1000 ? 'hidden' : 'visible' });
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) {
        throw Error(`Le tableau des limites déborde de la fenêtre à ${width} px.`);
      }
    }

    const touch = await page.context().browser().newContext({
      ignoreHTTPSErrors: true, hasTouch: true, viewport: { width: 1000, height: 900 },
      storageState: await page.context().storageState(),
    });
    try {
      const target = await touch.newPage();
      await target.goto(creditsUrl);
      if (!await target.evaluate(() => matchMedia('(pointer: coarse)').matches)) throw Error('Pointeur tactile attendu.');
      const refresh = button(target, 'Actualiser');
      await squareRefresh(refresh, 44);
      await delayed(target, creditsApi, null, async release => {
        await refresh.tap();
        await pendingRefresh(refresh, 44);
        release();
        await refresh.and(target.locator(':not([aria-disabled="true"])')).waitFor();
      });
      await modify(target).tap();
      const explicitRefresh = button(target, 'Actualiser les limites');
      await squareRefresh(explicitRefresh, 44);
      await delayed(target, creditsApi, null, async release => {
        await explicitRefresh.tap();
        await pendingRefresh(explicitRefresh, 44);
        release();
        await explicitRefresh.waitFor({ state: 'detached' });
      });
    } finally {
      await touch.close();
    }

    const refreshLimits = button(page, 'Actualiser les limites');
    await editLimit(page, '130');
    await refreshLimits.press('Space');
    await readLimit('120');
    await limitInput(page).waitFor({ state: 'detached' });

    await editLimit(page, '140');
    await concurrent.goto(creditsUrl);
    await editLimit(concurrent, '125');
    await save(concurrent).click();
    await concurrent.getByText('Limites enregistrées', { exact: true }).waitFor();
    await page.bringToFront();
    let implicitWrites = 0;
    const countWrites = request => {
      if (request.url().startsWith(`${origin}/api/admin/`) && !['GET', 'HEAD'].includes(request.method())) implicitWrites++;
    };
    page.on('request', countWrites);
    try {
      await link(page, 'Journal').click();
      await page.waitForURL(journalUrl);
      await journal.waitFor();
      await delayed(page, creditsApi, null, async (release, attempts) => {
        const revalidation = page.waitForRequest(creditsApi);
        await link(page, 'Crédits').click();
        await page.waitForURL(creditsUrl);
        await revalidation;
        await limitInput(page).waitFor();
        if (await limitInput(page).inputValue() !== '140') {
          throw Error('Le brouillon n’est pas immédiatement disponible pendant la relecture.');
        }
        release();
        await limitRow.getByRole('cell').last().filter({ hasText: /^125$/ }).waitFor();
        if (attempts() !== 1 || await limitInput(page).inputValue() !== '140') {
          throw Error('Le retour et la relecture des crédits ont perdu le brouillon.');
        }
      });
      if (implicitWrites !== 0) throw Error('La navigation ou la relecture a envoyé une écriture administrative.');
    } finally {
      page.off('request', countWrites);
    }
    await save(page).click();
    const conflict = page.getByText('Une limite a été modifiée depuis l’ouverture de cette page. Actualisez les limites avant de réessayer.', { exact: true });
    await conflict.waitFor();
    const assertDraft = async () => {
      await conflict.waitFor();
      if (await limitInput(page).inputValue() !== '140') {
        throw Error('L’actualisation a remplacé un brouillon sans données confirmées.');
      }
    };
    await delayed(page, creditsApi, { status: 502 }, async (release, attempts) => {
      await refreshLimits.scrollIntoViewIfNeeded();
      const before = await geometry(refreshLimits);
      await squareRefresh(refreshLimits);
      await refreshLimits.press('Enter');
      await pendingRefresh(refreshLimits);
      await expectFocus(refreshLimits, 'L’actualisation explicite des limites en cours');
      await unchanged('L’actualisation explicite des limites', before, refreshLimits);
      await refreshLimits.press('Enter');
      if (attempts() !== 1) throw Error('Une actualisation des limites est déjà en cours.');
      await assertDraft();
      release();
      await page.getByText(refreshError, { exact: true }).waitFor();
      await assertDraft();
      await unchanged('La commande explicite après un échec', before, refreshLimits);
      await squareRefresh(retry);
      const cue = page.getByText('Échec de lecture\u00a0: réessayer sans effacer le brouillon.', { exact: true });
      const [[, explicitY,, explicitHeight], [, cueY], [, retryY]] = await geometry(refreshLimits, cue, retry);
      if (cueY < explicitY + explicitHeight || retryY < explicitY + explicitHeight) {
        throw Error('Le réessai ordinaire n’est pas séparé des actions de modification.');
      }
      if (attempts() !== 1) throw Error('Une actualisation concurrente des limites a été envoyée.');
    });
    await delayed(page, creditsApi, null, async release => {
      await refreshLimits.scrollIntoViewIfNeeded();
      const before = await geometry(refreshLimits);
      await refreshLimits.click();
      await pendingRefresh(refreshLimits);
      await unchanged('Le réessai explicite des limites', before, refreshLimits);
      await assertDraft();
      release();
      await readLimit('125');
      await limitInput(page).waitFor({ state: 'detached' });
      await conflict.waitFor({ state: 'hidden' });
    });

    // A retry of a failed background read is not a request to discard the draft.
    await editLimit(page, '130');
    await link(page, 'Journal').click();
    await delayed(page, creditsApi, { status: 502 }, async release => {
      const reading = page.waitForRequest(creditsApi);
      await link(page, 'Crédits').click();
      await reading;
      release();
      await page.getByText(refreshError, { exact: true }).waitFor();
    });
    await delayed(page, creditsApi, null, async (release, attempts) => {
      await retry.scrollIntoViewIfNeeded();
      const before = await geometry(refreshLimits, retry);
      await retry.press('Space');
      await pendingRefresh(retry);
      await expectFocus(retry, 'Réessai ordinaire des limites en cours');
      await unchanged('Les commandes de lecture pendant le réessai ordinaire', before, refreshLimits, retry);
      await retry.press('Enter');
      release();
      await page.getByText(refreshError, { exact: true }).waitFor({ state: 'hidden' });
      await save(page).and(page.locator(':enabled')).waitFor();
      if (await limitInput(page).inputValue() !== '130') {
        throw Error('Le réessai ordinaire a supprimé le brouillon.');
      }
      if (attempts() !== 1) throw Error('Le réessai ordinaire a envoyé plusieurs demandes.');
    });
    await button(page, 'Annuler').click();

    // A failed save can finish while Journal is selected; its error belongs to the retained draft.
    await editLimit(page, '130');
    await delayed(page, `${creditsApi}/limits`, { status: 409, json: { error: 'limit_changed' } }, async release => {
      const saving = page.waitForRequest(`${creditsApi}/limits`);
      await save(page).click();
      await saving;
      await link(page, 'Journal').click();
      await journal.waitFor();
      release();
      await link(page, 'Crédits').click();
      await conflict.waitFor();
      if (await limitInput(page).inputValue() !== '130') {
        throw Error('La réponse d’enregistrement hors du panneau a perdu le brouillon.');
      }
      await refreshLimits.click();
      await readLimit('125');
    });

    // Both orders of a successful PUT and a stale GET on a return to Credits.
    for (const [amount, staleFirst] of [['130', true], ['125', false]]) {
      const oldResponse = await page.request.get(creditsApi);
      if (!oldResponse.ok()) throw Error('Impossible de lire le snapshot de crédits avant l’enregistrement.');
      const oldSnapshot = await oldResponse.json();
      const staleMember = oldSnapshot.members.find(member => member.email === email);
      staleMember.consumed += 1;
      const staleRemaining = staleMember.limit === null ? '—' : String(staleMember.limit - staleMember.consumed);
      await editLimit(page, amount);
      await delayed(page, `${creditsApi}/limits`, null, async releaseSave => {
        const saving = page.waitForRequest(`${creditsApi}/limits`);
        await save(page).click();
        await saving;
        await link(page, 'Journal').click();
        await journal.waitFor();
        await delayed(page, creditsApi, { json: oldSnapshot }, async releaseRead => {
          const reading = page.waitForRequest(creditsApi);
          await link(page, 'Crédits').click();
          await reading;
          await limitInput(page).waitFor();
          if (staleFirst) {
            const response = page.waitForResponse(creditsApi);
            releaseRead();
            await response;
            // Wait until the revalidation is reflected, not merely until bytes arrived.
            await limitRow.getByRole('cell').last().filter({ hasText: new RegExp(`^${staleRemaining}$`) }).waitFor();
          }
          releaseSave();
          await limitInput(page).waitFor({ state: 'detached' });
          await readLimit(amount);
          if (!staleFirst) {
            const response = page.waitForResponse(creditsApi);
            releaseRead();
            await response;
            await modify(page).and(page.locator(':enabled')).waitFor();
            await readLimit(amount);
          }
        });
      });
    }

    // An untouched member must take its baseline from the snapshot visible at first edit.
    const otherLimit = target => target.getByRole('spinbutton', {
      name: 'Limite en crédits pour direction@example.invalid', exact: true,
    });
    await concurrent.goto(creditsUrl);
    await modify(concurrent).click();
    const previous = await otherLimit(concurrent).inputValue();
    const changed = String(Number(previous || '0') + 1);
    await editLimit(page, '130');
    await otherLimit(concurrent).fill(changed);
    await save(concurrent).click();
    await concurrent.getByText('Limites enregistrées', { exact: true }).waitFor();
    await link(page, 'Journal').click();
    await link(page, 'Crédits').click();
    await save(page).and(page.locator(':enabled')).waitFor();
    if (await otherLimit(page).inputValue() !== changed) throw Error('Le second membre n’a pas été actualisé.');
    await otherLimit(page).fill(previous);
    await save(page).click();
    await readLimit('130');
    const otherRow = table.getByRole('row').filter({
      has: page.getByRole('rowheader', { name: 'direction@example.invalid', exact: true }),
    });
    await otherRow.getByRole('cell').first().filter({ hasText: new RegExp(`^${previous || 'Aucune'}$`) }).waitFor();
    await editLimit(page, '125');
    await save(page).click();
    await readLimit('125');
    for (const [status, message] of accessErrors) {
      await editLimit(page, '130');
      await delayed(page, `${creditsApi}/limits`, { status }, async release => {
        await save(page).click();
        await button(page, 'Enregistrement…').waitFor();
        release();
        await page.getByText(message, { exact: true }).waitFor();
        await table.waitFor({ state: 'detached' });
        await limitInput(page).waitFor({ state: 'detached' });
        await link(page, 'Journal').click();
        await page.getByText(message, { exact: true }).waitFor();
        await link(page, 'Crédits').click();
        await page.getByText(message, { exact: true }).waitFor();
        await limitInput(page).waitFor({ state: 'detached' });
      });
      await page.reload();
      await page.waitForURL(creditsUrl);
      await readLimit('125');
    }
    await editLimit(page, '130');
    await lapsed(page, `${creditsApi}/limits`, () => save(page).click());
    await page.goto(creditsUrl);
    await readLimit('125');
    for (const [status, message] of accessErrors) {
      await editLimit(page, '130');
      await delayed(page, `${origin}/api/admin/journal`, { status }, async release => {
        await link(page, 'Journal').click();
        release();
        await page.getByText(message, { exact: true }).waitFor();
        await link(page, 'Crédits').click();
        await page.getByText(message, { exact: true }).waitFor();
        await limitInput(page).waitFor({ state: 'detached' });
      });
      await page.reload();
      await readLimit('125');
    }
    await editLimit(page, '131');
    await link(page, 'Espace de travail').click();
    await page.getByRole('textbox', { name: 'Votre message', exact: true }).waitFor();
    await page.goBack();
    await page.waitForURL(creditsUrl);
    await readLimit('125');
    await limitInput(page).waitFor({ state: 'detached' });

    await editLimit(page, '132');
    await page.goto(otherOrigin);
    await openAdministration(page);
    await link(page, 'Crédits').click();
    await page.getByRole('heading', { name: 'Enveloppe de crédits IA', exact: true }).waitFor();
    await limitInput(page).waitFor({ state: 'detached' });
    await page.goto(creditsUrl);
    await readLimit('125');
    await limitInput(page).waitFor({ state: 'detached' });

    // Removing an individual limit returns the member to the shared envelope.
    await editLimit(page, '');
    await save(page).click();
    await confirmation.waitFor();
    await readLimit('Aucune');
    await limitRow.getByRole('cell').last().filter({ hasText: /^—$/ }).waitFor();
    if (await limitRow.locator('meter').count() !== 0) {
      throw Error('La jauge doit disparaître après le retrait de la limite individuelle.');
    }
    await link(page, 'Utilisateurs').click();
    await page.waitForURL(administrationUrl);
  }
  const originalViewport = page.viewportSize();
  const guest = await page.context().newPage();
  const concurrent = await page.context().newPage();
  const separate = await page.context().browser().newContext({ ignoreHTTPSErrors: true });
  try {
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.goto(origin);
    await openAdministration(page);
    await page.waitForURL(`${origin}/administration`);
    const administrationUrl = page.url();
    const members = grid(page, 'Membres');
    await assertColumns(members, ['Adresse e-mail', 'Droits', 'Actions']);
    await assertNavigation(page, 'Utilisateurs');
    await page.emulateMedia({ forcedColors: 'active' });
    try {
      await assertNavigation(page, 'Utilisateurs');
      const nav = page.getByRole('navigation', { name: 'Administration' });
      const marker = item => item.evaluate(element => {
        const style = getComputedStyle(element);
        return parseFloat(style.borderBottomWidth) && style.borderBottomStyle !== 'none' ? style.borderBottomColor : '';
      });
      const current = await marker(link(nav, 'Utilisateurs'));
      if (!current || current === await marker(link(nav, 'Crédits'))) {
        throw Error('La page courante ne se distingue plus en couleurs forcées.');
      }
    } finally {
      await page.emulateMedia({ forcedColors: null });
    }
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
    await checkTabNavigation(concurrent, administrationUrl);
    await checkLoads(concurrent, administrationUrl);
    await page.bringToFront();

    const admin = page.getByRole('row').filter({ has: page.getByRole('rowheader', { name: /^direction@example\.invalid/ }) });
    const modifyAdmin = button(admin, 'Modifier les droits');
    await page.mouse.move(0, 0);
    const actionColor = control => control.evaluate(element => getComputedStyle(element).backgroundColor);
    const workspaceActionColor = await actionColor(inviteButton);
    await modifyAdmin.press('Enter');
    const onlyAdmin = dialog.getByRole('checkbox', { name: 'Administrateur', exact: true });
    if (await onlyAdmin.isEnabled() || !await onlyAdmin.isChecked()) throw Error('Le dernier administrateur n’est pas protégé.');
    const designer = dialog.getByRole('checkbox', { name: 'Designer', exact: true });
    await expectFocus(designer, 'Ouverture des droits du dernier administrateur');
    // The dialog grows as it enters (DESIGN.md): its targets are measured once every finite movement has ended.
    await page.evaluate(() => Promise.allSettled(document.getAnimations()
      .filter(animation => animation.effect?.getTiming().iterations !== Infinity).map(animation => animation.finished)));
    // The target of a checkbox is 32 px high, even when its help follows it 4 px under its label: the label reaches
    // over its text (DESIGN.md), so a press 16 px above or under its middle still lands on it.
    if (!await designer.evaluate(input => {
      const label = input.labels[0];
      const box = label.getBoundingClientRect();
      const middle = box.top + box.height / 2;
      return [middle - 15.5, middle + 15.5].every(y => label.contains(document.elementFromPoint(box.left + box.width / 2, y)));
    })) {
      throw Error('La cible de la case Designer fait moins de 32 px.');
    }
    if (await actionColor(button(dialog, 'Enregistrer')) !== workspaceActionColor) {
      throw Error('L’action principale du dialogue a perdu la couleur de l’espace.');
    }
    for (const key of ['Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab']) {
      await page.keyboard.press(key);
      if (!await dialog.evaluate(element => element.contains(document.activeElement))) {
        throw Error('Le focus clavier sort du dialogue des droits.');
      }
    }
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    await expectFocus(modifyAdmin, 'Échap après ouverture clavier des droits du membre');
    let dismissalWrites = 0;
    const countDismissalWrites = request => {
      if (request.url().startsWith(`${origin}/api/admin/`) && !['GET', 'HEAD'].includes(request.method())) dismissalWrites++;
    };
    page.on('request', countDismissalWrites);
    try {
      await modifyAdmin.press('Enter');
      await dialog.waitFor();
      // Change a draft to make accidental submission on dismissal observable.
      await setCheckbox(designer, !await designer.isChecked());
      const box = await dialog.boundingBox();
      const { width, height } = page.viewportSize();
      const outside = [[2, 2], [width - 2, 2], [2, height - 2], [width - 2, height - 2]]
        .find(([x, y]) => x < box.x || x > box.x + box.width || y < box.y || y > box.y + box.height);
      if (!outside) throw Error('Aucun point du fond hors du dialogue des droits.');
      await page.mouse.click(...outside);
      await dialog.waitFor({ state: 'hidden' });
      await expectFocus(modifyAdmin, 'Clic extérieur après ouverture des droits du membre');
      if (dismissalWrites) throw Error('La fermeture extérieure du dialogue des droits a envoyé une mutation.');
    } finally {
      page.off('request', countDismissalWrites);
    }
    const journalNav = link(page, 'Journal');
    await modifyAdmin.press('Enter');
    await dialog.waitFor();
    const settledFocus = await journalNav.evaluateHandle(control => ({
      settled: new Promise(resolve => {
        window.addEventListener('keydown', () => {
          // Move after Escape closes the overlay, but before its deferred correction.
          requestAnimationFrame(() => {
            control.focus({ preventScroll: true });
            const moved = document.activeElement === control;
            requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => {
              resolve(moved && document.activeElement === control);
            })));
          });
        }, { capture: true, once: true });
      }),
    }));
    try {
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      if (!await settledFocus.evaluate(({ settled }) => settled)) {
        throw Error('La fermeture du dialogue a repris le focus du Journal.');
      }
    } finally {
      await settledFocus.dispose();
    }
    const invite = async (recipient, close) => {
      await inviteButton.click();
      await address(dialog).fill(recipient);
      await address(dialog).press('Enter');
      return discloseLink(close);
    };
    // An address typed and not saved (#343): neither Escape nor a click beside the dialog loses it or moves the focus.
    // Written here and not taken from recette-unsaved-text.mjs: replay.sh serializes this scenario, which imports nothing.
    const keepsAddress = async (typed, checkpoint) => {
      const active = await page.evaluateHandle(() => document.activeElement);
      try {
        for (const [gesture, dismissal] of [['Échap', () => page.keyboard.press('Escape')], ['Clic à côté', () => page.mouse.click(1, 1)]]) {
          await dismissal();
          // Longer than the exit of a dialog.
          await page.waitForTimeout(600);
          if (!await dialog.isVisible()) throw Error(`${checkpoint} : ${gesture} ferme « Inviter une personne ».`);
          if (await address(dialog).inputValue() !== typed) throw Error(`${checkpoint} : ${gesture} perd l’adresse tapée.`);
          if (!await active.evaluate(element => element === document.activeElement)) throw Error(`${checkpoint} : ${gesture} déplace le focus.`);
        }
      } finally {
        await active.dispose();
      }
    };
    const invitationInput = dialog.getByRole('textbox', { name: 'Lien d’invitation', exact: true });
    const readInvitationLink = async () => {
      const value = await invitationInput.inputValue();
      const url = URL.parse(value);
      if (!url || url.origin !== origin || url.pathname !== '/invitation' || !/^#token=[\w-]{43}$/.test(url.hash)) {
        throw Error('Lien nominatif absent ou extérieur à l’espace de recette.');
      }
      return value;
    };
    const discloseLink = async (close = () => button(dialog, 'Fermer').click()) => {
      const value = await readInvitationLink();
      await close();
      await dialog.waitFor({ state: 'hidden' });
      return value;
    };
    const changeAdmin = async (address, enabled) => {
      await concurrent.goto(administrationUrl);
      const action = concurrent.getByRole('dialog');
      await button(row(concurrent, address), 'Modifier les droits').click();
      await setCheckbox(action.getByRole('checkbox', { name: 'Administrateur', exact: true }), enabled);
      await button(action, 'Enregistrer').click();
      await action.waitFor({ state: 'hidden' });
      await page.bringToFront();
    };
    const openInvitation = async (target, url) => {
      try {
        await target.goto(url);
      } catch {
        throw Error('Navigation vers l’invitation de recette impossible.');
      }
    };

    const rejectLink = async (url) => {
      await guest.goto('about:blank');
      await openInvitation(guest, url);
      await link(guest, 'Retour à la connexion').waitFor();
      if (await address(guest).count()) throw Error('Adresse divulguée par un lien invalidé.');
    };
    // Once the link is shown, the address is saved: a click beside the dialog, then Escape for the next one, close it.
    const wrongLink = await invite(typo, () => page.mouse.click(1, 1));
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
    await page.bringToFront();
    await invite(typo, () => page.keyboard.press('Escape'));
    await cancelInvitation.click();
    await delayed(page, usersApi, null, async release => {
      await button(dialog, 'Annuler l’invitation').click();
      await dialog.waitFor({ state: 'hidden' });
      await row(page, typo).waitFor();
      await journalNav.focus();
      await expectFocus(journalNav, 'Focus déplacé avant la suppression de la ligne');
      release();
      await row(page, typo).waitFor({ state: 'detached' });
      if (!await journalNav.evaluate(control => new Promise(resolve =>
        requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() =>
          resolve(document.activeElement === control)
        )))
      ))) throw Error('La suppression de l’invitation a repris le focus du Journal.');
    });
    await journalShortcut.waitFor();
    await page.clock.fastForward(16_000);
    await journalShortcut.waitFor({ state: 'hidden' });

    await page.setViewportSize({ width: 390, height: 844 });
    await assertColumns(members, ['Adresse e-mail', 'Droits', 'Actions']);
    await assertNavigation(page, 'Utilisateurs');
    await inviteButton.click();
    const input = address(dialog);
    const submit = button(dialog, 'Créer l’invitation');
    const dismiss = button(dialog, 'Annuler');
    await input.fill(email);
    await keepsAddress(email, 'Adresse tapée');
    await dismiss.click();
    await dialog.waitFor({ state: 'hidden' });
    await expectFocus(inviteButton, '« Annuler » d’une invitation commencée');
    // Opened again, the field is empty; an address typed then erased no longer holds the dialog.
    await inviteButton.click();
    if (await input.inputValue()) throw Error('« Inviter une personne » se rouvre avec l’adresse abandonnée.');
    await input.fill(email);
    await input.fill('');
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    await expectFocus(inviteButton, 'Échap une fois l’adresse effacée');
    await inviteButton.click();
    const invalidAddress = 'Saisissez une adresse e-mail valide.';
    async function checkEmailAlert(message) {
      const alert = dialog.getByRole('alert').filter({ hasText: message });
      await alert.waitFor();
      const id = await alert.getAttribute('id');
      const describedBy = (await input.getAttribute('aria-describedby'))?.split(/\s+/) ?? [];
      if (!id || !describedBy.includes(id) || await input.getAttribute('aria-invalid') !== 'true'
        || await dialog.getByRole('status').filter({ hasText: message }).count()) {
        throw Error('L’erreur d’adresse n’est pas annoncée une seule fois et associée au champ.');
      }
      return id;
    }
    await expectFocus(input, 'Ouverture du formulaire d’invitation');
    const before = await geometry(input, submit, dismiss);
    await input.fill('adresse-incomplète');
    await submit.click();
    const fieldErrorId = await checkEmailAlert(invalidAddress);
    await unchanged('La validation native de l’adresse', before, input, submit, dismiss);
    await keepsAddress('adresse-incomplète', 'Adresse refusée par la validation');
    await unchanged('Le dialogue qui refuse de se fermer', before, input, submit, dismiss);
    await input.fill(email);
    await delayed(page, invitationsApi, { status: 409, json: { error: 'invitation_pending' } }, async (release, attempts) => {
      await submit.click();
      const pendingSubmit = button(dialog, 'En cours…');
      await pendingSubmit.waitFor();
      await unchanged('La demande d’invitation en cours', before, input, pendingSubmit, dismiss);
      await page.keyboard.press('Escape');
      await expectFocus(pendingSubmit, 'Échap bloqué pendant l’envoi');
      await page.mouse.click(1, 1);
      if (!await dialog.isVisible()) throw Error('Un clic extérieur ferme le dialogue pendant l’envoi.');
      await pendingSubmit.focus();
      await page.keyboard.press('Enter');
      release();
      const duplicateEmail = 'Une invitation est déjà en attente pour cette adresse. Vous pouvez la renvoyer depuis la liste.';
      if (await checkEmailAlert(duplicateEmail) !== fieldErrorId || attempts() !== 1) {
        throw Error('Envoi dupliqué ou identifiant d’erreur instable.');
      }
      await input.press('Enter');
      await checkEmailAlert(duplicateEmail);
      if (await dialog.getByRole('alert').filter({ hasText: invalidAddress }).isVisible()
        || attempts() !== 1) throw Error('Une seconde soumission a écrasé le refus de l’adresse valide.');
      await grewUpwards('Le refus de l’adresse dans le dialogue', before, input, submit, dismiss);
      await keepsAddress(email, 'Invitation déjà en attente');
      await checkEmailAlert(duplicateEmail);
    });
    await input.fill(`${email.replace('@', '+correction@')}`);
    await delayed(page, invitationsApi, { status: 503 }, async release => {
      await submit.click();
      await button(dialog, 'En cours…').waitFor();
      release();
      await dialog.getByRole('status').getByText('L’action n’a pas été confirmée. Vérifiez la liste avant de réessayer.').waitFor();
      await grewUpwards('L’échec d’action dans le dialogue', before, input, submit, dismiss);
    });
    await input.fill(email);
    await page.bringToFront();
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
    const refreshToast = page.getByRole('alertdialog').filter({ hasText: combinedRefreshDetail });
    const original = await delayed(page, usersApi, { status: 502 }, async release => {
      await submit.click();
      release();
      const invitationLink = invitationInput;
      await expectFocus(dialog.getByRole('heading', { name: 'Invitation créée.', exact: true }), 'Remise du lien nominatif');
      const copy = button(dialog, 'Copier le lien');
      const close = button(dialog, 'Fermer');
      const linkStep = await geometry(invitationLink, copy, close);
      const invitationUrl = await readInvitationLink();
      await copy.click();
      const copyResult = dialog.getByRole('status').getByText('Copié', { exact: true });
      await copyResult.waitFor();
      if (!await dialog.isVisible()) throw Error('Copier a fermé la remise du lien.');
      if (await invitationLink.isEditable()
        || await invitationLink.inputValue() !== 'Copié'
        || await dialog.getByRole('alert').filter({ hasText: 'Copié' }).count()
        || await page.evaluate(() => navigator.clipboard.readText()) !== invitationUrl) {
        throw Error('Le lien remis n’est pas en lecture seule, correctement copié et annoncé comme confirmation.');
      }
      await unchanged('Le retour de copie', linkStep, invitationLink, copy, close);
      await invitationLink.focus();
      if (await invitationLink.inputValue() !== invitationUrl) {
        throw Error('Le focus sur le champ copiable n’a pas rétabli la valeur d’origine.');
      }
      await discloseLink();
      await expectFocus(inviteButton, 'Fermeture de la remise du lien');
      const announced = refreshToast.getByRole('alert');
      await announced.getByText('Invitation créée.', { exact: true }).waitFor();
      await announced.getByText(combinedRefreshDetail, { exact: true }).waitFor();
      await link(refreshToast, 'Voir le journal').waitFor();
      return invitationUrl;
    });
    await page.keyboard.press('F6');
    await expectFocus(page.getByRole('region', { name: 'Notifications' }), 'F6 depuis le bouton d’invitation');
    const dismissNotice = button(refreshToast, 'Fermer la notification');
    for (let i = 0; i < 8 && !await dismissNotice.evaluate(element => element === document.activeElement); i++) {
      await page.keyboard.press('Tab');
    }
    await expectFocus(dismissNotice, 'Fermeture de la notification');
    await page.keyboard.press('Enter');
    await journalShortcut.waitFor({ state: 'hidden' });
    await expectFocus(inviteButton, 'Retour du focus après fermeture de la notification');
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
    await openInvitation(guest, original);
    if (await address(guest).inputValue() !== email || await address(guest).isEditable()) {
      throw Error('L’invitation ne verrouille pas l’adresse nominative.');
    }
    const pending = row(page, email);
    await rowAction(email, 'Renvoyer').click();
    await button(dialog, 'Renvoyer').click();
    const replacement = await readInvitationLink();
    const historyMarker = 'recette-administration-pagehide';
    await invitationInput.evaluate((input, marker) => {
      const value = input.value;
      window.addEventListener('pagehide', () => {
        // The app registered first; inspect this same event before any frame or timer.
        const cleared = !document.documentElement.outerHTML.includes(value)
          && !Array.from(document.querySelectorAll('input')).some(element => element.value === value);
        sessionStorage.setItem(marker, String(cleared));
      }, { once: true });
    }, historyMarker);
    await page.goto(origin);
    await page.getByRole('textbox', { name: 'Votre message', exact: true }).waitFor();
    await page.goBack({ waitUntil: 'commit' });
    await page.waitForURL(administrationUrl);
    await pending.waitFor();
    const clearedOnPagehide = await page.evaluate(marker => {
      const result = sessionStorage.getItem(marker);
      sessionStorage.removeItem(marker);
      return result === 'true';
    }, historyMarker);
    if (!clearedOnPagehide || await dialog.count() || !await page.evaluate(value =>
      !document.documentElement.outerHTML.includes(value)
      && !Array.from(document.querySelectorAll('input')).some(element => element.value === value), replacement)) {
      throw Error('Le lien d’invitation n’a pas été effacé synchroniquement ou a reparu après le retour.');
    }
    await rejectLink(original);
    await rowAction(email, 'Renvoyer').waitFor();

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
    await openInvitation(member, replacement);
    await member.getByLabel('Choisissez un mot de passe', { exact: true }).fill(password);
    await member.locator('input[name=confirmation]').fill(password);
    const accepted = member.waitForResponse(`${origin}/api/invitations/accept`);
    await button(member, 'Créer mon accès').click();
    const acceptance = await accepted;
    if (!acceptance.ok()) throw Error(`L’acceptation de l’invitation a échoué (${acceptance.status()}).`);
    await member.waitForURL(`${origin}/connexion?invitation=acceptee`);
    await rejectLink(replacement);
    await address(member).fill(email);
    await button(member, 'Continuer').click();
    await member.getByLabel('Mot de passe', { exact: true }).fill(password);
    const signedIn = member.waitForResponse(`${origin}/api/auth/sign-in/email`);
    await button(member, 'Se connecter').click();
    const signInResponse = await signedIn;
    if (!signInResponse.ok()) throw Error(`Connexion du membre refusée (${signInResponse.status()}).`);
    await member.getByRole('textbox', { name: 'Votre message', exact: true }).waitFor();
    if (await offersAdministration(member)) throw Error('L’autorisation designer donne accès à l’administration.');
    await page.reload();
    const activated = row(page, email);
    await activated.getByText('Designer', { exact: true }).waitFor();
    await rowAction(email, 'Modifier les droits').click();
    if (!await dialog.getByRole('checkbox', { name: /^Designer/ }).isChecked()) {
      throw Error('Le droit fixé avant acceptation n’a pas été conservé.');
    }
    await setCheckbox(dialog.getByRole('checkbox', { name: 'Administrateur', exact: true }), true);
    const mutationNotice = 'Droits du membre enregistrés.';
    const oldRole = activated.getByText('Membre', { exact: true });
    await delayed(page, usersApi, { status: 502 }, async release => {
      await button(dialog, 'Enregistrer').click();
      await dialog.waitFor({ state: 'hidden' });
      await pendingRefresh(button(page, 'Actualiser'));
      await oldRole.waitFor();
      await activated.getByText('Designer', { exact: true }).waitFor();
      await page.getByText(mutationNotice, { exact: true }).waitFor();
      await journalShortcut.waitFor();
      if (new URL(await journalShortcut.getAttribute('href'), administrationUrl).href !== destination) {
        throw Error('Le lien du journal pendant l’actualisation mène ailleurs.');
      }
      await journalShortcut.focus();
      await expectFocus(journalShortcut, 'Lien du journal pendant l’actualisation');
      release();
      const announced = refreshToast.getByRole('alert');
      const title = announced.getByText(mutationNotice, { exact: true });
      const detail = announced.getByText(combinedRefreshDetail, { exact: true });
      const shortcut = link(refreshToast, 'Voir le journal');
      await title.waitFor();
      await detail.waitFor();
      const notifications = page.getByRole('region', { name: 'Notifications' });
      await notifications.getByRole('alertdialog', { name: mutationNotice, exact: true }).waitFor();
      if (await notifications.getByRole('alertdialog').count() !== 1) {
        throw Error('L’actualisation a laissé plusieurs notifications pour la même action.');
      }
      await oldRole.waitFor();
      const closeNotice = button(refreshToast, 'Fermer la notification');
      await title.hover();
      const boxes = await geometry(title, detail, shortcut, closeNotice);
      const viewportWidth = page.viewportSize().width;
      if (boxes.some(([x, , width]) => x < 0 || x + width > viewportWidth + 1)
        || boxes.slice(2).some(([, , width, height]) => width < 32 || height < 32)
        || !await detail.evaluate(element => element.scrollWidth <= element.clientWidth + 1)) {
        throw Error('La notification, son lien ou sa cible de fermeture ne tiennent pas sur mobile.');
      }
      await shortcut.press('Enter');
      await page.waitForURL(destination);
    });
    await link(page, 'Utilisateurs').click();
    await page.waitForURL(administrationUrl);
    await activated.getByText('Administrateur', { exact: true }).waitFor();
    await member.reload();
    await openAdministration(member);
    await member.waitForURL(administrationUrl);

    await rowAction(email, 'Modifier les droits').click();
    await changeAdmin(email, false);
    await setCheckbox(dialog.getByRole('checkbox', { name: 'Designer', exact: true }), false);
    await delayed(page, usersApi, { status: 403 }, async release => {
      await button(dialog, 'Enregistrer').click();
      await dialog.waitFor({ state: 'hidden' });
      await pendingRefresh(button(page, 'Actualiser'));
      await activated.getByText('Designer', { exact: true }).waitFor();
      await page.getByText(mutationNotice, { exact: true }).waitFor();
      release();
      await page.getByText('Vous n’avez plus accès à l’administration.', { exact: true }).waitFor();
      await members.waitFor({ state: 'detached' });
      await journalShortcut.waitFor({ state: 'hidden' });
      await page.getByText(mutationNotice, { exact: true }).waitFor({ state: 'hidden' });
    });
    await page.reload();
    await activated.getByText('Membre', { exact: true }).waitFor();
    await activated.getByText('Designer', { exact: true }).waitFor({ state: 'detached' });
    await member.reload();
    await member.waitForURL(`${origin}/`);
    if (await offersAdministration(member)) throw Error('Le retrait du rôle laisse l’accès administratif ouvert.');

    await checkCredits(administrationUrl);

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
    await openAdministration(page);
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
