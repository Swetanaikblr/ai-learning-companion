import { IntroCard } from "@/features/guide/components/intro-card";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { VideoShelf, type ShelfVideo } from "@/features/companion/components/video-shelf";
import { requireKidApp } from "@/features/kids/settings";
import { UsageTracker } from "@/features/usage/usage-tracker";
import { createAdminClient } from "@/lib/supabase/admin";

export const metadata = { title: "Watch" };

async function Watch() {
  const { child } = await requireKidApp("watch");
  const admin = createAdminClient();
  // Class videos (minus any a parent unticked) and the parent's own picks and uploads that are ticked.
  const [{ data }, { data: hidden }, { data: own }] = await Promise.all([
    child.grade_id
    ? admin
        .schema("academic")
        .from("video_links")
        .select("id, title, url, start_seconds, subjects!video_links_subject_fkey(name), chapters!video_links_chapter_fkey(chapter_number, title), topics!video_links_topic_fkey(topic_number, title)")
        .eq("grade_id", child.grade_id)
        .eq("board_code", child.board)
        .is("archived_at", null)
        .order("position")
        .limit(200)
    : Promise.resolve({ data: [] as never[] }),
    admin.from("child_hidden_video_links").select("video_link_id").eq("child_id", child.id),
    admin.from("child_videos").select("id, kind, youtube_id, storage_path, title, channel").eq("child_id", child.id).eq("visible", true).order("created_at", { ascending: false }).limit(200),
  ]);
  const hiddenIds = new Set((hidden ?? []).map((h) => h.video_link_id));
  const uploads = (own ?? []).filter((v) => v.kind === "upload" && v.storage_path);
  const { data: signed } = uploads.length ? await admin.storage.from("family-files").createSignedUrls(uploads.map((u) => u.storage_path!), 4 * 3600) : { data: [] };
  const fileOf = new Map(uploads.map((u, i) => [u.id, signed?.[i]?.signedUrl ?? null]));
  const fromParents: ShelfVideo[] = (own ?? []).flatMap((v): ShelfVideo[] => {
    if (v.kind === "youtube" && v.youtube_id) return [{ id: v.id, title: v.title, url: `https://www.youtube.com/watch?v=${v.youtube_id}`, startSeconds: null, group: "⭐ Picked for you by Mum & Dad", topic: v.channel, thumbnail: `https://i.ytimg.com/vi/${v.youtube_id}/mqdefault.jpg` }];
    const file = fileOf.get(v.id);
    return file ? [{ id: v.id, title: v.title, url: file, fileUrl: file, startSeconds: null, group: "🎥 From Mum & Dad", topic: "Family video" }] : [];
  });

  const classVideos: ShelfVideo[] = (data ?? [])
    .filter((v) => !hiddenIds.has(v.id))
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
  const videos = [...fromParents, ...classVideos];

  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-6 sm:py-8">
      <UsageTracker module="watch" />
      <header className="mb-6 flex items-center gap-3">
        <Link href="/kids/home" className="flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-sm hover:bg-slate-50" aria-label="Back to home">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <div>
          <h1 className="text-2xl font-extrabold">Watch ▶️</h1>
          <p className="text-sm text-slate-500">Videos picked for you by your grown-ups</p>
        </div>
      </header>
      <IntroCard guide="watch" audience="child" storageId={child.id} />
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
