import { IntroCard } from "@/features/guide/components/intro-card";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft, FileText } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Spinner } from "@/components/ui/spinner";
import { MaterialForm } from "@/features/materials/components/material-form";
import { MaterialList } from "@/features/materials/components/material-list";
import { MaterialError, listMaterials, materialOptions } from "@/features/materials/server";
import { requireParent } from "@/lib/auth/parent";

export const metadata: Metadata = { title: "Study materials" };
// Reading photos of notebook pages with the AI can take up to a minute.
export const maxDuration = 120;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function Materials({ params }: PageProps<"/children/[childId]/materials">) {
  const [{ childId }, ctx] = await Promise.all([params, requireParent()]);
  const loaded = UUID.test(childId)
    ? await Promise.all([materialOptions(ctx, childId), listMaterials(ctx, childId)]).catch((e) => {
        if (e instanceof MaterialError) return null;
        throw e;
      })
    : null;
  if (!loaded) return <EmptyState icon={FileText} title="Child not found" description="This profile isn't part of your family." />;
  const [{ child, subjects, collections }, items] = loaded;
  const name = child.display_name || child.first_name;
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{name}&apos;s study materials</h1>
        <p className="text-sm text-muted-foreground">
          School notes, {name}&apos;s notebook, worksheets, test portions and reference books. The AI reads them, uses them in Homework help, and you can include them when writing a test.
        </p>
      </div>
      <IntroCard guide="materials" audience="parent" />
      <Card>
        <CardHeader>
          <CardTitle>Add material</CardTitle>
          <CardDescription>Upload files (photos of notebook pages are read by the AI) or save a link. Tag it with a chapter, or a group like &ldquo;Unit test 1&rdquo;.</CardDescription>
        </CardHeader>
        <CardContent className="p-5">
          <MaterialForm childId={child.id} childName={name} subjects={subjects} collections={collections} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Materials</CardTitle>
          <CardDescription>Private to your family. Links are kept for reference; the AI can only read uploaded files.</CardDescription>
        </CardHeader>
        <CardContent className="p-5">
          <MaterialList childId={child.id} items={items} />
        </CardContent>
      </Card>
    </div>
  );
}

export default function MaterialsPage(props: PageProps<"/children/[childId]/materials">) {
  return (
    <>
      <Suspense>
        <Back {...props} />
      </Suspense>
      <Suspense fallback={<Spinner />}>
        <Materials {...props} />
      </Suspense>
    </>
  );
}

async function Back({ params }: PageProps<"/children/[childId]/materials">) {
  const { childId } = await params;
  return (
    <Link href={`/children/${childId}`} className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="h-4 w-4" /> Back to profile
    </Link>
  );
}
