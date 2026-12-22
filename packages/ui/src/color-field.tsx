"use client";

import { gaiaNavy, primaryCorrection } from "@gaia/provisioning/appearance";
import { useRef, type CSSProperties } from "react";
import { Input, Label } from "react-aria-components";
import { ActionButton, FieldFeedback } from "./controls";
import { TextField } from "./field-error";
import { logoTheme } from "./theme";

const hexColor = /^#[0-9a-f]{6}$/i;

// What Gaia says when the screens paint another colour than the one written (#235): why, and which, with its
// swatch. Its colour is the couleur primaire corrigée of @gaia/provisioning, the one the screens paint.
function correctionLine(color: string) {
  const correction = primaryCorrection(color);
  if (!correction) return null;
  const why = correction.reason === "pale" ? "Trop pâle pour se voir sur le blanc" : "Grise, elle paraîtrait désactivée";
  return (
    <span className="gaia-color-correction">
      <span className="gaia-logo-swatch" style={logoTheme(correction.shown)} aria-hidden="true" />
      {why}&nbsp;: Gaia l’affiche en {correction.shown}.
    </span>
  );
}

/**
 * The couleur primaire of an espace (#235, DESIGN.md color-swatch): a swatch that opens the colour picker of the
 * device, the colour in #RRGGBB, and « Remettre la couleur de Gaia » while it is another colour. Under it, its
 * help; when the screens paint another colour, a line that says why and shows it, which does not stop the save;
 * or the error of the field. The swatch shows the colour as written (#250). Used up, « Remettre la couleur de
 * Gaia » leaves: the focus goes to the colour.
 */
export function GaiaColorField({ label, name, value, onChange, error, description, isDisabled }: {
  label: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  description: string;
  isDisabled?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const valid = hexColor.test(value);
  const reset = () => {
    onChange(gaiaNavy);
    input.current?.focus();
  };
  return (
    <TextField className="gaia-text-field gaia-color-field" name={name} value={value} onChange={onChange} isRequired
      isDisabled={isDisabled} pattern="#[a-fA-F0-9]{6}" validationBehavior="aria" isInvalid={Boolean(error)}>
      <Label className="gaia-label">{label}</Label>
      <div className="gaia-color-row">
        {/* The picker of the device, behind the swatch: its own field, hidden, takes the focus and the keys. */}
        <label className="gaia-color-swatch" data-empty={valid ? undefined : true}
          style={valid ? { "--gaia-accent": value } as CSSProperties : undefined}>
          <input type="color" className="gaia-visually-hidden" aria-label="Choisir la couleur dans la palette"
            value={valid ? value.toLowerCase() : "#ffffff"} disabled={isDisabled}
            onChange={(event) => onChange(event.currentTarget.value)} />
        </label>
        <Input ref={input} className="gaia-input gaia-color-input" maxLength={7} autoComplete="off" spellCheck={false}
          autoCapitalize="none" autoCorrect="off" />
        {value.toLowerCase() !== gaiaNavy && (
          <ActionButton size="sm" variant="ghost" isDisabled={isDisabled} onPress={reset}>Remettre la couleur de Gaia</ActionButton>
        )}
      </div>
      <FieldFeedback reserveLine error={error} description={(valid && correctionLine(value)) || description} />
    </TextField>
  );
}
