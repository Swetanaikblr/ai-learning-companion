"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { getClientEnv } from "@/lib/env/client";
import { createClient } from "@/lib/supabase/server";
import { headers } from "next/headers";
import { familySchema, forgotPasswordSchema, resetPasswordSchema, safeNextPath, signInSchema, signUpSchema, type FormState } from "./schema";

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

/** The site's own address for links in emails (this request's origin, so it works on any deployment). */
async function siteOrigin() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? (host?.startsWith("localhost") ? "http" : "https");
  return host ? `${proto}://${host}` : getClientEnv().NEXT_PUBLIC_SITE_URL;
}

/** Sends a password-reset link. Always answers the same way, so it doesn't reveal which emails have accounts. */
export async function requestPasswordReset(_prev: FormState, formData: FormData): Promise<FormState> {
  const values = formValues(formData, ["email"]);
  const parsed = forgotPasswordSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors, values };
  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, { redirectTo: `${await siteOrigin()}/auth/callback?next=/reset-password` });
  if (error && error.message.toLowerCase().includes("rate limit")) return { error: "Too many attempts. Please wait a few minutes and try again.", values };
  if (error) console.error("[auth] reset email failed:", error.message);
  return { message: `If an account exists for ${parsed.data.email}, we've sent a link to reset the password. Check your inbox (and spam folder).` };
}

/** Sets a new password for the signed-in parent (after opening the reset link). */
export async function updatePassword(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = resetPasswordSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return { error: "This reset link has expired. Please ask for a new one." };
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    const lower = error.message.toLowerCase();
    return { error: lower.includes("different from the old") || lower.includes("same") ? "Choose a password different from your old one." : "We couldn't change the password. Please try again." };
  }
  redirect("/dashboard?password=updated");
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
