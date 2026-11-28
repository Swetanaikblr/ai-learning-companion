import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { FamilyForm } from "@/features/auth/components/family-form";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Set up your family" };

/** Shown after email confirmation (or if family creation was interrupted). */
async function Onboarding() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims.sub;
  if (!userId) redirect("/login");

  const { count } = await supabase
    .from("family_members")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("role", "parent");
  if (count) redirect("/dashboard");

  const meta = data.claims.user_metadata as { family_name?: string } | undefined;
  return <FamilyForm defaultName={meta?.family_name ?? ""} />;
}

export default function OnboardingPage() {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Name your family</CardTitle>
        <CardDescription>Your family is the private space where your children&apos;s profiles live.</CardDescription>
      </CardHeader>
      <CardContent>
        <Suspense fallback={<Spinner />}>
          <Onboarding />
        </Suspense>
      </CardContent>
    </Card>
  );
}
