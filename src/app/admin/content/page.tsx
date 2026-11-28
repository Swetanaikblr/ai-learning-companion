import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { FileText, Search, Upload } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Select } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { AutoRefresh, StatusBadge } from "@/features/content/components/status";
import { getIngestionCapabilities } from "@/features/content/ingestion/run";
import { getCatalog, getRepositoryOverview, listDocuments, type DocumentFilters } from "@/features/content/queries";
import { requireAdmin } from "@/lib/auth/admin";
import { cn } from "@/lib/utils/cn";

export const metadata: Metadata = { title: "Content library" };

const STATUS_FILTERS = [
  { value: "", label: "Any status" },
  { value: "ready", label: "Live" },
  { value: "processing", label: "Processing" },
  { value: "pending", label: "Queued" },
  { value: "failed", label: "Failed" },
  { value: "archived", label: "Archived" },
] as const;

const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

async function Library({ searchParams }: { searchParams: PageProps<"/admin/content">["searchParams"] }) {
  await requireAdmin("/admin/content");
  const params = await searchParams;
  const filters: DocumentFilters = {
    gradeId: Number(str(params.grade)) || undefined,
    subjectId: str(params.subject) || undefined,
    status: (str(params.status) || undefined) as DocumentFilters["status"],
    q: str(params.q)?.slice(0, 100) || undefined,
  };
  const [overview, documents, catalog] = await Promise.all([getRepositoryOverview(), listDocuments(filters), getCatalog()]);
  const capabilities = getIngestionCapabilities();
  const subjects = catalog.subjects.filter((s) => !filters.gradeId || s.grade_id === filters.gradeId);
  const processing = overview.some((g) => g.processing > 0);

  return (
    <>
      {!capabilities.embeddings ? (
        <Alert tone="warning" className="mb-6">
          <strong>VOYAGE_API_KEY is not set.</strong> New uploads will stop at the embedding step. Add the key and retry them.
        </Alert>
      ) : null}

      <section aria-label="Content by grade" className="mb-8 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {overview.map((g) => (
          <Link
            key={g.gradeId}
            href={`/admin/content?grade=${g.gradeId}`}
            className={cn("rounded-xl focus-visible:outline-2 focus-visible:outline-brand-600", filters.gradeId === g.gradeId && "ring-2 ring-brand-500")}
          >
            <Card className="h-full transition-shadow hover:shadow-md">
              <CardContent className="p-4">
                <p className="text-sm font-medium text-muted-foreground">Class {g.gradeId}</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">{g.live}</p>
                <p className="text-xs text-muted-foreground">
                  live document{g.live === 1 ? "" : "s"} · {g.chunks.toLocaleString("en-IN")} chunks
                </p>
                <div className="mt-2 flex flex-wrap gap-1">
                  {g.processing ? <StatusBadge status="processing" /> : null}
                  {g.failed ? <span className="text-xs font-medium text-red-600 dark:text-red-400">{g.failed} failed</span> : null}
                </div>
              </CardContent>
            </Card>
          </Link>
        ))}
      </section>

      <form className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center" role="search" aria-label="Filter documents">
        <Select name="grade" defaultValue={filters.gradeId ?? ""} aria-label="Grade" className="sm:w-36">
          <option value="">All grades</option>
          {catalog.grades.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </Select>
        <Select name="subject" defaultValue={filters.subjectId ?? ""} aria-label="Subject" className="sm:w-48">
          <option value="">All subjects</option>
          {subjects.map((s) => (
            <option key={s.id} value={s.id}>
              {filters.gradeId ? s.name : `Class ${s.grade_id} · ${s.name}`}
            </option>
          ))}
        </Select>
        <Select name="status" defaultValue={filters.status ?? ""} aria-label="Status" className="sm:w-40">
          {STATUS_FILTERS.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </Select>
        <Input name="q" defaultValue={filters.q ?? ""} placeholder="Search titles" aria-label="Search titles" className="sm:max-w-xs" />
        <button type="submit" className={buttonVariants({ variant: "secondary" })}>
          <Search className="h-4 w-4" /> Filter
        </button>
      </form>

      <AutoRefresh active={processing} />

      {documents.length === 0 ? (
        <EmptyState
          icon={FileText}
          title={Object.values(filters).some(Boolean) ? "No documents match these filters" : "No content yet"}
          description="Upload textbooks, notes or worksheets for grades 6 to 10. They are processed into searchable chunks automatically."
          action={
            <Link href="/admin/content/upload" className={buttonVariants()}>
              <Upload className="h-4 w-4" /> Upload content
            </Link>
          }
        />
      ) : (
        <Card className="mt-2 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="border-b border-border bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">Document</th>
                  <th scope="col" className="px-4 py-3 font-medium">Grade · Subject</th>
                  <th scope="col" className="px-4 py-3 font-medium">Status</th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">Version</th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">Pages</th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">Chunks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {documents.map((doc) => {
                  const latest = doc.latest;
                  const shown = doc.current ?? latest;
                  const latestIsNewer = latest && doc.current && latest.id !== doc.current.id && latest.status !== "ready";
                  return (
                    <tr key={doc.id} className="hover:bg-muted/40">
                      <td className="px-4 py-3">
                        <Link href={`/admin/content/${doc.id}`} className="font-medium text-foreground hover:text-brand-600 hover:underline">
                          {doc.title}
                        </Link>
                        <p className="text-xs text-muted-foreground">
                          {doc.chapters ? `Chapter ${doc.chapters.chapter_number}: ${doc.chapters.title}` : "Whole document"} · {doc.language === "hi" ? "Hindi" : "English"}
                        </p>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        Class {doc.grade_id} · {doc.subjects?.name}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-col items-start gap-1">
                          <StatusBadge status={doc.archived_at ? "archived" : doc.current ? "ready" : (latest?.status ?? doc.status)} stage={latest?.stage} />
                          {latestIsNewer ? (
                            <span className="text-xs text-muted-foreground">
                              v{latest.version_number}: <StatusBadge status={latest.status} stage={latest.stage} />
                            </span>
                          ) : null}
                          {!doc.current && latest?.status === "failed" && latest.error_message ? (
                            <span className="max-w-xs truncate text-xs text-red-600 dark:text-red-400" title={latest.error_message}>
                              {latest.error_message}
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        v{shown?.version_number ?? "–"}
                        {doc.versionCount > 1 ? <span className="text-xs text-muted-foreground"> of {doc.versionCount}</span> : null}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {shown?.page_count ?? "–"}
                        {shown?.ocr_page_count ? <span className="text-xs text-muted-foreground"> ({shown.ocr_page_count} OCR)</span> : null}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">{doc.current?.chunk_count ?? "–"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  );
}

export default function ContentLibraryPage(props: PageProps<"/admin/content">) {
  return (
    <>
      <PageHeader
        title="CBSE content library"
        description="Shared academic content for grades 6–10: Board → Grade → Subject → Chapter → Topic."
        actions={
          <Link href="/admin/content/upload" className={buttonVariants()}>
            <Upload className="h-4 w-4" /> Upload content
          </Link>
        }
      />
      <Suspense fallback={<Spinner />}>
        <Library searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}
