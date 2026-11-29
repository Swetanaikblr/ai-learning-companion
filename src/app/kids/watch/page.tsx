import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { VideoShelf, type ShelfVideo } from "@/features/companion/components/video-shelf";
import { requireKidSession } from "@/features/kids/session";
import { UsageTracker } from "@/features/usage/usage-tracker";
import { createAdminClient } from "@/lib/supabase/admin";

export const metadata = { title: "Watch" };

async function Watch() {
  const { child } = await requireKidSession();
  // Only videos an admin approved for this child's own class.
  const { data } = child.grade_id
    ? await createAdminClient()
        .schema("academic")
        .from("video_links")
        .select("id, title, url, start_seconds, subjects!video_links_subject_fkey(name), chapters!video_links_chapter_fkey(chapter_number, title), topics!video_links_topic_fkey(topic_number, title)")
        .eq("grade_id", child.grade_id)
        .eq("board_code", child.board)
        .is("archived_at", null)
        .order("position")
        .limit(200)
    : { data: [] };

  const videos: ShelfVideo[] = (data ?? [])
    .map((v) => ({
      id: v.id,
      title: v.title,
      url: v.url,
      startSeconds: v.start_seconds,
      group: `${v.subjects?.name ?? ""} · Chapter ${v.chapters?.chapter_number}: ${v.chapters?.title ?? ""}`,
      topic: v.topics ? `${v.chapters?.chapter_number}.${v.topics.topic_number} ${v.topics.title}` : null,
      sort: (v.chapters?.chapter_number ?? 0) * 1000 + (v.topics?.topic_number ?? 0),
    }))
    .sort((a, b) => a.group.localeCompare(b.group) || a.sort - b.sort);

  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-6 sm:py-8">
      <UsageTracker module="watch" />
      <header className="mb-6 flex items-center gap-3">
        <Link href="/kids/home" className="flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-sm hover:bg-slate-50" aria-label="Back to home">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <div>
          <h1 className="text-2xl font-extrabold">Watch ▶️</h1>
          <p className="text-sm text-slate-500">Videos your teachers picked for Class {child.grade_id}</p>
        </div>
      </header>
      {videos.length ? (
        <VideoShelf videos={videos} />
      ) : (
        <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <p className="text-4xl" aria-hidden>🎬</p>
          <p className="mt-2 font-semibold">No videos yet</p>
          <p className="text-sm text-slate-500">Ask a grown-up to add some for your class.</p>
        </div>
      )}
    </main>
  );
}

export default function WatchPage() {
  return (
    <Suspense fallback={<div className="flex justify-center py-20"><Spinner className="h-8 w-8" /></div>}>
      <Watch />
    </Suspense>
  );
}
