"use client";

import { Button, Description, FieldError, Input, Label, Spinner, TextField, type ButtonProps } from "@heroui/react";
import { useState } from "react";
import { Pictogram } from "./notice";

export function EmailField({ type = "email", defaultValue, autoFocus, placeholder, error, onChange }: {
  type?: "email" | "text";
  defaultValue?: string;
  autoFocus?: boolean;
  placeholder?: string;
  error?: string;
  onChange?: (value: string) => void;
}) {
  return (
    <TextField
      name="email"
      type={type}
      isRequired
      defaultValue={defaultValue}
      autoFocus={autoFocus}
      validationBehavior="aria"
      isInvalid={Boolean(error)}
      onChange={onChange}
    >
      <Label>Adresse e-mail</Label>
      <Input
        id="email"
        autoComplete="username"
        inputMode="email"
        spellCheck={false}
        autoCapitalize="none"
        autoCorrect="off"
        enterKeyHint="next"
        placeholder={placeholder}
      />
      {error && <FieldError><span role="alert">{error}</span></FieldError>}
    </TextField>
  );
}

export function ReadOnlyEmail({ type = "email", email, onModify, pending }: {
  type?: "email" | "text";
  email: string;
  onModify?: () => void;
  pending?: boolean;
}) {
  return (
    <TextField name="email" type={type} isReadOnly>
      <Label>Adresse e-mail</Label>
      <div className={onModify ? "email-with-modifier" : "locked-email"}>
        <Input id="email" value={email} autoComplete="username" tabIndex={-1} title={email} />
        {onModify ? (
          <Button type="button" variant="ghost" className="modify-email" isDisabled={pending} onPress={onModify}>
            Modifier
          </Button>
        ) : <Pictogram name="cadenas" className="auth-pictogram" />}
      </div>
    </TextField>
  );
}

export function IconOnlyButton({ className, onPressStart, onPressEnd, ...props }: ButtonProps) {
  return (
    <Button
      {...props}
      className={typeof className === "function"
        ? (state) => `icon-only-button ${className(state) ?? ""}`
        : `icon-only-button${className ? ` ${className}` : ""}`}
      onPressStart={(event) => {
        if (event.pointerType === "touch") event.target.setAttribute("data-touch-press", "");
        onPressStart?.(event);
      }}
      onPressEnd={(event) => {
        event.target.removeAttribute("data-touch-press");
        onPressEnd?.(event);
      }}
    />
  );
}

export function PasswordField({
  name, label, autoComplete, autoFocus, description, error, pending, onChange,
  minLength, maxLength, enterKeyHint = "done",
}: {
  name: string;
  label: string;
  autoComplete: "current-password" | "new-password";
  autoFocus?: boolean;
  description?: string;
  error?: string;
  pending?: boolean;
  minLength?: number;
  maxLength?: number;
  enterKeyHint?: "next" | "done";
  onChange?: () => void;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <TextField
      name={name}
      type={visible ? "text" : "password"}
      isRequired
      autoFocus={autoFocus}
      isReadOnly={pending}
      isInvalid={Boolean(error)}
      onChange={onChange}
    >
      <Label>{label}</Label>
      <div className="password-entry">
        <Input
          id={name}
          autoComplete={autoComplete}
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
          enterKeyHint={enterKeyHint}
          minLength={minLength}
          maxLength={maxLength}
        />
        <IconOnlyButton
          type="button"
          variant="ghost"
          className="password-toggle"
          aria-label={`Afficher : ${label.toLowerCase()}`}
          aria-controls={name}
          aria-pressed={visible}
          onPress={() => setVisible((value) => !value)}
        >
          <Pictogram name="oeil" className="auth-pictogram">
            {visible && <path d="m3 3 18 18" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />}
          </Pictogram>
        </IconOnlyButton>
      </div>
      {description && <Description>{description}</Description>}
      {error && <FieldError><span role="alert">{error}</span></FieldError>}
    </TextField>
  );
}

export function SubmitButton({ pending, label, pendingLabel = label }: {
  pending?: boolean;
  label: string;
  pendingLabel?: string;
}) {
  return (
    <Button type="submit" className="primary-action" isPending={pending}>
      {pending && <Spinner aria-hidden="true" size="sm" color="current" />}
      {pending ? pendingLabel : label}
    </Button>
  );
}
