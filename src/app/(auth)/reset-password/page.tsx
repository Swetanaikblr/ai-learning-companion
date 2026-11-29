import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { ResetPasswordForm } from "@/features/auth/components/reset-password-form";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Choose a new password" };

async function Reset() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/forgot-password?error=expired");
  return (
    <>
      <CardDescription className="mb-4">For {data.user.email}.</CardDescription>
      <ResetPasswordForm />
    </>
  );
}

/** Reached from the reset email (via /auth/callback, which signs the parent in for this). */
export default function ResetPasswordPage() {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Choose a new password</CardTitle>
      </CardHeader>
      <CardContent>
        <Suspense fallback={<div className="flex justify-center py-10"><Spinner /></div>}>
          <Reset />
        </Suspense>
      </CardContent>
    </Card>
  );
}
