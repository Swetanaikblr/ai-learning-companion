"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { getClientEnv } from "@/lib/env/client";
import { createClient } from "@/lib/supabase/server";
import { familySchema, safeNextPath, signInSchema, signUpSchema, type FormState } from "./schema";

const formValues = (formData: FormData, keys: string[]) =>
  Object.fromEntries(keys.map((key) => [key, String(formData.get(key) ?? "")]));

export async function signUp(_prev: FormState, formData: FormData): Promise<FormState> {
  const values = formValues(formData, ["fullName", "email", "familyName"]);
  const parsed = signUpSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { fieldErrors: z.flattenError(parsed.error).fieldErrors, values };
  }

  const { fullName, email, password, familyName } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: { full_name: fullName, family_name: familyName },
      emailRedirectTo: `${getClientEnv().NEXT_PUBLIC_SITE_URL}/auth/callback?next=/onboarding`,
    },
  });

  if (error) {
    return { error: friendlyAuthError(error.message), values };
  }

  // Email confirmation required: no session yet. The family is created after confirming.
  if (!data.session) {
    return { message: `We sent a confirmation link to ${email}. Open it to finish creating your account.` };
  }

  const { error: familyError } = await supabase.rpc("create_family", { family_name: familyName });
  if (familyError) redirect("/onboarding");
  redirect("/children/new?welcome=1");
}

export async function signIn(_prev: FormState, formData: FormData): Promise<FormState> {
  const values = formValues(formData, ["email"]);
  const parsed = signInSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { fieldErrors: z.flattenError(parsed.error).fieldErrors, values };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    return { error: friendlyAuthError(error.message), values };
  }
  redirect(safeNextPath(formData.get("next")));
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

export async function createFamilyAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = familySchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };

  const supabase = await createClient();
  const { error } = await supabase.rpc("create_family", { family_name: parsed.data.familyName });
  if (error) return { error: "We could not create your family. Please try again." };
  redirect("/children/new?welcome=1");
}

function friendlyAuthError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes("invalid login")) return "That email and password don't match. Please try again.";
  if (lower.includes("already registered") || lower.includes("already been registered")) {
    return "An account with this email already exists. Try logging in instead.";
  }
  if (lower.includes("email not confirmed")) return "Please confirm your email first. Check your inbox for the link.";
  if (lower.includes("rate limit")) return "Too many attempts. Please wait a minute and try again.";
  return "Something went wrong. Please try again.";
}
