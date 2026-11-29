import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft, FileText } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Spinner } from "@/components/ui/spinner";
import { TestActions } from "@/features/tests/components/test-actions";
import { getTest } from "@/features/tests/server";
import { requireParent } from "@/lib/auth/parent";

export const metadata: Metadata = { title: "Test" };
export const maxDuration = 120;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SECTION: Record<string, string> = { A: "Section A · objective (1 mark each)", B: "Section B · short answers", C: "Section C · long answers (5 marks each)" };

async function TestView({ params }: PageProps<"/children/[childId]/tests/[testId]">) {
  const [{ childId, testId }, ctx] = await Promise.all([params, requireParent()]);
  const current = UUID.test(childId) && UUID.test(testId) ? await getTest(ctx, childId, testId).catch(() => null) : null;
  if (!current) return <EmptyState icon={FileText} title="Test not found" description="This test doesn't exist or isn't for your child." />;
  const { test, meta, questions } = current;
  const { data: submission } = await ctx.supabase.from("subjective_submissions").select("status").eq("test_id", test.id).maybeSingle();
  const taken = Boolean(submission && submission.status !== "draft");
  return (
    <div className="grid gap-6 lg:grid-cols-[3fr_2fr]">
      <div className="flex flex-col gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{meta.title}</h1>
          <p className="text-sm text-muted-foreground">
            {meta.childName} · Class {meta.grade} · {meta.subject} · {meta.totalMarks} marks · {meta.minutes} minutes
          </p>
          <p className="mt-1 text-xs text-muted-foreground">{meta.chapters.join(" · ")}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {test.status === "assigned" && test.scheduled_at ? (
              <Badge tone="brand">Exam {new Date(test.scheduled_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</Badge>
            ) : (
              <Badge tone="warning">Not scheduled yet</Badge>
            )}
            {test.print_ready_at ? <Badge tone="success">Printed</Badge> : null}
          </div>
        </div>
        <Card>
          <CardHeader>
            <CardTitle>Question paper preview</CardTitle>
          </CardHeader>
          <CardContent className="p-5">
            <ol className="flex flex-col gap-4">
              {questions.map((q, i) => {
                // A section heading before the first question of each section.
                const header = i === 0 || questions[i - 1].section !== q.section ? (SECTION[q.section] ?? `Section ${q.section}`) : null;
                return (
                  <li key={q.position}>
                    {header ? <p className="mb-2 rounded-md bg-muted px-3 py-1.5 text-xs font-semibold">{header}</p> : null}
                    <div className="flex gap-3 text-sm">
                      <span className="font-semibold">Q{q.position}:</span>
                      <div className="flex-1">
                        <p className="whitespace-pre-line">{q.prompt}</p>
                        {q.options.length ? (
                          <ol className="mt-1 grid gap-x-4 text-muted-foreground sm:grid-cols-2">
                            {q.options.map((o, i) => (
                              <li key={i}>
                                ({"abcd"[i]}) {o}
                              </li>
                            ))}
                          </ol>
                        ) : null}
                        <details className="mt-1 text-xs text-muted-foreground">
                          <summary className="cursor-pointer">Model answer</summary>
                          <p className="mt-1 whitespace-pre-line">{q.modelAnswer}</p>
                        </details>
                      </div>
                      <span className="shrink-0 text-xs text-muted-foreground">[{q.marks}]</span>
                    </div>
                  </li>
                );
              })}
            </ol>
          </CardContent>
        </Card>
      </div>
      <div className="lg:sticky lg:top-6 lg:self-start">
        <TestActions
          childId={childId}
          testId={test.id}
          childName={meta.childName}
          printed={Boolean(test.print_ready_at)}
          scheduledAt={test.scheduled_at}
          minutes={meta.minutes}
          taken={taken}
        />
      </div>
    </div>
  );
}

export default function TestPage(props: PageProps<"/children/[childId]/tests/[testId]">) {
  return (
    <>
      <Suspense>
        <Back {...props} />
      </Suspense>
      <Suspense fallback={<Spinner />}>
        <TestView {...props} />
      </Suspense>
    </>
  );
}

async function Back({ params }: PageProps<"/children/[childId]/tests/[testId]">) {
  const { childId } = await params;
  return (
    <Link href={`/children/${childId}/tests`} className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="h-4 w-4" /> All tests
    </Link>
  );
}
