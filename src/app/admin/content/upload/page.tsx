import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { UploadForm } from "@/features/content/components/upload-form";
import { getIngestionCapabilities } from "@/features/content/ingestion/run";
import { getCatalog } from "@/features/content/queries";
import { requireAdmin } from "@/lib/auth/admin";

export const metadata: Metadata = { title: "Upload content" };
// Processing starts in the background (after()) and may run for several minutes.
export const maxDuration = 300;

async function Upload() {
  await requireAdmin("/admin/content/upload");
  const catalog = await getCatalog();
  const { ocr, embeddings } = getIngestionCapabilities();
  return (
    <Card className="max-w-3xl">
      <CardContent className="p-6">
        <UploadForm catalog={catalog} capabilities={{ ocr, embeddings }} />
      </CardContent>
    </Card>
  );
}

export default function UploadPage() {
  return (
    <>
      <Link href="/admin/content" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Content library
      </Link>
      <PageHeader title="Upload content" description="Add a textbook, chapter, notes or worksheet. Duplicates are detected automatically." />
      <Suspense fallback={<Spinner />}>
        <Upload />
      </Suspense>
    </>
  );
}
