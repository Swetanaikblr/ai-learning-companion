import type { Metadata } from "next";
import { Suspense } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { LoginForm } from "@/features/auth/components/login-form";

export const metadata: Metadata = { title: "Log in" };

export default function LoginPage() {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Welcome back</CardTitle>
        <CardDescription>Log in to manage your children&apos;s learning.</CardDescription>
      </CardHeader>
      <CardContent>
        {/* LoginForm reads ?next and ?error from the URL, which is request data. */}
        <Suspense fallback={<div className="flex justify-center py-10"><Spinner /></div>}>
          <LoginForm />
        </Suspense>
      </CardContent>
    </Card>
  );
}
