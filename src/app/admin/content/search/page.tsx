import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { SearchForm } from "@/features/content/components/search-form";
import { getIngestionCapabilities } from "@/features/content/ingestion/run";
import { formatTimestamp, videoLinkAt } from "@/features/content/ingestion/transcript";
import { getCatalog } from "@/features/content/queries";
import { getChapterContent, searchContent } from "@/features/content/retrieval";
import { CONTENT_GRADES } from "@/features/content/schema";
import { requireAdmin } from "@/lib/auth/admin";
import { createAdminClient } from "@/lib/supabase/admin";

export const metadata: Metadata = { title: "Retrieval test" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
const uuid = (v: string | string[] | undefined) => {
  const s = str(v);
  return s && UUID.test(s) ? s : undefined;
};

function Reference({ chapter, topic, pageStart, pageEnd }: { chapter: string | null; topic: string | null; pageStart: number | null; pageEnd: number | null }) {
  return (
    <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
      {chapter ? <Badge tone="brand">{chapter}</Badge> : <Badge>No chapter</Badge>}
      {topic ? <Badge>{topic}</Badge> : null}
      {pageStart !== null ? <span>{pageStart === pageEnd || pageEnd === null ? `p. ${pageStart}` : `pp. ${pageStart}–${pageEnd}`}</span> : null}
    </div>
  );
}

async function Results({ searchParams }: { searchParams: PageProps<"/admin/content/search">["searchParams"] }) {
  await requireAdmin("/admin/content/search");
  const params = await searchParams;
  const catalog = await getCatalog();
  const capabilities = getIngestionCapabilities();

  const gradeParam = Number(str(params.grade));
  const grade = (CONTENT_GRADES as readonly number[]).includes(gradeParam) ? gradeParam : CONTENT_GRADES[0];
  const subject = uuid(params.subject);
  const chapter = uuid(params.chapter);
  const topic = uuid(params.topic);
  const q = str(params.q)?.trim().slice(0, 500) ?? "";
  const mode = str(params.mode) === "keyword" ? "keyword" : "hybrid";
  const submitted = "grade" in params;
  const academic = createAdminClient().schema("academic");

  let body: React.ReactNode = null;
  if (submitted && chapter && !q) {
    const rows = await getChapterContent(academic, { gradeId: grade, chapterId: chapter, topicId: topic });
    body =
      rows.length === 0 ? (
        <Alert>No published content for this chapter in Class {grade}.</Alert>
      ) : (
        <>
          <p className="mb-3 text-sm text-muted-foreground">
            Exact content of chapter {rows[0].chapter_number}: {rows[0].chapter_title} — {rows.length} chunks in reading order.
          </p>
          <ol className="flex flex-col gap-3">
            {rows.map((r) => (
              <li key={r.chunk_id}>
                <Card>
                  <CardContent className="p-4">
                    <Reference
                      chapter={`Ch ${r.chapter_number}: ${r.chapter_title}`}
                      topic={r.topic_number !== null ? `${r.chapter_number}.${r.topic_number} ${r.topic_title}` : null}
                      pageStart={r.page_start}
                      pageEnd={r.page_end}
                    />
                    <p className="mt-2 text-sm whitespace-pre-line">{r.content}</p>
                    <p className="mt-2 text-xs text-muted-foreground">{r.document_title}</p>
                  </CardContent>
                </Card>
              </li>
            ))}
          </ol>
        </>
      );
  } else if (submitted && q) {
    let outcome: Awaited<ReturnType<typeof searchContent>> | { error: string };
    try {
      outcome = await searchContent(academic, { gradeId: grade, subjectId: subject, chapterId: chapter, topicId: topic, query: q, mode, limit: 10 });
    } catch (error) {
      outcome = { error: error instanceof Error ? error.message : "Search failed." };
    }
    if ("error" in outcome) {
      body = <Alert tone="error">{outcome.error}</Alert>;
    } else {
      const { results, mode: used } = outcome;
      body =
        results.length === 0 ? (
          <Alert>No matching content in Class {grade}.</Alert>
        ) : (
          <>
            <p className="mb-3 text-sm text-muted-foreground">
              {results.length} result{results.length === 1 ? "" : "s"} from Class {grade} only · {used === "hybrid" ? "semantic + keyword" : "keyword"} ranking
            </p>
            <ol className="flex flex-col gap-3">
              {results.map((r, i) => (
                <li key={r.chunk_id}>
                  <Card>
                    <CardContent className="p-4">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <Reference
                          chapter={r.chapter_number !== null ? `Ch ${r.chapter_number}: ${r.chapter_title}` : null}
                          topic={r.topic_number !== null ? `${r.chapter_number}.${r.topic_number} ${r.topic_title}` : null}
                          pageStart={r.page_start}
                          pageEnd={r.page_end}
                        />
                        <span className="text-xs text-muted-foreground tabular-nums">
                          #{i + 1}
                          {r.similarity !== null ? ` · similarity ${r.similarity.toFixed(3)}` : ""}
                          {r.keyword_rank !== null ? ` · keyword ${r.keyword_rank.toFixed(3)}` : ""}
                        </span>
                      </div>
                      <p className="text-sm whitespace-pre-line">{r.content}</p>
                      <p className="mt-2 text-xs text-muted-foreground">
                        Class {r.grade_id} · {r.subject_name} ·{" "}
                        <Link href={`/admin/content/${r.document_id}`} className="hover:underline">
                          {r.document_title}
                        </Link>
                        {r.media_url ? (
                          <>
                            {" · "}
                            <a href={videoLinkAt(r.media_url, r.start_seconds)} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-600 hover:underline">
                              ▶ Watch{r.start_seconds !== null ? ` from ${formatTimestamp(r.start_seconds)}` : ""}
                            </a>
                          </>
                        ) : null}
                      </p>
                    </CardContent>
                  </Card>
                </li>
              ))}
            </ol>
          </>
        );
    }
  }

  return (
    <>
      <Card className="mb-6">
        <CardContent className="p-5">
          <SearchForm
            catalog={catalog}
            initial={{ grade, subject, chapter, topic, q, mode }}
            vectorsAvailable={capabilities.embeddings}
          />
        </CardContent>
      </Card>
      {body}
    </>
  );
}

export default function RetrievalTestPage(props: PageProps<"/admin/content/search">) {
  return (
    <>
      <PageHeader
        title="Retrieval test"
        description="Check what a child of a given grade would receive. Results never include other grades."
      />
      <Suspense fallback={<Spinner />}>
        <Results searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}
