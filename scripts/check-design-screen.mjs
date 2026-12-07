// Rendered design check: reports the elements of the application's screens that drift from their component
// entries in DESIGN.md. It starts the application in one disposable espace d'entreprise (Docker is needed).
// It saves a screenshot of every screen it renders, in captures/design-ecran/.
// Usage: pnpm check:design:screen [--strict]
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DesignError, readHeader } from './check-design/design.mjs';
import { componentsOf, inspectPage } from './check-design/page.mjs';
import { readOptions, report, stop } from './check-design/report.mjs';
import { withDisposableTenant } from './disposable-tenant.mjs';
import { launchPreviewBrowser } from './preview-browser.mjs';

const name = 'Vérification du design à l’écran';

// Gaia's own apparence de l'espace: nuit, no logo.
const gaiaParDefaut = { nom: 'Gaia par défaut', entreprise: 'Gaia', couleurPrimaire: '#263E6C', logo: '' };

// The screenshots of the last run, one per screen, state, apparence and width. CI uploads this directory.
const captures = fileURLToPath(new URL('../captures/design-ecran/', import.meta.url));

// A file name that reads as screen, state, apparence and width, without accents, spaces or punctuation.
const slug = (text) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const captureOf = (screen, apparence, viewport) =>
  join(captures, `${[screen.nom, screen.etat, apparence.nom].map(slug).join('_')}_${viewport.width}px.png`);

// A phone and a laptop.
const viewports = [{ width: 390, height: 844 }, { width: 1366, height: 768 }];

// The screens the check opens, each in one state, with what shows that the state is reached.
const screens = [
  {
    nom: 'connexion',
    etat: 'repos',
    path: '/connexion',
    async reached(page) {
      await page.getByRole('heading', { name: 'Connexion', exact: true }).waitFor();
      await page.getByRole('button', { name: 'Continuer' }).waitFor();
    },
  },
];

// Gives the disposable espace d'entreprise its apparence, through the provisioning interface of the espace:
// a fresh espace has no couleur primaire of its own yet.
async function setApparence(page, { origin, provisionSecret }, apparence) {
  if (!(await page.goto(`${origin}/connexion`))?.ok()) throw Error('l’application ne répond pas.');
  const status = await page.evaluate(async ({ body, authorization }) => {
    const response = await fetch('/api/provision', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30_000),
      headers: { 'Content-Type': 'application/json', Authorization: authorization },
      body: JSON.stringify(body),
    });
    return response.status;
  }, {
    body: { name: apparence.entreprise, logoUrl: apparence.logo, color: apparence.couleurPrimaire, email: 'admin@example.test' },
    authorization: `Bearer ${provisionSecret}`,
  });
  if (status !== 200) throw Error(`l’apparence « ${apparence.nom} » n’a pas pu être réglée (/api/provision : HTTP ${status}).`);
}

// Opens a screen in its state at one width, and returns its findings. A screen that cannot be reached, or
// that does not show the apparence, is an error: it must never pass as « no finding ».
async function inspectScreen(browser, { origin }, header, screen, apparence, viewport) {
  const context = await browser.newContext({ viewport });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(30_000);
    const response = await page.goto(`${origin}${screen.path}`);
    if (!response?.ok()) throw Error(`l’écran ne répond pas (HTTP ${response?.status() ?? 'inconnu'}).`);
    // The whole page, as it is inspected or as it stands when it fails, so that it shows what went wrong.
    const capture = () => page.screenshot({ path: captureOf(screen, apparence, viewport), fullPage: true });
    try { await screen.reached(page); }
    catch (error) {
      // A page that cannot even be captured must not hide why the state was not reached.
      await capture().catch(() => {});
      throw Error(`l’état « ${screen.etat} » n’a pas été atteint : ${error.message.split('\n')[0]}`);
    }
    // The theme of the espace reaches the page as the accent property (packages/ui/src/theme.ts).
    const accent = await page.evaluate(async () => {
      await document.fonts.ready;
      return getComputedStyle(document.querySelector('.gaia-screen') ?? document.body).getPropertyValue('--gaia-accent').trim();
    });
    // Fonts loaded, before the apparence can fail the screen.
    await capture();
    if (accent.toLowerCase() !== apparence.couleurPrimaire.toLowerCase()) {
      throw Error(`l’écran n’affiche pas l’apparence « ${apparence.nom} » (couleur primaire « ${accent || 'absente'} », attendu « ${apparence.couleurPrimaire} »).`);
    }
    const findings = await inspectPage(page, header, apparence);
    return findings.map(({ component, rule, message }) => ({
      where: `${screen.nom} (${screen.etat}, ${apparence.nom}, ${viewport.width} px) ${component}`, rule, message,
    }));
  } finally {
    await context.close();
  }
}

const { strict, operands } = readOptions(name, 'pnpm check:design:screen [--strict]');
if (operands.length) stop(name, `argument inattendu ${operands.join(', ')}. Usage : pnpm check:design:screen [--strict]`);

// An unreadable design stops the check before anything is started.
let header;
try {
  header = readHeader(fileURLToPath(new URL('../', import.meta.url)));
  componentsOf(header);
} catch (error) { if (error instanceof DesignError) stop(name, error.message); throw error; }

// Screenshots of an earlier run would pass for this one's.
rmSync(captures, { recursive: true, force: true });
mkdirSync(captures, { recursive: true });

let findings;
try {
  findings = await withDisposableTenant(async (tenant) => {
    tenant.stage('navigateur');
    const browser = await launchPreviewBrowser({ args: tenant.browserArgs, signal: tenant.signal });
    tenant.onCleanup('navigateur', () => browser.close());
    tenant.stage(`apparence ${gaiaParDefaut.nom}`);
    const context = await browser.newContext();
    try { await setApparence(await context.newPage(), tenant, gaiaParDefaut); }
    finally { await context.close(); }
    const found = [];
    for (const screen of screens) {
      for (const viewport of viewports) {
        // An interruption stops the check here, instead of opening the screens that remain.
        tenant.signal.throwIfAborted();
        tenant.stage(`écran ${screen.nom}, ${screen.etat}, ${gaiaParDefaut.nom}, ${viewport.width} px`);
        found.push(...await inspectScreen(browser, tenant, header, screen, gaiaParDefaut, viewport));
      }
    }
    return found;
  });
} catch (error) {
  // Nothing was started: Docker is missing, or is not local.
  console.error(`${name} impossible : l’espace jetable n’a pas pu démarrer (${error.message}). Docker est nécessaire, comme pour les aperçus isolés.`);
  process.exitCode = 1;
}
// After a failure or an interruption, the exit status is already set and nothing is reported.
if (findings) report(name, findings, { strict, title: 'Design à l’écran' });
const saved = readdirSync(captures).length;
if (saved) console.log(`Captures d’écran (${saved}) : ${captures}`);
