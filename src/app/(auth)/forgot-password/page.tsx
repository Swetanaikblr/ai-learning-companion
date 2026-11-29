import type { Metadata } from "next";
import { Suspense } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { ForgotPasswordForm } from "@/features/auth/components/forgot-password-form";

export const metadata: Metadata = { title: "Forgot password" };

async function Form({ searchParams }: PageProps<"/forgot-password">) {
  const query = await searchParams;
  return <ForgotPasswordForm expired={query.error === "expired"} />;
}

export default function ForgotPasswordPage(props: PageProps<"/forgot-password">) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Forgot your password?</CardTitle>
        <CardDescription>Enter your email and we&apos;ll send you a link to choose a new one.</CardDescription>
      </CardHeader>
      <CardContent>
        {/* The ?error flag is request data, so the form streams in. */}
        <Suspense fallback={<div className="flex justify-center py-10"><Spinner /></div>}>
          <Form {...props} />
        </Suspense>
      </CardContent>
    </Card>
  );
}
