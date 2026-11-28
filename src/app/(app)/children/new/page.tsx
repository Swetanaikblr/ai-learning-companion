import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { Spinner } from "@/components/ui/spinner";
import { ChildWizard } from "@/features/children/components/child-wizard";
import { listSubjectOptions } from "@/features/children/queries";
import { requireParent } from "@/lib/auth/parent";

export const metadata: Metadata = { title: "Add a child" };

async function Wizard({ searchParams }: { searchParams: PageProps<"/children/new">["searchParams"] }) {
  const ctx = await requireParent();
  const [subjects, params] = await Promise.all([listSubjectOptions(ctx.supabase), searchParams]);
  return (
    <>
      {params.welcome ? (
        <Alert tone="success" className="mx-auto mb-6 max-w-3xl">
          Welcome to {ctx.family.name}! Let&apos;s add your first child.
        </Alert>
      ) : null}
      <ChildWizard subjects={subjects} />
    </>
  );
}

export default function NewChildPage(props: PageProps<"/children/new">) {
  return (
    <>
      <PageHeader title="Add a child" description="Six quick steps. You can change everything later." />
      <Suspense fallback={<Spinner />}>
        <Wizard searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}
