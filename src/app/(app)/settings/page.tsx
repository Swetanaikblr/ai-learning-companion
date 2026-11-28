import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { SubmitButton } from "@/components/ui/submit-button";
import { signOut } from "@/features/auth/actions";
import { revokeDevice } from "@/features/children/actions";
import { requireParent } from "@/lib/auth/parent";

export const metadata: Metadata = { title: "Settings" };

const formatDate = (value: string | null) =>
  value ? new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value)) : "Never";

async function SettingsContent() {
  const ctx = await requireParent();
  const { data: devices } = await ctx.supabase
    .from("child_access_devices")
    .select("id, label, created_at, last_used_at, expires_at, revoked_at")
    .eq("family_id", ctx.family.id)
    .order("created_at", { ascending: false });

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Account</CardTitle>
          <CardDescription>Signed in as {ctx.email}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-1 text-sm">
          <p><span className="text-muted-foreground">Name:</span> {ctx.fullName}</p>
          <p><span className="text-muted-foreground">Family:</span> {ctx.family.name}</p>
          <form action={signOut} className="mt-4">
            <SubmitButton variant="secondary" pendingText="Signing out…">Sign out</SubmitButton>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Kids mode devices</CardTitle>
          <CardDescription>Devices where your children can open their profile with a PIN. Revoke a device you no longer use.</CardDescription>
        </CardHeader>
        <CardContent>
          {devices?.length ? (
            <ul className="divide-y divide-border">
              {devices.map((device) => {
                const expired = new Date(device.expires_at) < new Date();
                const active = !device.revoked_at && !expired;
                return (
                  <li key={device.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="font-medium">{device.label}</p>
                      <p className="text-xs text-muted-foreground">
                        Added {formatDate(device.created_at)} · Last used {formatDate(device.last_used_at)}
                      </p>
                    </div>
                    {active ? (
                      <form action={revokeDevice}>
                        <input type="hidden" name="deviceId" value={device.id} />
                        <SubmitButton variant="danger" size="sm" pendingText="Revoking…">Revoke</SubmitButton>
                      </form>
                    ) : (
                      <Badge>{device.revoked_at ? "Revoked" : "Expired"}</Badge>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No devices yet. Open Kids mode from the dashboard to add one.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" description="Your account and Kids mode devices." />
      <Suspense fallback={<Spinner />}>
        <SettingsContent />
      </Suspense>
    </>
  );
}
