import { IntroCard } from "@/features/guide/components/intro-card";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft, FileText, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Spinner } from "@/components/ui/spinner";
import { listTests } from "@/features/tests/server";
import { requireParent } from "@/lib/auth/parent";

export const metadata: Metadata = { title: "Tests" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function status(t: Awaited<ReturnType<typeof listTests>>[number], timeZone: string) {
  const raw = t.subjective_submissions as unknown;
  const sub = (Array.isArray(raw) ? raw[0] : raw) as { status: string; stage: string; total_marks_awarded: number | null } | null | undefined;
  if (sub?.stage === "marked") return { label: `Marked: ${sub.total_marks_awarded ?? 0}/${t.total_marks}`, tone: "success" as const };
  if (sub?.stage === "writing") return { label: "Taking the test now", tone: "brand" as const };
  if (sub?.stage === "uploading") return { label: "Uploading answers", tone: "brand" as const };
  if (sub && ["reading", "checking", "marking"].includes(sub.stage)) return { label: "Being marked", tone: "brand" as const };
  if (t.status === "assigned" && t.scheduled_at) return { label: `Exam ${new Date(t.scheduled_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone })}`, tone: "brand" as const };
  return { label: "Paper ready: print & schedule", tone: "warning" as const };
}

async function Tests({ params }: PageProps<"/children/[childId]/tests">) {
  const [{ childId }, ctx] = await Promise.all([params, requireParent()]);
  const { data: child } = UUID.test(childId) ? await ctx.supabase.from("child_profiles").select("id, first_name, display_name").eq("id", childId).eq("family_id", ctx.family.id).maybeSingle() : { data: null };
  if (!child) return <EmptyState icon={FileText} title="Child not found" description="This profile isn't part of your family." />;
  const tests = await listTests(ctx, child.id);
  const name = child.display_name || child.first_name;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex-1">
          <h1 className="text-2xl font-semibold tracking-tight">{name}&apos;s tests</h1>
          <p className="text-sm text-muted-foreground">Testing buddy: AI question papers from the chapters you choose, printed at home and marked by the AI.</p>
        </div>
        <Link href={`/children/${child.id}/tests/new`} className={buttonVariants()}>
          <Plus className="h-4 w-4" /> New test
        </Link>
      </div>
      <IntroCard guide="tests" audience="parent" />
      {tests.length ? (
        <div className="flex flex-col gap-3">
          {tests.map((t) => {
            const s = status(t, ctx.family.timezone || "Asia/Kolkata");
            return (
              <Link key={t.id} href={`/children/${child.id}/tests/${t.id}`} className="group rounded-xl focus-visible:outline-2 focus-visible:outline-brand-600">
                <Card className="transition-shadow group-hover:shadow-md">
                  <CardContent className="flex flex-wrap items-center gap-3 p-4">
                    <FileText className="h-5 w-5 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{t.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {t.total_marks} marks · {t.duration_minutes} minutes · created {new Date(t.created_at).toLocaleDateString("en-IN", { dateStyle: "medium" })}
                      </p>
                    </div>
                    <Badge tone={s.tone}>{s.label}</Badge>
                  </CardContent>
                </Card>
              </Link>
            );
          })}
        </div>
      ) : (
        <EmptyState
          icon={FileText}
          title="No tests yet"
          description={`Create a question paper for ${name}: pick a subject, chapters and marks.`}
          action={<Link href={`/children/${child.id}/tests/new`} className={buttonVariants()}>Create the first test</Link>}
        />
      )}
    </div>
  );
}

export default function TestsPage(props: PageProps<"/children/[childId]/tests">) {
  return (
    <>
      <Suspense>
        <BackLink {...props} />
      </Suspense>
      <Suspense fallback={<Spinner />}>
        <Tests {...props} />
      </Suspense>
    </>
  );
}

async function BackLink({ params }: PageProps<"/children/[childId]/tests">) {
  const { childId } = await params;
  return (
    <Link href={`/children/${childId}`} className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="h-4 w-4" /> Back to profile
    </Link>
  );
}
