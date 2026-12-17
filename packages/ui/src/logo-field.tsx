"use client";

import { useId, useRef, type ReactNode } from "react";
import { Button, FileTrigger, isFileDropItem, useDrop } from "react-aria-components";
import { ActionButton, GaiaSpinner } from "./controls";
import { Pictogram } from "./notice";

/** A logo file as the field shows it once chosen: its thumbnail (`src`), its name, its type and its weight. */
export type GaiaLogoFile = { src: string; name: string; type: "image/svg+xml" | "image/png"; size: number };

const acceptedTypes = ["image/svg+xml", "image/png"];

/** « 5 Ko », « 1 Mo »: the weight of a file, as the console writes it. */
function logoWeight(size: number) {
  const kilobytes = Math.max(1, Math.round(size / 1024));
  return kilobytes >= 1024 ? "1 Mo" : `${kilobytes} Ko`;
}

/**
 * The field of a logo file (DESIGN.md, logo-drop and logo-file): an empty thumbnail where the logo will appear,
 * the whole zone a single button that opens the file chooser and takes a file dropped on it; once a file is
 * chosen, its thumbnail, its name, its type and its weight, with « Remplacer » and « Retirer ». `children` is what
 * Gaia says of the logo, under it, after an information pictogram; `note`, a line under the field. The page sends the file and says when it is
 * on its way (`uploading`, its name) or refused (`error`, under the field; the previous logo stays).
 */
export function GaiaLogoField({ label, file, uploading, error, isDisabled, onSelect, onRemove, children, note }: {
  label: string;
  file?: GaiaLogoFile | null;
  uploading?: string;
  error?: string;
  isDisabled?: boolean;
  onSelect: (file: File) => void;
  onRemove: () => void;
  children?: ReactNode;
  note?: ReactNode;
}) {
  const labelId = useId();
  const titleId = useId();
  const errorId = useId();
  const zone = useRef<HTMLButtonElement>(null);
  const busy = Boolean(uploading) || isDisabled;
  const choose = (files: FileList | null) => {
    const chosen = files?.[0];
    if (chosen) onSelect(chosen);
  };
  const { dropProps, isDropTarget } = useDrop({
    ref: zone,
    isDisabled: busy,
    getDropOperation: (types) => types.has("Files") || acceptedTypes.some(type => types.has(type)) ? "copy" : "cancel",
    async onDrop(event) {
      const item = event.items.find(isFileDropItem);
      if (item) onSelect(await item.getFile());
    },
  });
  const describedBy = error ? errorId : undefined;

  return (
    <div className="gaia-logo-field" role="group" aria-labelledby={labelId}>
      <span className="gaia-label" id={labelId}>{label} <span className="gaia-optional">(facultatif)</span></span>
      {file && !uploading ? (
        <div className="gaia-logo-file">
          <span className="gaia-logo-tile"><img src={file.src} alt="" /></span>
          <span className="gaia-logo-meta">
            <strong>{file.name}</strong>
            <span>{file.type === "image/png" ? "PNG" : "SVG"} · {logoWeight(file.size)}</span>
          </span>
          {children && <div className="gaia-logo-analysis"><Pictogram name="info" /><p>{children}</p></div>}
          <div className="gaia-logo-buttons">
            <FileTrigger acceptedFileTypes={acceptedTypes} onSelect={choose}>
              <ActionButton size="sm" variant="secondary" isDisabled={busy} aria-describedby={describedBy}>Remplacer</ActionButton>
            </FileTrigger>
            <ActionButton size="sm" variant="ghost" isDisabled={busy} onPress={onRemove}>Retirer</ActionButton>
          </div>
        </div>
      ) : (
        // The drop events go to the zone's frame: the button takes only what a button takes.
        <div className="gaia-logo-drop-frame" {...dropProps}>
          <FileTrigger acceptedFileTypes={acceptedTypes} onSelect={choose}>
            {/* While a file is on its way, the zone keeps its look and its focus, and takes no other file. */}
            <Button ref={zone} className="gaia-logo-drop" isDisabled={isDisabled} isPending={Boolean(uploading)}
              data-drop-target={isDropTarget || undefined} data-invalid={error ? true : undefined}
              aria-labelledby={`${titleId} ${labelId}`} aria-describedby={describedBy}>
              <span className="gaia-logo-tile" aria-hidden="true">
                {uploading ? <GaiaSpinner /> : <Pictogram name={isDropTarget ? "haut" : "plus"} />}
              </span>
              <span className="gaia-logo-drop-text">
                {uploading ? <strong id={titleId} role="status">Envoi de {uploading}…</strong>
                  : isDropTarget ? <strong id={titleId}>Déposez le fichier pour l’envoyer</strong> : (
                    <>
                      <strong id={titleId}>Ajouter un logo</strong>
                      <span>Choisissez un fichier ou glissez-le ici. SVG ou PNG, 1&nbsp;Mo au plus.</span>
                    </>
                  )}
              </span>
            </Button>
          </FileTrigger>
        </div>
      )}
      {error && <div className="gaia-field-feedback"><span className="gaia-field-error" id={errorId} role="alert">{error}</span></div>}
      {note && <p className="gaia-logo-note">{note}</p>}
    </div>
  );
}
