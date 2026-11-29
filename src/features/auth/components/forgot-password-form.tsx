"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { requestPasswordReset } from "../actions";
import type { FormState } from "../schema";

export function ForgotPasswordForm({ expired = false }: { expired?: boolean }) {
  const [state, action] = useActionState<FormState, FormData>(requestPasswordReset, {});
  const err = (key: string) => state.fieldErrors?.[key]?.[0];
  if (state.message) {
    return (
      <div className="flex flex-col gap-4">
        <Alert tone="success">{state.message}</Alert>
        <p className="text-center text-sm text-muted-foreground">
          <Link href="/login" className="font-medium text-brand-600 hover:underline">
            Back to log in
          </Link>
        </p>
      </div>
    );
  }
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      {expired ? <Alert tone="info">That reset link has expired or was already used. Ask for a new one below.</Alert> : null}
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      <Field label="Email" htmlFor="email" error={err("email")} hint="The email you use to log in.">
        <Input id="email" name="email" type="email" autoComplete="email" defaultValue={state.values?.email} aria-invalid={!!err("email")} required />
      </Field>
      <SubmitButton size="lg" pendingText="Sending…">Send reset link</SubmitButton>
      <p className="text-center text-sm text-muted-foreground">
        Remembered it?{" "}
        <Link href="/login" className="font-medium text-brand-600 hover:underline">
          Log in
        </Link>
      </p>
    </form>
  );
}
