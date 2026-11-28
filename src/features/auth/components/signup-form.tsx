"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { signUp } from "../actions";
import type { FormState } from "../schema";

export function SignUpForm() {
  const [state, action] = useActionState<FormState, FormData>(signUp, {});
  const err = (key: string) => state.fieldErrors?.[key]?.[0];
  const v = state.values ?? {};

  if (state.message) {
    return <Alert tone="success">{state.message}</Alert>;
  }

  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}

      <Field label="Your name" htmlFor="fullName" error={err("fullName")}>
        <Input id="fullName" name="fullName" autoComplete="name" defaultValue={v.fullName} aria-invalid={!!err("fullName")} required />
      </Field>
      <Field label="Email" htmlFor="email" error={err("email")}>
        <Input id="email" name="email" type="email" autoComplete="email" defaultValue={v.email} aria-invalid={!!err("email")} required />
      </Field>
      <Field label="Password" htmlFor="password" hint="At least 8 characters, with a letter and a number." error={err("password")}>
        <Input id="password" name="password" type="password" autoComplete="new-password" aria-invalid={!!err("password")} required />
      </Field>
      <Field label="Confirm password" htmlFor="confirmPassword" error={err("confirmPassword")}>
        <Input id="confirmPassword" name="confirmPassword" type="password" autoComplete="new-password" aria-invalid={!!err("confirmPassword")} required />
      </Field>
      <Field label="Family name" htmlFor="familyName" hint='For example "The Sharma Family". Only your family sees this.' error={err("familyName")}>
        <Input id="familyName" name="familyName" defaultValue={v.familyName} aria-invalid={!!err("familyName")} required />
      </Field>

      <div className="flex flex-col gap-1">
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="acceptTerms" className="mt-0.5 h-4 w-4 accent-brand-600" aria-invalid={!!err("acceptTerms")} />
          <span>
            I am a parent or guardian and agree to manage my children&apos;s accounts and data.
          </span>
        </label>
        {err("acceptTerms") ? <p className="text-sm text-red-600" role="alert">{err("acceptTerms")}</p> : null}
      </div>

      <SubmitButton size="lg" pendingText="Creating your account…">Create parent account</SubmitButton>

      <p className="text-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link href="/login" className="font-medium text-brand-600 hover:underline">
          Log in
        </Link>
      </p>
    </form>
  );
}
