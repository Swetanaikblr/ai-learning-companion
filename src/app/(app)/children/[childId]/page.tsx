import { RemoveChild } from "@/features/children/components/remove-child";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft, SearchX } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Spinner } from "@/components/ui/spinner";
import { ChildEditor } from "@/features/children/components/child-editor";
import { BOARDS } from "@/features/children/options";
import { getChildDetail, listSubjectOptions } from "@/features/children/queries";
import { requireParent } from "@/lib/auth/parent";

export const metadata: Metadata = { title: "Child profile" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function ChildProfile({ params, searchParams }: PageProps<"/children/[childId]">) {
  const [{ childId }, query, ctx] = await Promise.all([params, searchParams, requireParent()]);
  // Same message for malformed ids and for children of other families (RLS returns nothing).
  const [detail, subjects] = UUID.test(childId)
    ? await Promise.all([getChildDetail(ctx.supabase, ctx.family.id, childId), listSubjectOptions(ctx.supabase)])
    : [null, []];
  if (!detail) {
    return (
      <EmptyState
        icon={SearchX}
        title="Child not found"
        description="This profile doesn't exist or isn't part of your family."
        action={<Link href="/dashboard" className={buttonVariants()}>Back to your family</Link>}
      />
    );
  }

  const { child } = detail;
  const name = child.display_name || child.first_name;

  return (
    <>
      <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-center">
        <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-brand-50 text-4xl dark:bg-brand-950/50" aria-hidden>
          {child.avatar_emoji}
        </span>
        <div className="flex-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            {child.first_name} {child.last_name}
          </h1>
          <div className="mt-1 flex flex-wrap gap-2">
            <Badge tone="brand">Class {child.grade_id}</Badge>
            <Badge>{BOARDS.find((b) => b.value === child.board)?.label}</Badge>
            {child.school_name ? <Badge>{child.school_name}</Badge> : null}
            <Badge tone={detail.hasPin ? "success" : "warning"}>{detail.hasPin ? "PIN set" : "No PIN"}</Badge>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={`/children/${child.id}/videos`} className={buttonVariants({ variant: "secondary" })}>
            🎬 Videos
          </Link>
          <Link href={`/children/${child.id}/materials`} className={buttonVariants({ variant: "secondary" })}>
            📄 Materials
          </Link>
          <Link href={`/children/${child.id}/apps`} className={buttonVariants({ variant: "secondary" })}>
            🎛️ Apps & limits
          </Link>
          <Link href={`/children/${child.id}/tests`} className={buttonVariants({ variant: "secondary" })}>
            📝 Tests
          </Link>
          <Link href={`/children/${child.id}/progress`} className={buttonVariants()}>
            📊 Learning dashboard
          </Link>
        </div>
      </div>

      {query.created ? (
        <Alert tone="success" className="mb-6">
          {name}&apos;s profile is ready! To let {name} sign in, open <strong>Kids mode</strong> from the dashboard on the device they use.
        </Alert>
      ) : null}

      <ChildEditor detail={detail} subjects={subjects} initialTab={typeof query.tab === "string" ? query.tab : undefined} />
      <section className="mt-8 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface p-5">
        <div>
          <h2 className="text-lg font-semibold">What {name} does and asks in the app</h2>
          <p className="text-sm text-muted-foreground">Time per module, questions asked, chapters studied and understanding, all on the learning dashboard.</p>
        </div>
        <Link href={`/children/${child.id}/progress`} className={buttonVariants({ variant: "secondary" })}>
          Open dashboard
        </Link>
      </section>
      <section className="mt-8 border-t border-border pt-5">
        <RemoveChild childId={child.id} firstName={child.first_name} />
      </section>
    </>
  );
}

export default function ChildPage(props: PageProps<"/children/[childId]">) {
  return (
    <>
      <Link href="/dashboard" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> All children
      </Link>
      <Suspense fallback={<Spinner />}>
        <ChildProfile {...props} />
      </Suspense>
    </>
  );
}
