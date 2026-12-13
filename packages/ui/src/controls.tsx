"use client";

import { Button, FieldError, Input, Label, SearchField, SwitchButton, SwitchField, Text, TextArea } from "react-aria-components";
import { useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode, type Ref } from "react";
import { TextField } from "./field-error";
import { Pictogram } from "./notice";

type FieldFeedbackProps = {
  description?: string;
  error?: string;
  messages?: readonly string[];
  reserveLine?: boolean;
};

export function FieldFeedback({ description, error, messages, reserveLine }: FieldFeedbackProps) {
  const container = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const outer = container.current;
    const inner = content.current;
    if (!outer || !inner) return;
    let width = inner.getBoundingClientRect().width;
    outer.style.blockSize = `${inner.offsetHeight}px`;
    const observer = new ResizeObserver(() => {
      const nextWidth = inner.getBoundingClientRect().width;
      // Responsive reflow is not feedback: settle it immediately so only
      // height changes at the current field width animate.
      outer.style.transitionProperty = nextWidth === width ? "" : "none";
      width = nextWidth;
      outer.style.blockSize = `${inner.offsetHeight}px`;
    });
    observer.observe(inner);
    return () => observer.disconnect();
  }, []);

  if (!reserveLine && !description && !error && !messages?.length) return null;
  const feedback = (
    <>
      {messages?.map(message => (
        <span key={message} className="gaia-field-error" aria-hidden="true">{message}</span>
      ))}
      {description && error && <span className="gaia-description" aria-hidden="true">{description}</span>}
      {error ? <FieldError className="gaia-field-error"><span role="alert">{error}</span></FieldError>
        : description && <Text className="gaia-description" slot="description">{description}</Text>}
    </>
  );
  return reserveLine ? (
    <div className="gaia-field-feedback-reserved" ref={container}>
      <div className="gaia-field-feedback" ref={content}>{feedback}</div>
    </div>
  ) : <div className="gaia-field-feedback">{feedback}</div>;
}

export function EmailField({ type = "email", defaultValue, autoFocus, placeholder, invalid, onChange }: {
  type?: "email" | "text";
  defaultValue?: string;
  autoFocus?: boolean;
  placeholder?: string;
  invalid?: boolean;
  onChange?: (value: string) => void;
}) {
  return (
    <TextField
      className="gaia-text-field"
      name="email"
      type={type}
      isRequired
      defaultValue={defaultValue}
      autoFocus={autoFocus}
      validationBehavior="aria"
      isInvalid={invalid}
      onChange={onChange}
    >
      <Label className="gaia-label">Adresse e-mail</Label>
      <Input
        className="gaia-input"
        id="email"
        autoComplete="username"
        inputMode="email"
        spellCheck={false}
        autoCapitalize="none"
        autoCorrect="off"
        enterKeyHint="next"
        placeholder={placeholder}
      />
      <FieldFeedback reserveLine error={invalid ? "Saisissez une adresse e-mail valide." : undefined} />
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
    <TextField className="gaia-text-field" name="email" type={type} isReadOnly>
      <Label className="gaia-label">Adresse e-mail</Label>
      <div className={onModify ? "email-with-modifier" : "locked-email"}>
        <Input className="gaia-input" id="email" value={email} autoComplete="username" tabIndex={-1} title={email} />
        {onModify ? (
          <ActionButton type="button" className="modify-email" variant="ghost" size="sm" isDisabled={pending} onPress={onModify}>
            Modifier
          </ActionButton>
        ) : <Pictogram name="cadenas" className="auth-pictogram" />}
      </div>
    </TextField>
  );
}

export function PasswordField({
  name, label, autoComplete, autoFocus, description, error, messages, reserveLine = !messages?.length, pending, onChange,
  minLength, maxLength, placeholder, enterKeyHint = "done",
}: FieldFeedbackProps & {
  name: string;
  label: string;
  autoComplete: "current-password" | "new-password";
  autoFocus?: boolean;
  pending?: boolean;
  minLength?: number;
  maxLength?: number;
  placeholder?: string;
  enterKeyHint?: "next" | "done";
  onChange?: (value: string) => void;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <TextField
      className="gaia-text-field"
      name={name}
      type={visible ? "text" : "password"}
      isRequired
      autoFocus={autoFocus}
      isReadOnly={pending}
      validationBehavior="aria"
      isInvalid={Boolean(error)}
      onChange={onChange}
    >
      <Label className="gaia-label">{label}</Label>
      <div className="password-entry">
        <Input
          className="gaia-input"
          id={name}
          autoComplete={autoComplete}
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
          enterKeyHint={enterKeyHint}
          minLength={minLength}
          maxLength={maxLength}
          placeholder={placeholder}
        />
        <Button
          type="button"
          className="gaia-button gaia-icon-button password-toggle"
          aria-label={`Afficher : ${label.toLowerCase()}`}
          aria-controls={name}
          aria-pressed={visible}
          onPress={() => setVisible((value) => !value)}
        >
          <Pictogram name="oeil" className="auth-pictogram">
            {visible && <path d="m3 3 18 18" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />}
          </Pictogram>
        </Button>
      </div>
      <FieldFeedback reserveLine={reserveLine} description={description} error={error} messages={messages} />
    </TextField>
  );
}

/**
 * A field of several lines, with its label (DESIGN.md, field-multiline). Entrée adds a line. While `pending`,
 * the text can be read and selected, not changed.
 */
export function GaiaTextArea({
  name, label, value, onChange, isRequired, autoFocus, pending, maxLength, rows = 5, description, error, reserveLine = true,
  inputRef,
}: Pick<FieldFeedbackProps, "description" | "error" | "reserveLine"> & {
  name: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  isRequired?: boolean;
  autoFocus?: boolean;
  pending?: boolean;
  /** The field stops at this length: no counter is shown. */
  maxLength?: number;
  rows?: number;
  /** The field itself, for a screen that puts the focus back in it after an error. */
  inputRef?: Ref<HTMLTextAreaElement>;
}) {
  return (
    <TextField
      className="gaia-text-field"
      name={name}
      value={value}
      onChange={onChange}
      isRequired={isRequired}
      autoFocus={autoFocus}
      isReadOnly={pending}
      validationBehavior="aria"
      isInvalid={Boolean(error)}
    >
      <Label className="gaia-label">{label}</Label>
      <TextArea className="gaia-input" ref={inputRef} rows={rows} maxLength={maxLength} />
      <FieldFeedback reserveLine={reserveLine} description={description} error={error} />
    </TextField>
  );
}

/**
 * An interrupteur, then its label (DESIGN.md, switch). It shows the state it is given. While `isPending`, it
 * stays in that state, keeps the focus and ignores a second press; the Gaia spinner shows after the label, at
 * a place always kept, so that the label never moves.
 */
export function GaiaSwitch({ children, isPending, isReadOnly, ...props }: Omit<ComponentProps<typeof SwitchField>, "children" | "className"> & {
  children: ReactNode;
  isPending?: boolean;
}) {
  return (
    <SwitchField {...props} isReadOnly={isPending || isReadOnly} className="gaia-switch-field">
      <SwitchButton className="gaia-switch" data-pending={isPending || undefined}>
        <span className="gaia-switch-indicator" aria-hidden="true"><span className="gaia-switch-thumb" /></span>
        <span className="gaia-switch-label">{children}</span>
        <span className="gaia-switch-progress" aria-hidden="true">{isPending && <GaiaSpinner />}</span>
      </SwitchButton>
    </SwitchField>
  );
}

export function GaiaSpinner({ className }: { className?: string }) {
  return <span className={`gaia-spinner${className ? ` ${className}` : ""}`} aria-hidden="true" />;
}

export function GaiaSkeleton({ className }: { className?: string }) {
  return <span className={`gaia-skeleton${className ? ` ${className}` : ""}`} aria-hidden="true" />;
}

export function GaiaSearchField({
  label, className, placeholder, clearLabel = "Effacer la recherche", inputProps, ...props
}: Omit<ComponentProps<typeof SearchField>, "children" | "className"> & {
  /** May carry words for screen readers only, to tell two fields of the same visible label apart. */
  label: ReactNode;
  className?: string;
  placeholder?: string;
  clearLabel?: string;
  inputProps?: Omit<ComponentProps<typeof Input>, "className" | "placeholder">;
}) {
  return (
    <SearchField {...props} className={`gaia-search-field${className ? ` ${className}` : ""}`}>
      <Label className="gaia-label">{label}</Label>
      <div className="gaia-search-box">
        <Pictogram name="loupe" className="gaia-search-icon" />
        <Input {...inputProps} className="gaia-input gaia-search-input" placeholder={placeholder} />
        <Button className="gaia-button gaia-icon-button gaia-search-clear" aria-label={clearLabel}>
          <Pictogram name="croix" />
        </Button>
      </div>
    </SearchField>
  );
}

export function RefreshButton({ className, isPending, type = "button", ...props }: Omit<ComponentProps<typeof Button>, "children" | "className"> & {
  className?: string;
  "aria-label": string;
}) {
  return (
    <Button {...props} type={type} className={`gaia-button gaia-icon-button gaia-refresh${className ? ` ${className}` : ""}`}
      isPending={isPending}>
      {isPending ? <GaiaSpinner /> : <Pictogram name="refaire" />}
    </Button>
  );
}

type ButtonSize = "sm" | "md" | "lg";

export function ActionButton({
  children, className, isPending, pendingLabel, size = "md", variant = "secondary", fullWidth = false, ...props
}: Omit<ComponentProps<typeof Button>, "children"> & {
  size?: ButtonSize;
  variant?: "primary" | "secondary" | "ghost" | "destructive";
  fullWidth?: boolean;
  children: ReactNode;
  pendingLabel?: string;
}) {
  return (
    <Button
      {...props}
      data-size={size}
      data-variant={variant}
      data-full-width={fullWidth}
      className={typeof className === "function"
        ? state => `gaia-button gaia-action-button ${className(state) ?? ""}`
        : `gaia-button gaia-action-button${className ? ` ${className}` : ""}`}
      isPending={isPending}
    >
      {isPending === undefined && !pendingLabel ? children : (
        <span className="gaia-action-content">
          <span className="gaia-action-label" aria-hidden={Boolean(isPending && pendingLabel) || undefined}>{children}</span>
          {pendingLabel && <span className="gaia-action-label" aria-hidden={!isPending || undefined}>{pendingLabel}</span>}
          <span className="gaia-action-progress" aria-hidden="true">
            {isPending && <GaiaSpinner />}
          </span>
        </span>
      )}
    </Button>
  );
}

/** Destination link styled identically to ActionButton. */
export function ActionLink({
  children, className, size = "md", variant = "secondary", fullWidth = false, ...props
}: ComponentProps<"a"> & {
  size?: ButtonSize;
  variant?: "primary" | "secondary" | "ghost" | "destructive";
  fullWidth?: boolean;
  children: ReactNode;
}) {
  return (
    <a
      {...props}
      data-size={size}
      data-variant={variant}
      data-full-width={fullWidth}
      className={`gaia-button gaia-action-button${className ? ` ${className}` : ""}`}
    >
      {children}
    </a>
  );
}

export function SubmitButton({ pending, label, pendingLabel, size, fullWidth }: {
  size?: ButtonSize;
  fullWidth?: boolean;
  pending?: boolean;
  label: string;
  pendingLabel?: string;
}) {
  return (
    <ActionButton type="submit" variant="primary" size={size} fullWidth={fullWidth} isPending={pending} pendingLabel={pendingLabel}>
      {label}
    </ActionButton>
  );
}
