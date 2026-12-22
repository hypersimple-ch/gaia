// The logo of an espace (#232) and its logo for a light background (#234): the console sends the files with the
// apparence, over the administration channel; the espace keeps them in its own database, with their type, their
// hash and what Gaia does with a logo too clear (#233), and serves each at an address of its own, which nothing
// in the file can run from. Whether the name shows under the logo (#235) goes with them. Every logo here is
// fictitious.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import { tenantApp } from '../dist/app.js';
import { migrate } from '../dist/migrate.js';

const secret = 'logo-regression-auth-secret-shared-deliberately';
const provisionSecret = 'logo-regression-provision-secret';
const authorization = `Bearer ${provisionSecret}`;
const origin = 'https://logo.test';

const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40"><rect width="120" height="40" fill="#263E6C"/></svg>';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const base64 = (content) => Buffer.from(content).toString('base64');
const sha256 = (content) => createHash('sha256').update(content).digest('hex');

async function espace(t, { provisioned = true, before } = {}) {
  assert.ok(process.env.TEST_DATABASE_URL, 'Set TEST_DATABASE_URL to a disposable PostgreSQL server/role with CREATEDB');
  const admin = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL });
  const name = `gaia_test_${randomUUID().replaceAll('-', '')}`;
  await admin.query(`CREATE DATABASE ${name}`);
  const url = new URL(process.env.TEST_DATABASE_URL);
  url.pathname = `/${name}`;
  const db = new Kysely({ dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString: url.href }) }) });
  t.after(async () => {
    await db.destroy();
    await admin.query(`DROP DATABASE ${name}`);
    await admin.end();
  });
  if (before) await before(db);
  await migrate(db, origin, secret);
  const app = tenantApp(db, origin, secret, provisionSecret);
  const request = (path, { headers = {}, body, method = body === undefined ? 'GET' : 'POST' } = {}) => app.request(`${origin}${path}`, {
    method,
    headers: { ...headers, ...(body !== undefined && { 'content-type': 'application/json' }) },
    ...(body !== undefined && { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  });
  if (provisioned) {
    const provision = await request('/api/provision', { headers: { authorization }, body: { name: 'Alpine', color: '#315c49', email: 'ada@example.test' } });
    assert.equal(provision.status, 200);
  }
  return { db, request };
}

const branding = async ({ request }) => (await request('/api/branding')).json();
const update = ({ request }, body, headers = { authorization }) => request('/api/branding', { method: 'PATCH', headers, body });
const apparence = (changes) => ({ name: 'Alpine', color: '#315c49', showName: false, logo: null, lightLogo: null, ...changes });

test('the logo sent with the apparence is kept with its type, its hash and its correction, and served at its own address', async t => {
  const space = await espace(t);
  const sent = await update(space, apparence({
    logo: { name: 'alpine.svg', content: base64(svg), correction: 'darken', displayColor: '#e5a42c' },
    lightLogo: { name: 'alpine-fond-clair.png', content: base64(png) },
  }));
  assert.equal(sent.status, 200);
  const logo = { url: `/api/branding/logo?v=${sha256(svg).slice(0, 16)}`, name: 'alpine.svg', type: 'image/svg+xml',
    size: Buffer.byteLength(svg), sha256: sha256(svg), correction: 'darken', displayColor: '#E5A42C' };
  const lightLogo = { url: `/api/branding/light-logo?v=${sha256(png).slice(0, 16)}`, name: 'alpine-fond-clair.png',
    type: 'image/png', size: png.length, sha256: sha256(png) };
  assert.deepEqual(await sent.json(), apparence({ color: '#315c49', logo, lightLogo }));
  assert.deepEqual(await branding(space), apparence({ logo, lightLogo }));

  // Each file at its address: its type, its hash as ETag, a sandbox, and kept for good under the hash it names.
  for (const [stored, content] of [[logo, svg], [lightLogo, png]]) {
    const served = await space.request(stored.url);
    assert.equal(served.status, 200);
    assert.deepEqual(Buffer.from(await served.arrayBuffer()), Buffer.from(content));
    assert.equal(served.headers.get('content-type'), stored.type);
    assert.equal(served.headers.get('etag'), `"${stored.sha256}"`);
    assert.equal(served.headers.get('content-security-policy'), "default-src 'none'; sandbox");
    assert.equal(served.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(served.headers.get('cache-control'), 'public, max-age=31536000, immutable');
    // Asked again with its ETag: not sent twice.
    const again = await space.request(stored.url, { headers: { 'if-none-match': `"${stored.sha256}"` } });
    assert.equal(again.status, 304);
    assert.equal(again.headers.get('etag'), `"${stored.sha256}"`);
    assert.equal(await again.text(), '');
    // Under another hash, or none, the browser asks again each time.
    const bare = await space.request(stored.url.replace(/\?.*$/, ''));
    assert.equal(bare.status, 200);
    assert.equal(bare.headers.get('cache-control'), 'no-cache');
  }
});

test('a logo shown as it is keeps its reading: a white part without a background, or too clear on a background of its own', async t => {
  const space = await espace(t);
  for (const correction of ['partly-white', 'own-background']) {
    const sent = await update(space, apparence({ logo: { name: 'alpine.svg', content: base64(svg), correction } }));
    assert.equal(sent.status, 200, correction);
    assert.equal((await branding(space)).logo.correction, correction);
  }
  // A reading the espace does not know is malformed: the logo and its reading stay.
  assert.equal((await update(space, apparence({ logo: { name: 'alpine.svg', content: base64(svg), correction: 'whitened' } }))).status, 400);
  assert.equal((await branding(space)).logo.correction, 'own-background');
});

test('a logo kept by its hash stays, a logo removed is no longer served, and a logo changed meanwhile is not kept unknowingly', async t => {
  const space = await espace(t);
  assert.equal((await update(space, apparence({ logo: { name: 'alpine.svg', content: base64(svg), correction: 'none' } }))).status, 200);
  const { logo } = await branding(space);

  // The name and the colour change; the logo is kept by its hash.
  const renamed = await update(space, apparence({ name: 'Alpine SA', logo: { keep: logo.sha256 } }));
  assert.equal(renamed.status, 200);
  assert.deepEqual(await branding(space), apparence({ name: 'Alpine SA', logo }));

  // A logo to keep that is not the one the espace holds: nothing changes.
  const stale = await update(space, apparence({ name: 'Alpine Group', logo: { keep: sha256('autre') } }));
  assert.equal(stale.status, 409);
  assert.deepEqual(await stale.json(), { error: 'branding_conflict' });
  assert.deepEqual(await branding(space), apparence({ name: 'Alpine SA', logo }));

  // Removed: back to the name alone, and its address answers 404.
  assert.equal((await update(space, apparence({ name: 'Alpine SA' }))).status, 200);
  assert.deepEqual(await branding(space), apparence({ name: 'Alpine SA' }));
  const gone = await space.request(logo.url);
  assert.equal(gone.status, 404);
  assert.equal(gone.headers.get('cache-control'), 'no-store');
});

test('the espace refuses a file that is neither SVG nor PNG by its first bytes, or of more than 1 Mo, and keeps the previous logo', async t => {
  const space = await espace(t);
  assert.equal((await update(space, apparence({ logo: { name: 'alpine.svg', content: base64(svg), correction: 'none' } }))).status, 200);
  const before = await branding(space);
  const webp = Buffer.from([0x52, 0x49, 0x46, 0x46, 1, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
  const tooLarge = Buffer.alloc(1024 * 1024 + 1);
  png.copy(tooLarge);
  for (const content of [webp, Buffer.from('<html><body>logo</body></html>'), tooLarge]) {
    for (const change of [{ logo: { name: 'logo.png', content: base64(content), correction: 'none' } }, { lightLogo: { name: 'logo.png', content: base64(content) } }]) {
      const refused = await update(space, apparence({ name: 'Autre', ...change }));
      assert.equal(refused.status, 400);
      assert.deepEqual(await branding(space), before);
    }
  }
  // A file of 1 Mo exactly is accepted.
  const limit = Buffer.alloc(1024 * 1024);
  png.copy(limit);
  assert.equal((await update(space, apparence({ lightLogo: { name: 'grand.png', content: base64(limit) } }))).status, 200);
});

test('an SVG comes out cleaned: nothing in it can run, and its hash is that of the cleaned file', async t => {
  const space = await espace(t);
  const unsafe = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" onload="alert(1)"><script>alert(1)</script>
<a href="javascript:alert(1)"><rect width="10" height="10" fill="#263E6C"/></a></svg>`;
  for (const variant of ['logo', 'lightLogo']) {
    const file = variant === 'logo' ? { name: 'piege.svg', content: base64(unsafe), correction: 'none' } : { name: 'piege.svg', content: base64(unsafe) };
    assert.equal((await update(space, apparence({ [variant]: file }))).status, 200);
    const stored = (await branding(space))[variant];
    const served = await space.request(stored.url);
    const cleaned = Buffer.from(await served.arrayBuffer());
    for (const removed of ['script', 'onload', 'javascript:']) assert.ok(!cleaned.toString().includes(removed), `« ${removed} » retiré`);
    assert.ok(cleaned.toString().includes('fill="#263E6C"'));
    assert.equal(stored.sha256, sha256(cleaned));
    assert.equal(stored.size, cleaned.length);
  }
});

test('only the administration channel changes the logo, and only once the espace is provisioned', async t => {
  const space = await espace(t, { provisioned: false });
  const change = apparence({ logo: { name: 'alpine.svg', content: base64(svg), correction: 'none' } });
  assert.equal((await update(space, change)).status, 409);
  assert.deepEqual(await branding(space), { name: 'Gaia', color: '#263E6C', showName: false, logo: null, lightLogo: null });
  const provisioned = await espace(t);
  assert.equal((await update(provisioned, change, { authorization: 'Bearer incorrect' })).status, 401);
  assert.equal((await update(provisioned, change, {})).status, 401);
  // A logo without its correction, a darkened one without its colour, or the old address, are malformed.
  for (const malformed of [
    { logo: { name: 'alpine.svg', content: base64(svg) } },
    { logo: { name: 'alpine.svg', content: base64(svg), correction: 'darken' } },
    { logo: { name: 'alpine.svg', content: base64(svg), correction: 'none', displayColor: '#E5A42C' } },
    { logoUrl: '/gaia.svg' },
  ]) {
    assert.equal((await update(provisioned, apparence(malformed))).status, 400);
  }
  assert.equal((await provisioned.request('/api/branding/logo')).status, 404);
});

test('an espace installed with the address of a logo migrates without a manual step, and drops that address', async t => {
  const space = await espace(t, {
    async before(db) {
      // The schema as the previous release left it, with an espace provisioned and the address of its logo.
      await migrate(db, origin, secret);
      await sql`drop table gaia_brand_logo`.execute(db);
      await sql`delete from gaia_schema_feature_migration where name = 'brand-logos'`.execute(db);
      await sql`alter table gaia_workspace add column logo_url text not null default ''`.execute(db);
    },
    provisioned: false,
  });
  const columns = await sql`select column_name from information_schema.columns where table_name = 'gaia_workspace'`.execute(space.db);
  assert.ok(!columns.rows.some(({ column_name }) => column_name === 'logo_url'));
  assert.deepEqual(await branding(space), { name: 'Gaia', color: '#263E6C', showName: false, logo: null, lightLogo: null });
});

test('the name shown under the logo goes with the apparence, from the provisioning on, and comes back to the application', async t => {
  // Chosen with the initial apparence of the espace.
  const space = await espace(t, { provisioned: false });
  const provision = await space.request('/api/provision', { headers: { authorization },
    body: { name: 'Alpine', color: '#315c49', showName: true, email: 'ada@example.test' } });
  assert.equal(provision.status, 200);
  assert.deepEqual(await branding(space), apparence({ showName: true }));

  // Changed with the apparence, the logo kept: what the espace answers is what the application reads.
  assert.equal((await update(space, apparence({ showName: true, logo: { name: 'alpine.svg', content: base64(svg), correction: 'none' } }))).status, 200);
  const { logo } = await branding(space);
  const unchecked = await update(space, apparence({ showName: false, logo: { keep: logo.sha256 } }));
  assert.equal(unchecked.status, 200);
  assert.deepEqual(await unchecked.json(), apparence({ showName: false, logo }));
  assert.deepEqual(await branding(space), apparence({ showName: false, logo }));

  // An apparence sent without it leaves the name to the logo; anything but a yes or a no is refused.
  assert.equal((await update(space, { name: 'Alpine', color: '#315c49', logo: { keep: logo.sha256 }, lightLogo: null })).status, 200);
  assert.equal((await branding(space)).showName, false);
  assert.equal((await update(space, apparence({ showName: 'oui', logo: { keep: logo.sha256 } }))).status, 400);

  // Provisioned without it, an espace shows its logo alone.
  const plain = await espace(t);
  assert.equal((await branding(plain)).showName, false);
});
