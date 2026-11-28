"use client";

import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { createFamilyAction } from "../actions";
import type { FormState } from "../schema";

export function FamilyForm({ defaultName }: { defaultName: string }) {
  const [state, action] = useActionState<FormState, FormData>(createFamilyAction, {});
  const err = state.fieldErrors?.familyName?.[0];
  return (
    <form action={action} className="flex flex-col gap-4">
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      <Field label="Family name" htmlFor="familyName" error={err}>
        <Input id="familyName" name="familyName" defaultValue={defaultName} aria-invalid={!!err} required />
      </Field>
      <SubmitButton size="lg" pendingText="Saving…">Continue</SubmitButton>
    </form>
  );
}
