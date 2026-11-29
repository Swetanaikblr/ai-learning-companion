import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Plus, Sparkles, Users } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Spinner } from "@/components/ui/spinner";
import { SubmitButton } from "@/components/ui/submit-button";
import { openKidsMode } from "@/features/children/actions";
import { RestoreChild } from "@/features/children/components/remove-child";
import { listChildren } from "@/features/children/queries";
import { countRecentConcerns } from "@/features/tutor/parent";
import { requireParent } from "@/lib/auth/parent";

export const metadata: Metadata = { title: "Dashboard" };

async function FamilyOverview({ searchParams }: PageProps<"/dashboard">) {
  const [ctx, query] = await Promise.all([requireParent(), searchParams]);
  const [children, { data: removed }] = await Promise.all([
    listChildren(ctx.supabase, ctx.family.id),
    ctx.supabase.from("child_profiles").select("id, first_name, display_name, deleted_at").eq("family_id", ctx.family.id).not("deleted_at", "is", null).order("deleted_at", { ascending: false }),
  ]);
  const concerns = await countRecentConcerns(ctx.supabase, children.map((c) => c.id));
  const firstName = ctx.fullName?.split(" ")[0];

  return (
    <>
      <PageHeader
        title={firstName ? `Hi ${firstName} 👋` : "Your family"}
        description={ctx.family.name}
        actions={
          <Link href="/children/new" className={buttonVariants()}>
            <Plus className="h-4 w-4" /> Add child
          </Link>
        }
      />

      {query.removed ? <Alert tone="success" className="mb-4">Profile removed. Nothing was deleted; you can restore it below any time.</Alert> : null}
      {query.password === "updated" ? <Alert tone="success" className="mb-4">Your password has been changed.</Alert> : null}

      {children.length === 0 ? (
        <EmptyState
          icon={Users}
          title="Add your first child"
          description="Create a profile with their grade, subjects, timetable and interests. It takes about 3 minutes."
          action={
            <Link href="/children/new" className={buttonVariants()}>
              <Plus className="h-4 w-4" /> Add a child
            </Link>
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {children.map((child) => (
            <div key={child.id} className="flex flex-col gap-2">
            <Link href={`/children/${child.id}`} className="group rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600">
              <Card className="h-full transition-shadow group-hover:shadow-md">
                <CardContent className="flex items-start gap-4">
                  <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-3xl dark:bg-brand-950/50" aria-hidden>
                    {child.avatar_emoji}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-lg font-semibold">{child.display_name || child.first_name}</p>
                    <p className="text-sm text-muted-foreground">
                      Class {child.grade_id} · {child.board} · {child.subjectCount} subject{child.subjectCount === 1 ? "" : "s"}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {child.hasPin ? <Badge tone="success">Ready for Kids mode</Badge> : <Badge tone="warning">Set a PIN</Badge>}
                      {concerns[child.id] ? (
                        <Badge tone="danger">
                          ⚠ {concerns[child.id]} chat{concerns[child.id] === 1 ? "" : "s"} to look at
                        </Badge>
                      ) : null}
                    </div>
                  </div>
                </CardContent>
              </Card>
            </Link>
            <div className="grid grid-cols-2 gap-2">
              <Link href={`/children/${child.id}/progress`} className={buttonVariants({ variant: "secondary", size: "sm" })}>
                📊 Learning dashboard
              </Link>
              <Link href={`/children/${child.id}/tests`} className={buttonVariants({ variant: "secondary", size: "sm" })}>
                📝 Tests
              </Link>
              <Link href={`/children/${child.id}/videos`} className={buttonVariants({ variant: "secondary", size: "sm" })}>
                🎬 Videos
              </Link>
              <Link href={`/children/${child.id}/materials`} className={buttonVariants({ variant: "secondary", size: "sm" })}>
                📄 Materials
              </Link>
            </div>
            </div>
          ))}
        </div>
      )}

      {children.some((c) => c.hasPin) ? (
        <Card className="mt-8 overflow-hidden border-amber-200 bg-gradient-to-r from-amber-50 to-pink-50 dark:border-amber-900 dark:from-amber-950/30 dark:to-pink-950/20">
          <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <Sparkles className="h-8 w-8 shrink-0 text-amber-500" aria-hidden />
            <div className="flex-1">
              <p className="font-semibold">Hand this device to your child</p>
              <p className="text-sm text-muted-foreground">
                Kids mode signs you out here and shows your children&apos;s avatars. Each child opens their profile with their PIN.
                You can revoke the device any time in Settings.
              </p>
            </div>
            <form action={openKidsMode}>
              <input type="hidden" name="label" value="Family device" />
              <SubmitButton variant="primary" pendingText="Opening…">Open Kids mode</SubmitButton>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {removed?.length ? (
        <section className="mt-8">
          <h2 className="mb-2 text-sm font-semibold text-muted-foreground">Removed profiles</h2>
          <ul className="flex flex-col gap-2">
            {removed.map((r) => (
              <RestoreChild key={r.id} childId={r.id} name={r.display_name || r.first_name} removedOn={new Date(r.deleted_at!).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: ctx.family.timezone || "Asia/Kolkata" })} />
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

export default function DashboardPage(props: PageProps<"/dashboard">) {
  return (
    <Suspense fallback={<div className="flex justify-center py-20"><Spinner /></div>}>
      <FamilyOverview {...props} />
    </Suspense>
  );
}
