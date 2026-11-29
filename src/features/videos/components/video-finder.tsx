"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Search } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils/cn";
import { addVideos, searchVideos } from "../actions";
import { formatDuration, looksLikeLink, type FoundVideo } from "../youtube";

type Result = FoundVideo & { added: boolean };

/** One box: paste a YouTube link or type a topic; tick the videos to add to the child's Watch screen. */
export function VideoFinder({ childId, childName, suggestions, searchReady }: { childId: string; childName: string; suggestions: string[]; searchReady: boolean }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Result[] | null>(null);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const find = (text = query) => {
    if (!text.trim()) return;
    setQuery(text);
    setError(null);
    setDone(null);
    start(async () => {
      const res = await searchVideos(childId, text);
      if (!res.ok) {
        setResults(null);
        return setError(res.error);
      }
      setResults(res.videos);
      // A pasted link is ticked straight away.
      setTicked(new Set(res.videos.length === 1 && looksLikeLink(text) ? res.videos.filter((v) => !v.added).map((v) => v.youtubeId) : []));
    });
  };

  const toggle = (id: string) => setTicked((all) => {
    const next = new Set(all);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  const add = () => {
    const picks = (results ?? []).filter((v) => ticked.has(v.youtubeId)).map((v) => ({ youtubeId: v.youtubeId, durationSeconds: v.durationSeconds }));
    setError(null);
    start(async () => {
      const res = await addVideos(childId, picks);
      if (!res.ok) return setError(res.error);
      setDone(`Added ${res.added} video${res.added === 1 ? "" : "s"} to ${childName}'s Watch screen.`);
      setResults((all) => all?.map((v) => (ticked.has(v.youtubeId) ? { ...v, added: true } : v)) ?? null);
      setTicked(new Set());
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <form
        className="flex flex-col gap-2 sm:flex-row"
        onSubmit={(e) => {
          e.preventDefault();
          find();
        }}
      >
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Paste a YouTube link, or type a topic (e.g. photosynthesis for kids)" aria-label="YouTube link or topic" disabled={pending} className="flex-1" />
        <Button type="submit" disabled={pending || !query.trim()}>
          {pending ? <Spinner className="h-4 w-4" /> : <Search className="h-4 w-4" />} {looksLikeLink(query) ? "Get video" : "Search YouTube"}
        </Button>
      </form>

      {suggestions.length ? (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-muted-foreground">Ideas from {childName}&apos;s chapters:</span>
          {suggestions.map((s) => (
            <button key={s} type="button" onClick={() => find(s)} disabled={pending} className="rounded-full border border-border px-2.5 py-1 hover:bg-muted">
              {s}
            </button>
          ))}
        </div>
      ) : null}

      {!searchReady ? (
        <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
          Pasting YouTube links works now. Searching by topic switches on once a free YouTube key is added to the app.
        </p>
      ) : null}

      {error ? <Alert tone="error">{error}</Alert> : null}
      {done ? <Alert tone="success">{done}</Alert> : null}

      {results ? (
        results.length ? (
          <>
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {results.map((v) => {
                const on = ticked.has(v.youtubeId);
                return (
                  <li key={v.youtubeId}>
                    <label className={cn("flex h-full cursor-pointer flex-col overflow-hidden rounded-xl border transition", v.added ? "cursor-default border-border opacity-70" : on ? "border-brand-500 ring-2 ring-brand-500/30" : "border-border hover:shadow-md")}>
                      <span className="relative block">
                        {/* eslint-disable-next-line @next/next/no-img-element -- YouTube thumbnail */}
                        <img src={v.thumbnail} alt="" className="aspect-video w-full bg-muted object-cover" loading="lazy" />
                        {v.durationSeconds ? <span className="absolute bottom-1.5 right-1.5 rounded bg-black/75 px-1.5 py-0.5 text-[11px] font-medium text-white">{formatDuration(v.durationSeconds)}</span> : null}
                        <span className={cn("absolute left-2 top-2 flex h-6 w-6 items-center justify-center rounded-md border-2 bg-white", on || v.added ? "border-brand-600 bg-brand-600 text-white" : "border-white/90")}>
                          {on || v.added ? <Check className="h-4 w-4" /> : null}
                        </span>
                      </span>
                      <input type="checkbox" className="sr-only" checked={on || v.added} disabled={v.added || pending} onChange={() => toggle(v.youtubeId)} aria-label={`Add ${v.title}`} />
                      <span className="flex flex-1 flex-col gap-0.5 p-3">
                        <span className="line-clamp-2 text-sm font-medium">{v.title}</span>
                        <span className="text-xs text-muted-foreground">{v.added ? `Already on ${childName}'s Watch screen` : v.channel}</span>
                        <a href={`https://www.youtube.com/watch?v=${v.youtubeId}`} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="mt-auto pt-1 text-xs font-medium text-brand-700 hover:underline">
                          Preview on YouTube ↗
                        </a>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
            <div className="sticky bottom-3 z-10 flex justify-end">
              <Button onClick={add} disabled={!ticked.size || pending} className="shadow-lg">
                {pending ? <Spinner className="h-4 w-4" /> : <Check className="h-4 w-4" />} Add {ticked.size || ""} ticked video{ticked.size === 1 ? "" : "s"} to {childName}&apos;s Watch screen
              </Button>
            </div>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">No videos found. Try different words.</p>
        )
      ) : null}
    </div>
  );
}
