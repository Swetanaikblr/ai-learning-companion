"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { signIn } from "../actions";
import type { FormState } from "../schema";

const NOTICES: Record<string, string> = {
  link_expired: "That link has expired or was already used. Please log in.",
  not_parent: "This area is for parents. Children can sign in from Kids mode.",
};

export function LoginForm() {
  const params = useSearchParams();
  const next = params.get("next") ?? undefined;
  const notice = params.get("error") ?? undefined;
  const [state, action] = useActionState<FormState, FormData>(signIn, {});
  const err = (key: string) => state.fieldErrors?.[key]?.[0];

  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      {notice && NOTICES[notice] ? <Alert tone="info">{NOTICES[notice]}</Alert> : null}
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      <input type="hidden" name="next" value={next ?? ""} />

      <Field label="Email" htmlFor="email" error={err("email")}>
        <Input id="email" name="email" type="email" autoComplete="email" defaultValue={state.values?.email} aria-invalid={!!err("email")} required />
      </Field>
      <Field label="Password" htmlFor="password" error={err("password")}>
        <Input id="password" name="password" type="password" autoComplete="current-password" aria-invalid={!!err("password")} required />
      </Field>
      <p className="-mt-2 text-right text-sm">
        <Link href="/forgot-password" className="font-medium text-brand-600 hover:underline">
          Forgot password?
        </Link>
      </p>

      <SubmitButton size="lg" pendingText="Logging in…">Log in</SubmitButton>

      <p className="text-center text-sm text-muted-foreground">
        New here?{" "}
        <Link href="/signup" className="font-medium text-brand-600 hover:underline">
          Create a parent account
        </Link>
      </p>
      <p className="text-center text-sm text-muted-foreground">
        Are you a student?{" "}
        <Link href="/kids" className="font-medium text-amber-600 hover:underline">
          Go to Kids mode
        </Link>
      </p>
    </form>
  );
}
