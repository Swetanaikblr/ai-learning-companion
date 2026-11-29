"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Film, PlayCircle, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { deleteVideo, toggleVideo } from "../actions";
import type { LibraryVideo } from "../server";
import { formatDuration } from "../youtube";

/** All videos for the child, each with a tick box: ticked ones appear on the child's Watch screen. */
export function VideoLibrary({ childId, childName, videos }: { childId: string; childName: string; videos: LibraryVideo[] }) {
  const router = useRouter();
  const [visible, setVisible] = useState(() => new Map(videos.map((v) => [v.key, v.visible])));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const shown = videos.filter((v) => visible.get(v.key) ?? v.visible).length;

  const flip = (v: LibraryVideo) => {
    const next = !(visible.get(v.key) ?? v.visible);
    setVisible((m) => new Map(m).set(v.key, next));
    setError(null);
    start(async () => {
      const res = await toggleVideo(childId, v.source, v.id, next);
      if (!res.ok) {
        setVisible((m) => new Map(m).set(v.key, !next));
        setError(res.error);
      }
    });
  };

  const remove = (v: LibraryVideo) => {
    if (!window.confirm(`Remove "${v.title}"?${v.source === "upload" ? " The uploaded file will be deleted." : ""}`)) return;
    start(async () => {
      const res = await deleteVideo(childId, v.id);
      if (!res.ok) setError(res.error);
      router.refresh();
    });
  };

  if (!videos.length) return <p className="text-sm text-muted-foreground">No videos yet. Add some from YouTube or upload your own above.</p>;

  const groups: { title: string; items: LibraryVideo[] }[] = [
    { title: "Added by you", items: videos.filter((v) => v.source !== "class") },
    { title: "Class videos from the library", items: videos.filter((v) => v.source === "class") },
  ].filter((g) => g.items.length);

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-muted-foreground">
        {shown} of {videos.length} videos are ticked and show on {childName}&apos;s Watch screen.
      </p>
      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      {groups.map((g) => (
        <section key={g.title}>
          <h3 className="mb-2 text-sm font-semibold">{g.title}</h3>
          <ul className="flex flex-col divide-y divide-border rounded-xl border border-border">
            {g.items.map((v) => {
              const on = visible.get(v.key) ?? v.visible;
              return (
                <li key={v.key} className={cn("flex items-center gap-3 px-3 py-2.5", !on && "opacity-60")}>
                  <input type="checkbox" checked={on} onChange={() => flip(v)} disabled={pending} className="h-5 w-5 shrink-0 accent-brand-600" aria-label={`Show ${v.title} to ${childName}`} />
                  {v.thumbnail ? (
                    // eslint-disable-next-line @next/next/no-img-element -- YouTube thumbnail
                    <img src={v.thumbnail} alt="" className="aspect-video w-24 shrink-0 rounded-md bg-muted object-cover" loading="lazy" />
                  ) : (
                    <span className="flex aspect-video w-24 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
                      <Film className="h-5 w-5" />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{v.title}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {v.detail}
                      {v.durationSeconds ? ` · ${formatDuration(v.durationSeconds)}` : ""}
                    </p>
                  </div>
                  {v.url ? (
                    <a href={v.url} target="_blank" rel="noreferrer" className="rounded-md p-1.5 text-muted-foreground hover:bg-muted" aria-label={`Watch ${v.title}`} title="Watch">
                      <PlayCircle className="h-4 w-4" />
                    </a>
                  ) : null}
                  {v.source !== "class" ? (
                    <button type="button" onClick={() => remove(v)} disabled={pending} className="rounded-md p-1.5 text-muted-foreground hover:bg-red-50 hover:text-red-600" aria-label={`Remove ${v.title}`} title="Remove">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
