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
import { GettingStarted } from "@/features/guide/components/getting-started";
import { Tour, TourButton } from "@/features/guide/components/tour";
import type { ParentContext } from "@/lib/auth/parent";
import { listChildren } from "@/features/children/queries";
import { countRecentConcerns } from "@/features/tutor/parent";
import { requireParent } from "@/lib/auth/parent";

export const metadata: Metadata = { title: "Dashboard" };

async function FamilyOverview({ searchParams }: PageProps<"/dashboard">) {
  const [ctx, query] = await Promise.all([requireParent(), searchParams]);
  const [children, { data: removed }, setup] = await Promise.all([
    listChildren(ctx.supabase, ctx.family.id),
    ctx.supabase.from("child_profiles").select("id, first_name, display_name, deleted_at").eq("family_id", ctx.family.id).not("deleted_at", "is", null).order("deleted_at", { ascending: false }),
    setupProgress(ctx),
  ]);
  const concerns = await countRecentConcerns(ctx.supabase, children.map((c) => c.id));
  const firstName = ctx.fullName?.split(" ")[0];

  return (
    <>
      <PageHeader
        title={firstName ? `Hi ${firstName} 👋` : "Your family"}
        description={ctx.family.name}
        actions={
          <div className="flex items-center gap-3">
            <TourButton id="parent-home" />
            <Link href="/children/new" className={buttonVariants()}>
              <Plus className="h-4 w-4" /> Add child
            </Link>
          </div>
        }
      />

      {children.length ? (
        <GettingStarted
          steps={[
            { key: "child", label: "Add your child", hint: "Grade, subjects and timetable.", href: "/children/new", done: children.length > 0 },
            { key: "pin", label: "Set a PIN for Kids mode", hint: "Open the child's profile, then PIN.", href: children[0] ? `/children/${children[0].id}?tab=access` : "/dashboard", done: children.some((c) => c.hasPin) },
            { key: "materials", label: "Add school notes", hint: "PDFs or notebook photos, by subject.", href: "/materials", done: setup.materials },
            { key: "videos", label: "Pick videos", hint: "Search YouTube or paste links, then tick.", href: "/videos", done: setup.videos },
            { key: "apps", label: "Review apps & limits", hint: "Breaks, screen time, quiet hours, games.", href: "/apps", done: setup.limits },
            { key: "test", label: "Create a practice test", hint: "The AI writes a paper to print.", href: "/tests", done: setup.tests },
            { key: "kids", label: "Open Kids mode on your child's device", hint: "Use the button at the bottom of this page.", href: "#kids-mode", done: setup.kidsMode },
          ]}
        />
      ) : null}
      <Tour
        id="parent-home"
        steps={[
          { target: "checklist", title: "Getting started", body: "Your setup checklist. Each step ticks itself off as you go." },
          { target: "child-card", title: "Your child", body: "Open a profile to change the grade, subjects, timetable, Echo's voice and the Kids mode PIN." },
          { target: "nav-progress", title: "Learning dashboard", body: "What your child did: time per subject, questions asked, understanding, quizzes, water, exercise and play." },
          { target: "nav-tests", title: "Tests", body: "The AI writes a school-style paper from the chapters you pick. Print it, schedule the exam, and the AI marks the handwriting." },
          { target: "nav-videos", title: "Videos", body: "Choose exactly what your child can watch: search YouTube, paste links or upload your own." },
          { target: "nav-materials", title: "Study materials", body: "Upload school notes and notebook photos. The AI uses them in study, homework help, oral practice and tests." },
          { target: "nav-apps", title: "Apps & limits", body: "Switch apps off, set water and exercise reminders, daily screen time, quiet hours and game time." },
          { target: "kids-mode", title: "Hand over the device", body: "Opens Kids mode on this device. Your child picks their profile and enters their PIN." },
        ]}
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
            <Link href={`/children/${child.id}`} data-tour={child === children[0] ? "child-card" : undefined} className="group rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600">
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
            <form action={openKidsMode} id="kids-mode" data-tour="kids-mode">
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

/** Which setup steps the family has done (each read with the parent's own access). */
async function setupProgress(ctx: ParentContext) {
  const count = async (q: PromiseLike<{ count: number | null }>) => ((await q).count ?? 0) > 0;
  const [materials, videos, tests, kidsMode, limits] = await Promise.all([
    count(ctx.supabase.from("family_documents").select("id", { count: "exact", head: true }).eq("family_id", ctx.family.id)),
    count(ctx.supabase.from("child_videos").select("id", { count: "exact", head: true }).eq("family_id", ctx.family.id)),
    count(ctx.supabase.from("subjective_tests").select("id", { count: "exact", head: true }).not("generated_at", "is", null)),
    count(ctx.supabase.from("child_access_devices").select("id", { count: "exact", head: true }).eq("family_id", ctx.family.id)),
    // Apps & limits reviewed: anything changed from the starting settings.
    ctx.supabase
      .from("child_preferences")
      .select("disabled_apps, exercise_reminder_minutes, water_reminder_minutes, game_minutes, game_lock_minutes, daily_screen_time_limit_minutes, quiet_hours_start")
      .then(({ data }) => (data ?? []).some((p) => p.disabled_apps.length || p.exercise_reminder_minutes !== 30 || p.water_reminder_minutes !== 30 || p.game_minutes !== 30 || p.game_lock_minutes !== 180 || p.daily_screen_time_limit_minutes || p.quiet_hours_start)),
  ]);
  return { materials, videos, tests, kidsMode, limits };
}
