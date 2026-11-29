"use client";

import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { updatePassword } from "../actions";
import type { FormState } from "../schema";

export function ResetPasswordForm() {
  const [state, action] = useActionState<FormState, FormData>(updatePassword, {});
  const err = (key: string) => state.fieldErrors?.[key]?.[0];
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      <Field label="New password" htmlFor="password" error={err("password")} hint="At least 8 characters, with a letter and a number.">
        <Input id="password" name="password" type="password" autoComplete="new-password" aria-invalid={!!err("password")} required />
      </Field>
      <Field label="Confirm new password" htmlFor="confirmPassword" error={err("confirmPassword")}>
        <Input id="confirmPassword" name="confirmPassword" type="password" autoComplete="new-password" aria-invalid={!!err("confirmPassword")} required />
      </Field>
      <SubmitButton size="lg" pendingText="Saving…">Set new password</SubmitButton>
    </form>
  );
}
