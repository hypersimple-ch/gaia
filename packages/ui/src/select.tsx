"use client";

import { Button, Label, ListBox, ListBoxItem, Select, SelectValue } from "react-aria-components";
import type { ReactNode } from "react";
import { FieldFeedback } from "./controls";
import { useErrorMessageRef } from "./field-error";
import { Popover } from "./hidden-close";
import { Pictogram } from "./notice";
import { useScreenTheme } from "./screen-theme";

export type GaiaSelectItem = { id: string };

/** Shared React Aria select control with Gaia field styling and floating menu. */
export function GaiaSelect<T extends GaiaSelectItem>({
  name,
  label,
  "aria-label": ariaLabel,
  items,
  selectedKey,
  onSelectionChange,
  placeholder,
  isDisabled,
  isRequired,
  isInvalid,
  error,
  description,
  reserveLine,
  className,
  triggerClassName,
  getTextValue,
  renderValue,
  renderItem,
}: {
  name?: string;
  label?: ReactNode;
  "aria-label"?: string;
  items: readonly T[];
  selectedKey: string | null;
  onSelectionChange: (key: string) => void;
  placeholder?: string;
  isDisabled?: boolean;
  isRequired?: boolean;
  isInvalid?: boolean;
  error?: string;
  description?: string;
  reserveLine?: boolean;
  className?: string;
  triggerClassName?: string;
  getTextValue?: (item: T) => string;
  renderValue?: (item: T | undefined) => ReactNode;
  renderItem: (item: T) => ReactNode;
}) {
  const theme = useScreenTheme();
  const selectedItem = selectedKey ? items.find((item) => item.id === selectedKey) : undefined;

  return (
    <Select
      name={name}
      aria-label={label ? undefined : ariaLabel}
      value={selectedKey}
      onChange={(next) => {
        if (next !== null) onSelectionChange(String(next));
      }}
      isDisabled={isDisabled}
      isRequired={isRequired}
      isInvalid={isInvalid}
      placeholder={placeholder}
      className={className ? `gaia-select ${className}` : "gaia-select"}
    >
      {label && <Label className="gaia-label">{label}</Label>}
      <SelectTrigger className={triggerClassName ? `gaia-button gaia-select-trigger ${triggerClassName}` : "gaia-button gaia-select-trigger"}>
        <SelectValue className="gaia-select-value">
          {renderValue ? renderValue(selectedItem) : selectedItem ? renderItem(selectedItem) : placeholder}
        </SelectValue>
        <Pictogram name="chevron" />
      </SelectTrigger>
      <Popover className="gaia-select-popover" style={theme}>
        <ListBox items={items}>
          {(item) => (
            <ListBoxItem id={item.id} textValue={getTextValue ? getTextValue(item) : item.id}>
              {renderItem(item)}
            </ListBoxItem>
          )}
        </ListBox>
      </Popover>
      <FieldFeedback reserveLine={reserveLine} description={description} error={error} />
    </Select>
  );
}

/** The button of the list, which a screen reader announces with the field's error. */
function SelectTrigger({ className, children }: { className: string; children: ReactNode }) {
  const ref = useErrorMessageRef<HTMLButtonElement>();
  return <Button ref={ref} className={className}>{children}</Button>;
}
