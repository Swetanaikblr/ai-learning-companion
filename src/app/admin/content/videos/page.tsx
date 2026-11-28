import type { Metadata } from "next";
import { Suspense } from "react";
import { PlayCircle } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Spinner } from "@/components/ui/spinner";
import { VideoLinkArchiveButton, VideoLinksForm } from "@/features/content/components/video-links-form";
import { formatTimestamp, videoLinkAt } from "@/features/content/ingestion/transcript";
import { getCatalog, listVideoLinks } from "@/features/content/queries";
import { requireAdmin } from "@/lib/auth/admin";

export const metadata: Metadata = { title: "Videos" };

async function Videos({ searchParams }: PageProps<"/admin/content/videos">) {
  await requireAdmin("/admin/content/videos");
  const params = await searchParams;
  const showArchived = params.archived === "1";
  const [catalog, links] = await Promise.all([getCatalog(), listVideoLinks({ includeArchived: showArchived })]);

  // Group by class, subject and chapter for the list.
  const groups = new Map<string, typeof links>();
  for (const link of links) {
    const key = `Class ${link.grade_id} · ${link.subjects?.name ?? "—"} · Chapter ${link.chapters?.chapter_number}: ${link.chapters?.title ?? ""}`;
    groups.set(key, [...(groups.get(key) ?? []), link]);
  }
  const sorted = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true }));

  return (
    <div className="flex flex-col gap-8">
      <Card className="max-w-4xl">
        <CardContent className="p-6">
          <VideoLinksForm catalog={catalog} />
        </CardContent>
      </Card>

      <section className="max-w-4xl">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Linked videos ({links.length})</h2>
          <a href={showArchived ? "/admin/content/videos" : "/admin/content/videos?archived=1"} className="text-sm text-muted-foreground hover:text-foreground">
            {showArchived ? "Hide removed" : "Show removed"}
          </a>
        </div>
        {sorted.length ? (
          <div className="flex flex-col gap-4">
            {sorted.map(([group, items]) => (
              <Card key={group}>
                <CardContent className="p-4">
                  <h3 className="mb-2 text-sm font-semibold">{group}</h3>
                  <ul className="flex flex-col divide-y divide-border">
                    {items.map((v) => (
                      <li key={v.id} className={`flex flex-wrap items-center gap-3 py-2 ${v.archived_at ? "opacity-50" : ""}`}>
                        <PlayCircle className="h-4 w-4 shrink-0 text-rose-500" aria-hidden />
                        <div className="min-w-0 flex-1">
                          <a href={videoLinkAt(v.url, v.start_seconds)} target="_blank" rel="noopener noreferrer" className="font-medium hover:underline">
                            {v.title}
                          </a>
                          <p className="truncate text-xs text-muted-foreground">
                            {v.topics ? `${v.chapters?.chapter_number}.${v.topics.topic_number} ${v.topics.title} · ` : "Whole chapter · "}
                            {v.start_seconds ? `from ${formatTimestamp(v.start_seconds)} · ` : ""}
                            {new URL(v.url).hostname.replace(/^www\./, "")}
                            {v.source ? ` · ${v.source}` : ""}
                          </p>
                        </div>
                        {v.language === "hi" ? <Badge>Hindi</Badge> : null}
                        {v.archived_at ? <Badge>Removed</Badge> : null}
                        <VideoLinkArchiveButton id={v.id} archived={Boolean(v.archived_at)} />
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            ))}
          </div>
        ) : (
          <EmptyState icon={PlayCircle} title="No videos yet" description="Add links above. The tutor will suggest them when a child asks about that chapter." />
        )}
      </section>
    </div>
  );
}

export default function VideosPage(props: PageProps<"/admin/content/videos">) {
  return (
    <>
      <PageHeader
        title="Videos"
        description="Attach explanation videos to a chapter or topic by link (several at once). The tutor suggests them to children and plays them inside the app. No file needed."
      />
      <Suspense fallback={<Spinner />}>
        <Videos {...props} />
      </Suspense>
    </>
  );
}
