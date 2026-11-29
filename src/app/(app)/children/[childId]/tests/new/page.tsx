import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft, FileText } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Spinner } from "@/components/ui/spinner";
import { NewTestForm } from "@/features/tests/components/new-test-form";
import { materialsForTests } from "@/features/materials/server";
import { paperOptions } from "@/features/tests/server";
import { requireParent } from "@/lib/auth/parent";

export const metadata: Metadata = { title: "New test" };
// Writing a paper can take up to ~30 seconds.
export const maxDuration = 120;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function NewTest({ params }: PageProps<"/children/[childId]/tests/new">) {
  const [{ childId }, ctx] = await Promise.all([params, requireParent()]);
  const { data: child } = UUID.test(childId) ? await ctx.supabase.from("child_profiles").select("id, first_name, display_name").eq("id", childId).eq("family_id", ctx.family.id).maybeSingle() : { data: null };
  if (!child) return <EmptyState icon={FileText} title="Child not found" description="This profile isn't part of your family." />;
  const [subjects, materials] = await Promise.all([paperOptions(ctx, child.id), materialsForTests(ctx, child.id)]);
  const name = child.display_name || child.first_name;
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">New test for {name}</h1>
        <p className="text-sm text-muted-foreground">Choose what the test covers. The AI writes a school-style question paper you can print.</p>
      </div>
      {subjects.length ? (
        <Card className="max-w-3xl">
          <CardContent className="p-6">
            <NewTestForm childId={child.id} childName={name} subjects={subjects} materials={materials} />
          </CardContent>
        </Card>
      ) : (
        <EmptyState icon={FileText} title="No books for this class yet" description="Tests are written from the textbooks in the library. Add books for this class first." />
      )}
    </div>
  );
}

export default function NewTestPage(props: PageProps<"/children/[childId]/tests/new">) {
  return (
    <>
      <Suspense>
        <Back {...props} />
      </Suspense>
      <Suspense fallback={<Spinner />}>
        <NewTest {...props} />
      </Suspense>
    </>
  );
}

async function Back({ params }: PageProps<"/children/[childId]/tests/new">) {
  const { childId } = await params;
  return (
    <Link href={`/children/${childId}/tests`} className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="h-4 w-4" /> All tests
    </Link>
  );
}
