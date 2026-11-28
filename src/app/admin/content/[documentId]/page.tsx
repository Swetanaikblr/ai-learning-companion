import type { Metadata } from "next";
import { formatTimestamp, videoLinkAt } from "@/features/content/ingestion/transcript";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AlertCircle, AlertTriangle, ArrowLeft, Info } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { AutoRefresh, StatusBadge } from "@/features/content/components/status";
import { stageLabel } from "@/features/content/stages";
import { UploadForm } from "@/features/content/components/upload-form";
import { ArchiveButton, VersionActions } from "@/features/content/components/version-actions";
import { getIngestionCapabilities } from "@/features/content/ingestion/run";
import { getCatalog, getDocumentDetail } from "@/features/content/queries";
import { requireAdmin } from "@/lib/auth/admin";
import { cn } from "@/lib/utils/cn";

export const metadata: Metadata = { title: "Content document" };
// Retry and re-upload start processing in the background (after()).
export const maxDuration = 300;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const dateTime = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });
const time = new Intl.DateTimeFormat("en-IN", { timeStyle: "medium", timeZone: "Asia/Kolkata" });

function pages(start: number | null, end: number | null) {
  if (start === null) return null;
  return start === end || end === null ? `p. ${start}` : `pp. ${start}–${end}`;
}

const LOG_ICON = { info: Info, warn: AlertTriangle, error: AlertCircle } as const;

async function DocumentView({ params, searchParams }: PageProps<"/admin/content/[documentId]">) {
  const { documentId } = await params;
  await requireAdmin(`/admin/content/${documentId}`);
  if (!UUID.test(documentId)) notFound();
  const query = await searchParams;
  const versionParam = typeof query.version === "string" && UUID.test(query.version) ? query.version : undefined;

  const [detail, catalog] = await Promise.all([getDocumentDetail(documentId, versionParam), getCatalog()]);
  if (!detail) notFound();
  const { document: doc, versions, selected, logs, chunks } = detail;
  const capabilities = getIngestionCapabilities();
  const busy = versions.some((v) => v.status === "processing" || v.status === "pending");

  return (
    <>
      <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-sm text-muted-foreground">
            {doc.board_code} › {detail.gradeName} › {doc.subjects?.name}
            {doc.chapters ? ` › Chapter ${doc.chapters.chapter_number}: ${doc.chapters.title}` : ""}
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">{doc.title}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <StatusBadge status={doc.archived_at ? "archived" : doc.current_version_id ? "ready" : doc.status} />
            <Badge>{doc.document_type.replace("_", " ")}</Badge>
            <Badge>{doc.language === "hi" ? "Hindi" : "English"}</Badge>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Source: {doc.source ?? "—"} · Licence: {doc.license ?? "—"}
          </p>
          {doc.media_url ? (
            <p className="mt-1 text-xs">
              <a href={doc.media_url} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-600 hover:underline">
                ▶ Watch the video
              </a>
            </p>
          ) : null}
        </div>
        <ArchiveButton documentId={doc.id} archived={Boolean(doc.archived_at)} />
      </div>

      {doc.archived_at ? (
        <Alert tone="warning" className="mb-6">
          This document is archived: children and search no longer see it. Restore it to publish it again.
        </Alert>
      ) : null}
      <AutoRefresh active={busy} />

      <Card className="mb-6 overflow-hidden">
        <CardHeader>
          <CardTitle>Versions</CardTitle>
        </CardHeader>
        <CardContent className="p-0 pt-3">
          <ul className="divide-y divide-border">
            {versions.map((v) => {
              const isCurrent = v.id === doc.current_version_id;
              const isSelected = v.id === selected?.id;
              return (
                <li key={v.id} className={cn("flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-center lg:justify-between", isSelected && "bg-muted/50")}>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={`/admin/content/${doc.id}?version=${v.id}`} className="font-medium hover:underline" aria-current={isSelected ? "true" : undefined}>
                        Version {v.version_number}
                      </Link>
                      <StatusBadge status={v.status} stage={v.stage} />
                      {isCurrent ? <Badge tone="success">Current</Badge> : null}
                    </div>
                    <p className="mt-1 truncate text-xs text-muted-foreground">
                      {v.file_name} · {dateTime.format(new Date(v.created_at))}
                      {v.page_count !== null ? ` · ${v.page_count} pages` : ""}
                      {v.ocr_page_count ? ` (${v.ocr_page_count} via OCR)` : ""}
                      {v.status === "ready" ? ` · ${v.chunk_count} chunks` : ""}
                      {v.change_note ? ` · “${v.change_note}”` : ""}
                    </p>
                    {v.status === "failed" && v.error_message ? (
                      <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                        Failed at {stageLabel(v.stage).toLowerCase()}: {v.error_message}
                      </p>
                    ) : null}
                    <p className="mt-1 font-mono text-[11px] text-muted-foreground" title="SHA-256 of the original file">
                      sha256 {v.file_sha256.slice(0, 16)}…
                    </p>
                  </div>
                  <VersionActions
                    documentId={doc.id}
                    versionId={v.id}
                    status={v.status}
                    isCurrent={isCurrent}
                    canRetry={v.status === "failed" || v.status === "pending" || v.stuck}
                  />
                </li>
              );
            })}
          </ul>
        </CardContent>
      </Card>

      {selected ? (
        <div className="mb-6 grid gap-6 xl:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Processing log · version {selected.version_number}</CardTitle>
            </CardHeader>
            <CardContent>
              {logs.length === 0 ? (
                <p className="text-sm text-muted-foreground">No log entries yet.</p>
              ) : (
                <ol className="flex flex-col gap-2 text-sm">
                  {logs.map((log) => {
                    const Icon = LOG_ICON[log.level as keyof typeof LOG_ICON] ?? Info;
                    return (
                      <li key={log.id} className="flex gap-2">
                        <Icon
                          className={cn(
                            "mt-0.5 h-4 w-4 shrink-0",
                            log.level === "error" ? "text-red-600" : log.level === "warn" ? "text-amber-600" : "text-muted-foreground",
                          )}
                          aria-label={log.level}
                        />
                        <div className="min-w-0">
                          <p>
                            <span className="mr-2 text-xs text-muted-foreground tabular-nums">{time.format(new Date(log.created_at))}</span>
                            <span className="mr-2 text-xs font-medium uppercase text-muted-foreground">{log.stage}</span>
                            {log.message}
                          </p>
                          {log.details && Object.keys(log.details as object).length > 0 ? (
                            <details className="mt-1">
                              <summary className="cursor-pointer text-xs text-muted-foreground">Details</summary>
                              <pre className="mt-1 max-h-48 overflow-auto rounded bg-muted p-2 text-xs">{JSON.stringify(log.details, null, 2)}</pre>
                            </details>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                Chunks · version {selected.version_number}
                {chunks.length >= 60 ? <span className="font-normal text-muted-foreground"> (first 60)</span> : null}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {chunks.length === 0 ? (
                <p className="text-sm text-muted-foreground">No chunks{selected.status === "ready" ? "" : " yet"}.</p>
              ) : (
                <ol className="flex max-h-[36rem] flex-col gap-3 overflow-y-auto pr-1">
                  {chunks.map((c) => {
                    const meta = (c.metadata ?? {}) as { source?: string; start_seconds?: number; end_seconds?: number };
                    return (
                      <li key={c.id} className="rounded-lg border border-border p-3">
                        <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          <span className="font-mono">#{c.chunk_index}</span>
                          {c.chapters ? <Badge tone="brand">Ch {c.chapters.chapter_number}</Badge> : <Badge>No chapter</Badge>}
                          {c.topics && c.chapters ? <Badge>{c.chapters.chapter_number}.{c.topics.topic_number} {c.topics.title}</Badge> : null}
                          {pages(c.page_start, c.page_end) ? <span>{pages(c.page_start, c.page_end)}</span> : null}
                          {typeof meta.start_seconds === "number" ? (
                            doc.media_url ? (
                              <a href={videoLinkAt(doc.media_url, meta.start_seconds)} target="_blank" rel="noopener noreferrer" className="text-brand-600 hover:underline">
                                ▶ {formatTimestamp(meta.start_seconds)}
                                {typeof meta.end_seconds === "number" ? `–${formatTimestamp(meta.end_seconds)}` : ""}
                              </a>
                            ) : (
                              <span>{formatTimestamp(meta.start_seconds)}</span>
                            )
                          ) : null}
                          <span>{c.token_count} tokens</span>
                          {meta.source === "ocr" ? <Badge tone="warning">OCR</Badge> : null}
                        </div>
                        <p className="line-clamp-4 text-sm whitespace-pre-line">{c.content}</p>
                      </li>
                    );
                  })}
                </ol>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {!doc.archived_at ? (
        <Card className="max-w-3xl">
          <CardHeader>
            <CardTitle>Upload a new version</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="mb-4 text-sm text-muted-foreground">
              The current version stays live until the new one finishes processing. You can switch back to any earlier ready version.
            </p>
            <UploadForm catalog={catalog} document={{ id: doc.id, title: doc.title }} capabilities={{ ocr: capabilities.ocr, embeddings: capabilities.embeddings }} />
          </CardContent>
        </Card>
      ) : null}
    </>
  );
}

export default function DocumentPage(props: PageProps<"/admin/content/[documentId]">) {
  return (
    <>
      <Link href="/admin/content" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Content library
      </Link>
      <Suspense fallback={<Spinner />}>
        <DocumentView {...props} />
      </Suspense>
    </>
  );
}
