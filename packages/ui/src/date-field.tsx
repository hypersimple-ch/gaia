"use client";

import { parseDate } from "@internationalized/date";
import { DateField, DateInput, DateSegment, I18nProvider, Label } from "react-aria-components";
import type { ComponentProps } from "react";
import { FieldFeedback } from "./controls";
import { useErrorMessageRef } from "./field-error";

function safeParseDate(iso: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  try {
    return parseDate(iso);
  } catch {
    return null;
  }
}

/** Segmented date input localized to fr-CH (dd.mm.yyyy) submitting ISO YYYY-MM-DD. */
export function GaiaDateField({
  name,
  label,
  value,
  onChange,
  onBlur,
  isRequired,
  isReadOnly,
  isDisabled,
  isInvalid,
  error,
  description,
  reserveLine,
}: {
  name: string;
  label: string;
  value: string;
  onChange: (iso: string) => void;
  onBlur?: () => void;
  isRequired?: boolean;
  isReadOnly?: boolean;
  isDisabled?: boolean;
  isInvalid?: boolean;
  error?: string;
  description?: string;
  reserveLine?: boolean;
}) {
  return (
    <I18nProvider locale="fr-CH">
      <DateField
        className="gaia-text-field gaia-date-field"
        name={name}
        value={safeParseDate(value)}
        onChange={(next) => onChange(next ? next.toString() : "")}
        onBlur={onBlur}
        isRequired={isRequired}
        isReadOnly={isReadOnly}
        isDisabled={isDisabled}
        isInvalid={isInvalid}
        validationBehavior="aria"
      >
        <Label className="gaia-label">{label}</Label>
        <DateInput className="gaia-input gaia-date-input">
          {(segment) => <GaiaDateSegment segment={segment} />}
        </DateInput>
        <FieldFeedback reserveLine={reserveLine} description={description} error={error} />
      </DateField>
    </I18nProvider>
  );
}

/** A segment of the date (day, month, year), which a screen reader announces with the field's error. */
function GaiaDateSegment({ segment }: Pick<ComponentProps<typeof DateSegment>, "segment">) {
  const ref = useErrorMessageRef<HTMLSpanElement>();
  return <DateSegment ref={ref} segment={segment} className="gaia-date-segment" />;
}
