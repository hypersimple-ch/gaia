"use client";

import { CheckboxContext, Provider, RadioGroupContext, TextFieldContext } from "react-aria-components";
import { useId, useImperativeHandle, useRef, type ReactNode, type Ref } from "react";
import { FeedbackLine } from "./controls";
import { FieldGroupErrorContext } from "./field-error";

/** What a form asks of a group of fields: after a refusal, the focus on its first field. */
export type GaiaFieldGroupHandle = { focus: () => void };

// A field the Tab key reaches: a text field, a check box, the radio button a radio group lets it reach.
const reachable = 'input:not([type="hidden"]):not(:disabled):not([tabindex="-1"]), textarea:not(:disabled), select:not(:disabled)';

/**
 * Fields that one sentence explains together, under them: text fields, check boxes or a radio group whose error
 * comes for the whole group. React Aria shows an error only inside the field in error (FieldFeedback); this
 * sentence has its own line under the group, reserved. While it shows, each text field, check box and radio group
 * of the group is in error and points to it by `aria-errormessage`; a field's own `isInvalid` wins. The error is
 * only shown and announced (`validationBehavior: "aria"`): the browser does not hold back the form sent again.
 * Named by `aria-labelledby`, the group is one for assistive technologies too.
 */
export function GaiaFieldGroup({ error, className, children, ref, "aria-labelledby": labelledBy }: {
  error?: string;
  className?: string;
  children: ReactNode;
  ref?: Ref<GaiaFieldGroupHandle>;
  "aria-labelledby"?: string;
}) {
  const id = useId();
  const group = useRef<HTMLDivElement>(null);
  useImperativeHandle(ref, () => ({ focus: () => group.current?.querySelector<HTMLElement>(reachable)?.focus() }), []);
  const errorMessage = error ? id : undefined;
  const inError = error ? { isInvalid: true, validationBehavior: "aria" as const, "aria-errormessage": id } : {};
  return (
    <div ref={group} className={className} role={labelledBy ? "group" : undefined} aria-labelledby={labelledBy}>
      <Provider values={[
        [FieldGroupErrorContext, errorMessage],
        [TextFieldContext, error ? { isInvalid: true, validationBehavior: "aria" as const } : {}],
        [CheckboxContext, inError],
        [RadioGroupContext, inError],
      ]}>
        {children}
      </Provider>
      <FeedbackLine reserveLine>
        {error && <span id={id} className="gaia-field-error"><span role="alert">{error}</span></span>}
      </FeedbackLine>
    </div>
  );
}
