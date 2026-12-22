import type { BrandLogo, BrandingUpdate, StoredLogo } from '@gaia/provisioning';
import type { LogoCorrection, LogoMediaType } from '@gaia/provisioning/logo';
import { readLogoFile } from '@gaia/provisioning/logo-file';
import { type Kysely, type Transaction, sql } from 'kysely';
import type { TenantDatabase } from './store.js';

// The logo of the espace (#232) and its logo for a light background (#234), kept in its own database: they enter
// its backups with the rest (#32). Each is served at an address of its own, with the hash of its content in
// the address and as its ETag. The logo also keeps what Gaia does with it when it is too clear (#233), as the
// console measured it; the file itself is never changed, but for an SVG cleaned on arrival.
export type LogoVariant = 'logo' | 'light-logo';

export type BrandLogoTables = {
  gaia_brand_logo: {
    variant: LogoVariant;
    name: string;
    media_type: LogoMediaType;
    content: Uint8Array;
    sha256: string;
    correction: LogoCorrection;
    display_color: string | null;
  };
};

export async function migrateBrandLogos(transaction: Transaction<TenantDatabase>) {
  const installed = await sql`insert into gaia_schema_feature_migration (name)
    values ('brand-logos') on conflict do nothing returning name`.execute(transaction);
  if (!installed.rows.length) return;
  // The address of a logo, set by hand, is gone: an espace now holds its logo files.
  await sql`alter table gaia_workspace drop column if exists logo_url`.execute(transaction);
  await sql`create table gaia_brand_logo (
    variant text primary key check (variant in ('logo', 'light-logo')),
    name text not null check (char_length(name) between 1 and 255),
    media_type text not null check (media_type in ('image/svg+xml', 'image/png')),
    content bytea not null check (octet_length(content) between 1 and 1048576),
    sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
    correction text not null default 'none' check (correction in ('none', 'darken', 'primary', 'plate', 'partly-white', 'own-background')),
    display_color text check (display_color ~ '^#[0-9A-F]{6}$'),
    check ((correction = 'darken') = (display_color is not null)),
    check (variant = 'logo' or correction = 'none')
  )`.execute(transaction);
}

// Whether the name shows under the logo (#235): an espace installed before shows its logo alone.
export async function migrateBrandShowName(transaction: Transaction<TenantDatabase>) {
  const installed = await sql`insert into gaia_schema_feature_migration (name)
    values ('brand-show-name') on conflict do nothing returning name`.execute(transaction);
  if (!installed.rows.length) return;
  await sql`alter table gaia_workspace add column if not exists show_name boolean not null default false`.execute(transaction);
}

// The address of a logo: the hash in it changes with the file, so that a browser may keep it for good.
export const logoAddress = (variant: LogoVariant, sha256: string) => `/api/branding/${variant}?v=${sha256.slice(0, 16)}`;

/** The logos the espace holds, as the console and the application read them with the apparence. */
export async function brandLogos(executor: Kysely<TenantDatabase>): Promise<{ logo: BrandLogo | null; lightLogo: StoredLogo | null }> {
  const rows = await executor.selectFrom('gaia_brand_logo')
    .select(['variant', 'name', 'media_type', 'sha256', 'correction', 'display_color', sql<number>`octet_length(content)`.as('size')])
    .execute();
  const stored = (variant: LogoVariant) => {
    const row = rows.find((candidate) => candidate.variant === variant);
    return row && { row, file: { url: logoAddress(variant, row.sha256), name: row.name, type: row.media_type, size: Number(row.size), sha256: row.sha256 } };
  };
  const logo = stored('logo');
  const lightLogo = stored('light-logo');
  return {
    logo: logo ? {
      ...logo.file, correction: logo.row.correction, ...(logo.row.display_color ? { displayColor: logo.row.display_color } : {}),
    } : null,
    lightLogo: lightLogo?.file ?? null,
  };
}

/** The file of a logo, to serve it. */
export function brandLogoFile(database: Kysely<TenantDatabase>, variant: LogoVariant) {
  return database.selectFrom('gaia_brand_logo').select(['media_type', 'content', 'sha256'])
    .where('variant', '=', variant).executeTakeFirst();
}

type LogoChange = BrandingUpdate['logo'] | BrandingUpdate['lightLogo'];
type PreparedLogo = null | { keep: string } | {
  name: string; type: LogoMediaType; content: Uint8Array; sha256: string; correction: LogoCorrection; displayColor: string | null;
};

/**
 * A change of logo the console sent, read before any write: a new file is checked by its first bytes and its
 * size, and an SVG cleaned, as the console did. 'invalid' when the file is refused.
 */
export async function prepareLogoChange(change: LogoChange): Promise<PreparedLogo | 'invalid'> {
  if (change === null || 'keep' in change) return change;
  const file = await readLogoFile(Buffer.from(change.content, 'base64'));
  if ('error' in file) return 'invalid';
  const reading = 'correction' in change ? change : undefined;
  return {
    name: change.name, type: file.type, content: file.content, sha256: file.sha256,
    correction: reading?.correction ?? 'none', displayColor: reading?.displayColor?.toUpperCase() ?? null,
  };
}

/**
 * Applies a prepared change of logo inside the transaction that changes the apparence. 'conflict' when the logo
 * to keep is no longer the one the espace holds.
 */
export async function applyLogoChange(transaction: Transaction<TenantDatabase>, variant: LogoVariant, change: PreparedLogo) {
  if (change !== null && 'keep' in change) {
    const current = await transaction.selectFrom('gaia_brand_logo').select('sha256')
      .where('variant', '=', variant).executeTakeFirst();
    return current?.sha256 === change.keep ? undefined : 'conflict' as const;
  }
  if (change === null) {
    await transaction.deleteFrom('gaia_brand_logo').where('variant', '=', variant).execute();
    return;
  }
  const values = {
    name: change.name, media_type: change.type, content: change.content, sha256: change.sha256,
    correction: change.correction, display_color: change.displayColor,
  };
  await transaction.insertInto('gaia_brand_logo').values({ variant, ...values })
    .onConflict((conflict) => conflict.column('variant').doUpdateSet(values)).execute();
}
