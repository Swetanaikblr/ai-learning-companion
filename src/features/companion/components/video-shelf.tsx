"use client";

import { useState } from "react";
import { PlayCircle, X } from "lucide-react";
import { formatTimestamp, youtubeEmbedUrl } from "@/features/content/ingestion/transcript";

export interface ShelfVideo {
  id: string;
  title: string;
  url: string;
  startSeconds: number | null;
  group: string;
  topic: string | null;
  /** A video file the parent uploaded (played with the browser's own player). */
  fileUrl?: string | null;
  thumbnail?: string | null;
}

/** Videos the parent approved, played inside the app (YouTube privacy mode, or the parent's own uploads). */
export function VideoShelf({ videos }: { videos: ShelfVideo[] }) {
  const [playing, setPlaying] = useState<ShelfVideo | null>(null);
  const groups = [...new Set(videos.map((v) => v.group))];
  const embed = playing && !playing.fileUrl ? youtubeEmbedUrl(playing.url, playing.startSeconds) : null;

  return (
    <>
      {playing && (embed || playing.fileUrl) ? (
        <div className="mb-6 overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-lg">
          <div className="flex items-center justify-between gap-3 px-4 py-2.5">
            <p className="truncate font-semibold">{playing.title}</p>
            <button type="button" onClick={() => setPlaying(null)} className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-slate-100" aria-label="Close video">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="aspect-video w-full bg-black">
            {playing.fileUrl ? (
              <video src={playing.fileUrl} controls autoPlay playsInline className="h-full w-full" />
            ) : (
            <iframe
              src={`${embed}&autoplay=1`}
              title={playing.title}
              className="h-full w-full"
              allow="autoplay; encrypted-media; picture-in-picture"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
              sandbox="allow-scripts allow-same-origin allow-presentation"
            />
            )}
          </div>
        </div>
      ) : null}

      <div className="flex flex-col gap-6">
        {groups.map((group) => (
          <section key={group}>
            <h2 className="mb-2 text-sm font-bold text-slate-600">{group}</h2>
            <ul className="grid gap-3 sm:grid-cols-2">
              {videos
                .filter((v) => v.group === group)
                .map((v) => {
                  const inApp = Boolean(v.fileUrl || youtubeEmbedUrl(v.url));
                  const content = (
                    <>
                      {v.thumbnail ? (
                        // eslint-disable-next-line @next/next/no-img-element -- YouTube thumbnail
                        <img src={v.thumbnail} alt="" className="aspect-video w-20 shrink-0 rounded-xl bg-slate-100 object-cover" loading="lazy" />
                      ) : (
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-rose-100 text-rose-600">
                          <PlayCircle className="h-6 w-6" />
                        </span>
                      )}
                      <span className="min-w-0 text-left">
                        <span className="block truncate font-semibold text-slate-800">{v.title}</span>
                        <span className="block truncate text-xs text-slate-500">
                          {v.topic ?? "Whole chapter"}
                          {v.startSeconds ? ` · from ${formatTimestamp(v.startSeconds)}` : ""}
                        </span>
                      </span>
                    </>
                  );
                  const cls = "flex w-full items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md";
                  return (
                    <li key={v.id}>
                      {inApp ? (
                        <button type="button" className={cls} onClick={() => {
                          setPlaying(v);
                          window.scrollTo({ top: 0, behavior: "smooth" });
                        }}>
                          {content}
                        </button>
                      ) : (
                        <a href={v.url} target="_blank" rel="noopener noreferrer" className={cls}>
                          {content}
                        </a>
                      )}
                    </li>
                  );
                })}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
