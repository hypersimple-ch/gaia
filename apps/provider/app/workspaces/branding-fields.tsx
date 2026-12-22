'use client';

import type { Branding } from '@gaia/provisioning';
import { gaiaNavy } from '@gaia/provisioning/appearance';
import { logoFormatMessage, logoMediaType, logoReading, logoSizeLimit, logoSizeMessage, type LogoReading } from '@gaia/provisioning/logo';
import { GaiaCheckbox, GaiaColorField, GaiaLogoField, logoTheme, type GaiaBrandingPreviewValue, type GaiaLogoFile } from '@gaia/ui';
import { useRef, useState } from 'react';

// The fields of an apparence that the page Apparence and « Nouvel espace » share (#237): the logos, the name under
// the logo, and the couleur primaire. Each page keeps its own name field, its own buttons and its own way of
// saving; this module holds what the fields show and what they send, and the preview of all of it.

// A logo as the page holds it until the apparence is saved (#232): none, the one the espace holds (by its
// hash), or a file chosen and kept by the console (by its id). A logo also carries what Gaia does with it
// when it is too clear (#233, #353), measured here as soon as the file is chosen.
export type LogoChoice =
  | { kind: 'none' }
  | { kind: 'kept'; file: GaiaLogoFile; sha256: string; reading: LogoReading }
  | { kind: 'uploaded'; file: GaiaLogoFile; id: string; reading: LogoReading };
export type LogoSlot = { choice: LogoChoice; uploading?: string; error?: string };
export type LogoKey = 'logo' | 'lightLogo';
export type Logos = Record<LogoKey, LogoSlot>;

/** What the fields hold, saved or not. */
export type BrandingDraftValues = { color: string; showName: boolean; logos: Logos };

const uploadError = 'Envoi du fichier impossible. Réessayez dans quelques instants.';
const sessionError = 'La session n’est plus valide. Retournez à la console avant de réessayer.';
const noCorrection: LogoReading = { correction: 'none' };
const hexColor = /^#[0-9a-f]{6}$/i;

export const noLogos: Logos = { logo: { choice: { kind: 'none' } }, lightLogo: { choice: { kind: 'none' } } };

/** The fields of an espace that has no apparence yet: Gaia's colour, no logo, the logo alone. */
export const newBranding: BrandingDraftValues = { color: gaiaNavy, showName: false, logos: noLogos };

// The logos the espace holds, as the page shows them: their thumbnails come through the console, whose pages
// show only images of their own origin.
function savedLogos(logosAction: string, branding: Branding): Logos {
  const kept = (variant: 'logo' | 'light-logo', logo: Branding['lightLogo'], reading: LogoReading): LogoSlot => ({
    choice: logo ? {
      kind: 'kept', sha256: logo.sha256, reading,
      file: { src: `${logosAction}/${variant}?v=${logo.sha256.slice(0, 16)}`, name: logo.name, type: logo.type, size: logo.size },
    } : { kind: 'none' },
  });
  const { logo } = branding;
  const reading: LogoReading = logo?.correction === 'darken' && logo.displayColor
    ? { correction: 'darken', displayColor: logo.displayColor }
    : { correction: logo?.correction === 'darken' ? 'none' : logo?.correction ?? 'none' } as LogoReading;
  return { logo: kept('logo', logo, reading), lightLogo: kept('light-logo', branding.lightLogo, noCorrection) };
}

/** The fields of a saved apparence. */
export function savedBranding(logosAction: string, branding: Branding): BrandingDraftValues {
  return { color: branding.color, showName: branding.showName, logos: savedLogos(logosAction, branding) };
}

// What the field sends for a logo: none, the one to keep, or the file chosen.
function logoValue(choice: LogoChoice) {
  return choice.kind === 'none' ? '' : choice.kind === 'kept' ? `keep:${choice.sha256}` : `upload:${choice.id}`;
}

const sameLogo = (choice: LogoChoice, saved: LogoChoice) => logoValue(choice) === logoValue(saved);

/** Whether the fields differ from a saved apparence. */
export function changedFrom(values: BrandingDraftValues, saved: BrandingDraftValues) {
  return values.color.toLowerCase() !== saved.color.toLowerCase() || values.showName !== saved.showName
    || !sameLogo(values.logos.logo.choice, saved.logos.logo.choice) || !sameLogo(values.logos.lightLogo.choice, saved.logos.lightLogo.choice);
}

/** What a form sends for these fields, with its name: the box only when ticked, the logos as logoValue says. */
export function brandingFormValues(values: BrandingDraftValues) {
  const { logo, lightLogo } = values.logos;
  const reading = logo.choice.kind === 'uploaded' ? logo.choice.reading : undefined;
  return {
    color: values.color,
    ...(values.showName && { showName: 'on' }),
    logo: logoValue(logo.choice), lightLogo: logoValue(lightLogo.choice),
    ...(reading && { logoCorrection: reading.correction }),
    ...(reading?.correction === 'darken' && { logoDisplayColor: reading.displayColor }),
  };
}

/**
 * The apparence the preview shows (#236): the one of the fields as they are, saved or not. A colour still being
 * written shows the last one the preview could show.
 */
export function previewOf(name: string, values: BrandingDraftValues, shownColor: string): GaiaBrandingPreviewValue {
  const { logo, lightLogo } = values.logos;
  return {
    name: name.trim() || name,
    color: hexColor.test(values.color) ? values.color.toLowerCase() : shownColor,
    showName: values.showName,
    logo: logo.choice.kind === 'none' ? null : {
      url: logo.choice.file.src, correction: logo.choice.reading.correction,
      displayColor: logo.choice.reading.correction === 'darken' ? logo.choice.reading.displayColor : undefined,
    },
    lightLogo: lightLogo.choice.kind === 'none' ? null : { url: lightLogo.choice.file.src },
  };
}

// The logo drawn in a small image nobody sees, the size it has in the application, then measured (#233).
async function measureLogo(src: string): Promise<LogoReading> {
  const image = new Image();
  image.src = src;
  await image.decode();
  const ratio = (image.naturalWidth || 300) / (image.naturalHeight || 150);
  const height = 132;
  const width = Math.max(1, Math.min(600, Math.round(height * ratio)));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Mesure impossible.');
  context.drawImage(image, 0, 0, width, height);
  return logoReading(context.getImageData(0, 0, width, height));
}

// What Gaia does with a logo too clear for the light backgrounds of the application, said under it (#233), and
// the part of a logo that will not show (#353); nothing for a logo that reads as it is, nor for one kept on a
// background of its own.
function logoAnalysis(reading: LogoReading) {
  switch (reading.correction) {
    case 'none': case 'own-background': return null;
    case 'primary': return 'Ce logo est blanc ou gris clair\u00a0: il ne se verrait pas sur les fonds clairs. Comme il n’a qu’une couleur, Gaia l’affiche à la couleur des actions.';
    case 'darken': return <>Un peu trop clair pour nos fonds&nbsp;: Gaia l’affiche un peu plus soutenu, en{' '}
      <span className="gaia-logo-swatch" style={logoTheme(reading.displayColor)} aria-hidden="true" />{reading.displayColor}.</>;
    case 'plate': return 'Ce logo est trop clair pour les fonds clairs\u00a0: Gaia le pose sur une plaque blanche.';
    case 'partly-white': return 'Une partie de ce logo est blanche et ne se verra pas. Ajoutez la version du logo avec son propre fond.';
  }
}

/**
 * The fields of an apparence while they are edited. `logosAction` is where a chosen file goes (POST), and where its
 * thumbnail comes from (`<logosAction>/<id>`). The values a save reads are always the latest, even while a file
 * is still on its way: `settled()` waits for it.
 */
export function useBrandingDraft({ logosAction, csrf, initial }: { logosAction: string; csrf: string; initial: BrandingDraftValues }) {
  const [values, setValues] = useState(initial);
  const now = useRef(initial);
  const uploads = useRef(new Set<Promise<void>>());
  // Each field counts its changes: a file still on its way when its field is reset, emptied or given another file
  // no longer changes it once it arrives.
  const versions = useRef<Record<LogoKey, number>>({ logo: 0, lightLogo: 0 });

  function change(next: (previous: BrandingDraftValues) => BrandingDraftValues) {
    now.current = next(now.current);
    setValues(now.current);
  }
  function changeLogo(key: LogoKey, slot: (previous: LogoSlot) => LogoSlot) {
    change(previous => ({ ...previous, logos: { ...previous.logos, [key]: slot(previous.logos[key]) } }));
  }

  // A file chosen or dropped: checked here for its size and its first bytes, sent to the console, which checks
  // it again and keeps it, then measured. Refused, it says why under the field, and the previous logo stays.
  function chooseLogo(key: LogoKey, file: File) {
    const version = ++versions.current[key];
    const current = (slot: (previous: LogoSlot) => LogoSlot) => {
      if (versions.current[key] === version) changeLogo(key, slot);
    };
    const upload = (async () => {
      current(slot => ({ choice: slot.choice, uploading: file.name }));
      const refuse = (error: string) => current(slot => ({ choice: slot.choice, error }));
      if (file.size > logoSizeLimit) return refuse(logoSizeMessage);
      if (!logoMediaType(new Uint8Array(await file.slice(0, 64 * 1024).arrayBuffer()))) return refuse(logoFormatMessage);
      try {
        const response = await fetch(logosAction, {
          method: 'POST', body: file,
          headers: { 'content-type': 'application/octet-stream', 'x-gaia-csrf': csrf, 'x-gaia-file-name': encodeURIComponent(file.name) },
        });
        if (response.status === 400) return refuse(await response.text() || logoFormatMessage);
        if (response.status === 401 || response.status === 403) return refuse(sessionError);
        if (!response.ok) return refuse(uploadError);
        const staged = await response.json() as { id: string; name: string; type: GaiaLogoFile['type']; size: number };
        const src = `${logosAction}/${staged.id}`;
        // A file that does not draw is no image, whatever its first bytes say.
        const reading = await measureLogo(src).catch(() => undefined);
        if (!reading) return refuse(logoFormatMessage);
        current(() => ({
          choice: { kind: 'uploaded', id: staged.id, file: { src, name: staged.name, type: staged.type, size: staged.size }, reading: key === 'logo' ? reading : noCorrection },
        }));
      } catch {
        refuse(uploadError);
      }
    })();
    uploads.current.add(upload);
    void upload.finally(() => uploads.current.delete(upload));
  }

  return {
    values,
    /** The values as a save reads them, once the files on their way have arrived. */
    async settled() {
      await Promise.allSettled([...uploads.current]);
      return now.current;
    },
    reset(next: BrandingDraftValues) {
      versions.current.logo++;
      versions.current.lightLogo++;
      change(() => next);
    },
    setColor(color: string) { change(previous => ({ ...previous, color })); },
    setShowName(showName: boolean) { change(previous => ({ ...previous, showName })); },
    chooseLogo,
    removeLogo(key: LogoKey) {
      versions.current[key]++;
      changeLogo(key, () => ({ choice: { kind: 'none' } }));
    },
  };
}

export type BrandingDraft = ReturnType<typeof useBrandingDraft>;

/**
 * The logos, the box « Afficher aussi le nom de l’entreprise » (#235) and the couleur primaire (field « Couleur des
 * actions »), in that order.
 * The box and the colour go to the form by their names (`showName`, `color`); the logos, by `brandingFormValues`.
 */
export function BrandingFields({ draft, colorError, isDisabled }: { draft: BrandingDraft; colorError?: string; isDisabled?: boolean }) {
  const { logos, color, showName } = draft.values;
  const reading = logos.logo.choice.kind === 'none' ? noCorrection : logos.logo.choice.reading;
  const logoField = (key: LogoKey, label: string) => {
    const slot = logos[key];
    const file = slot.choice.kind === 'none' ? null : slot.choice.file;
    return (
      <GaiaLogoField label={label} file={file} uploading={slot.uploading} error={slot.error} isDisabled={isDisabled}
        onSelect={(chosen) => draft.chooseLogo(key, chosen)} onRemove={() => draft.removeLogo(key)}
        note={key === 'lightLogo' && file && reading.correction !== 'none' ? 'Affiché à la place du logo, qui est trop clair.' : undefined}>
        {key === 'logo' && logoAnalysis(reading)}
      </GaiaLogoField>
    );
  };
  return (
    <>
      {logoField('logo', 'Logo')}
      {logoField('lightLogo', 'Logo pour fond clair')}
      <GaiaCheckbox name="showName" value="on" isSelected={showName} onChange={draft.setShowName} isDisabled={isDisabled}
        label="Afficher aussi le nom de l’entreprise"
        description="Utile si le logo est un symbole que les employés ne reconnaissent pas." />
      <GaiaColorField label="Couleur des actions" name="color" value={color} onChange={draft.setColor} error={colorError}
        description="Au format #RRGGBB, par exemple #263E6C." isDisabled={isDisabled} />
    </>
  );
}
