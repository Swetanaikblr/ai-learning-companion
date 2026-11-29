import "server-only";
import { getServerEnv } from "@/lib/env/server";
import type { ParentContext } from "@/lib/auth/parent";
import { decodeEntities, isoDurationSeconds, looksLikeLink, searchQuery, youtubeIdFrom, youtubeThumbnail, youtubeWatchUrl, type FoundVideo } from "./youtube";

/*
 * Parent video library. Everything uses the parent's own Supabase client, so
 * row-level security limits it to their own children. YouTube link details come
 * from YouTube's public oEmbed (no key); topic search needs YOUTUBE_API_KEY.
 */

export class VideoError extends Error {
  constructor(
    message: string,
    readonly code: "no-key" | "not-found" | "invalid" | "quota" | "other" = "other",
  ) {
    super(message);
  }
}

export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;
export const UPLOAD_TYPES = ["video/mp4", "video/webm", "video/quicktime"] as const;
const BUCKET = "family-files";

async function ownChild(ctx: ParentContext, childId: string) {
  const { data } = await ctx.supabase.from("child_profiles").select("id, family_id, grade_id, board, first_name, display_name").eq("id", childId).eq("family_id", ctx.family.id).maybeSingle();
  if (!data) throw new VideoError("Child not found.", "invalid");
  return data;
}

const NOT_LESSONS = /#shorts|\bshorts\b|#edit|#reels?\b|#fyp|#viral|#trending|\b(orientation|batch|admission|enrol+(ment)?|discount|offer|launch(ing)?|webinar|counsell?ing)\b/i;

export const isYouTubeSearchConfigured = () => Boolean(getServerEnv().YOUTUBE_API_KEY);

/** Title, channel and thumbnail of one video from YouTube's public oEmbed (only embeddable, public videos answer). */
async function lookUp(id: string): Promise<FoundVideo | null> {
  const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(youtubeWatchUrl(id))}`, { signal: AbortSignal.timeout(8000) }).catch(() => null);
  if (!res?.ok) return null;
  const data = (await res.json().catch(() => null)) as { title?: string; author_name?: string } | null;
  if (!data?.title) return null;
  return { youtubeId: id, title: data.title.slice(0, 200), channel: (data.author_name ?? "").slice(0, 200), thumbnail: youtubeThumbnail(id), durationSeconds: null };
}

/**
 * Topic search on YouTube: safe search, Education category, embeddable videos
 * only, with durations. Short topics ("physics") are aimed at the child's class.
 */
export async function searchYouTube(query: string, grade?: number | null): Promise<FoundVideo[]> {
  const key = getServerEnv().YOUTUBE_API_KEY;
  if (!key) throw new VideoError("Topic search needs a YouTube key. You can still paste a YouTube link.", "no-key");
  const params = new URLSearchParams({ part: "snippet", type: "video", maxResults: "25", q: searchQuery(query, grade), safeSearch: "strict", videoEmbeddable: "true", videoCategoryId: "27", regionCode: "IN", relevanceLanguage: "en" });
  const res = await fetch(`https://www.googleapis.com/youtube/v3/search?${params}`, { headers: { "x-goog-api-key": key }, signal: AbortSignal.timeout(10_000) });
  if (res.status === 403) throw new VideoError("YouTube search has reached today's free limit. Try again tomorrow, or paste a link.", "quota");
  if (!res.ok) throw new VideoError("YouTube search isn't working right now. Try pasting a link.", "other");
  const found = (await res.json()) as { items?: { id?: { videoId?: string }; snippet?: { title?: string; channelTitle?: string } }[] };
  const ids = (found.items ?? []).map((i) => i.id?.videoId).filter((id): id is string => Boolean(id && youtubeIdFrom(id)));
  if (!ids.length) return [];
  const details = await fetch(`https://www.googleapis.com/youtube/v3/videos?${new URLSearchParams({ part: "contentDetails,status", id: ids.join(",") })}`, { headers: { "x-goog-api-key": key }, signal: AbortSignal.timeout(10_000) })
    .then((r) => (r.ok ? (r.json() as Promise<{ items?: { id: string; contentDetails?: { duration?: string }; status?: { embeddable?: boolean; privacyStatus?: string } }[] }>) : { items: [] }))
    .catch(() => ({ items: [] as { id: string; contentDetails?: { duration?: string }; status?: { embeddable?: boolean; privacyStatus?: string } }[] }));
  const byId = new Map((details.items ?? []).map((d) => [d.id, d]));
  return (found.items ?? [])
    .filter((i) => i.id?.videoId && byId.get(i.id.videoId)?.status?.embeddable !== false)
    .map((i) => ({
      youtubeId: i.id!.videoId!,
      title: decodeEntities(i.snippet?.title ?? "Video").slice(0, 200),
      channel: decodeEntities(i.snippet?.channelTitle ?? "").slice(0, 200),
      thumbnail: youtubeThumbnail(i.id!.videoId!),
      durationSeconds: isoDurationSeconds(byId.get(i.id!.videoId!)?.contentDetails?.duration),
    }))
    // Skip Shorts, reels and edits: they rarely teach anything.
    .filter((v) => (v.durationSeconds === null || v.durationSeconds >= 60) && !NOT_LESSONS.test(v.title))
    .slice(0, 12);
}

/** A pasted link (one video) or a topic (search results), marking those already in the child's library. */
export async function findVideos(ctx: ParentContext, childId: string, input: string) {
  const child = await ownChild(ctx, childId);
  const text = input.trim();
  if (!text) throw new VideoError("Paste a YouTube link or type a topic.", "invalid");
  let videos: FoundVideo[];
  if (looksLikeLink(text) || youtubeIdFrom(text)) {
    const id = youtubeIdFrom(text);
    if (!id) throw new VideoError("That isn't a YouTube video link.", "invalid");
    const one = await lookUp(id);
    if (!one) throw new VideoError("That video can't be shown here (it may be private, removed or not allowed in other apps).", "not-found");
    videos = [one];
  } else {
    videos = await searchYouTube(text.slice(0, 120), child.grade_id);
  }
  const { data: have } = await ctx.supabase.from("child_videos").select("youtube_id").eq("child_id", child.id).in("youtube_id", videos.map((v) => v.youtubeId));
  const added = new Set((have ?? []).map((h) => h.youtube_id));
  return videos.map((v) => ({ ...v, added: added.has(v.youtubeId) }));
}

/** Adds the ticked YouTube videos (details are re-checked with YouTube, not taken from the browser). */
export async function addYouTubeVideos(ctx: ParentContext, childId: string, picks: { youtubeId: string; durationSeconds: number | null }[]) {
  const child = await ownChild(ctx, childId);
  const checked = (await Promise.all(picks.slice(0, 20).map(async (p) => ({ found: await lookUp(p.youtubeId), duration: p.durationSeconds })))).filter((x) => x.found);
  if (!checked.length) throw new VideoError("Those videos can't be shown here.", "not-found");
  const { error } = await ctx.supabase.from("child_videos").upsert(
    checked.map(({ found, duration }) => ({
      family_id: child.family_id,
      child_id: child.id,
      kind: "youtube",
      youtube_id: found!.youtubeId,
      title: found!.title,
      channel: found!.channel || null,
      thumbnail_url: found!.thumbnail,
      duration_seconds: duration !== null && duration >= 0 && duration <= 86400 ? Math.round(duration) : null,
      visible: true,
    })),
    { onConflict: "child_id,youtube_id", ignoreDuplicates: false },
  );
  if (error) throw new Error(`Could not add the videos: ${error.message}`);
  return checked.length;
}

/** Where the browser should upload a video file for this child. */
export async function uploadPath(ctx: ParentContext, childId: string, fileName: string) {
  const child = await ownChild(ctx, childId);
  const ext = (/\.(mp4|webm|mov|m4v)$/i.exec(fileName)?.[1] ?? "mp4").toLowerCase().replace("m4v", "mp4");
  return `${child.family_id}/${child.id}/videos/${crypto.randomUUID()}.${ext}`;
}

/** Records a video the parent uploaded to the family folder. */
export async function recordUpload(ctx: ParentContext, childId: string, input: { path: string; title: string; mimeType: string; size: number }) {
  const child = await ownChild(ctx, childId);
  const prefix = `${child.family_id}/${child.id}/videos/`;
  if (!input.path.startsWith(prefix) || !/^[0-9a-f-]{36}\.(mp4|webm|mov)$/.test(input.path.slice(prefix.length))) throw new VideoError("That upload isn't for this child.", "invalid");
  if (!(UPLOAD_TYPES as readonly string[]).includes(input.mimeType)) throw new VideoError("Upload an MP4, WebM or MOV video.", "invalid");
  if (input.size <= 0 || input.size > MAX_UPLOAD_BYTES) throw new VideoError("Videos can be up to 100 MB.", "invalid");
  // The file must really be there.
  const { data: signed } = await ctx.supabase.storage.from(BUCKET).createSignedUrl(input.path, 60);
  if (!signed) throw new VideoError("The video didn't finish uploading. Please try again.", "not-found");
  const { error } = await ctx.supabase.from("child_videos").insert({
    family_id: child.family_id,
    child_id: child.id,
    kind: "upload",
    storage_path: input.path,
    title: input.title.trim().slice(0, 200) || "My video",
    mime_type: input.mimeType,
    size_bytes: input.size,
    visible: true,
  });
  if (error) {
    await ctx.supabase.storage.from(BUCKET).remove([input.path]);
    throw new Error(`Could not save the video: ${error.message}`);
  }
}

export interface LibraryVideo {
  key: string;
  source: "youtube" | "upload" | "class";
  id: string;
  title: string;
  detail: string;
  thumbnail: string | null;
  url: string;
  durationSeconds: number | null;
  visible: boolean;
}

/** Every video the child could watch: the parent's picks and uploads, and the class videos from the library. */
export async function listLibrary(ctx: ParentContext, childId: string) {
  const child = await ownChild(ctx, childId);
  const [{ data: own }, { data: hidden }, { data: classVideos }] = await Promise.all([
    ctx.supabase.from("child_videos").select("*").eq("child_id", child.id).order("created_at", { ascending: false }),
    ctx.supabase.from("child_hidden_video_links").select("video_link_id").eq("child_id", child.id),
    child.grade_id
      ? ctx.supabase
          .schema("academic")
          .from("video_links")
          .select("id, title, url, chapters!video_links_chapter_fkey(chapter_number, title), subjects!video_links_subject_fkey(name)")
          .eq("grade_id", child.grade_id)
          .eq("board_code", child.board)
          .is("archived_at", null)
          .order("position")
          .limit(200)
      : Promise.resolve({ data: [] as never[] }),
  ]);
  const uploads = (own ?? []).filter((v) => v.kind === "upload" && v.storage_path);
  const { data: signed } = uploads.length ? await ctx.supabase.storage.from(BUCKET).createSignedUrls(uploads.map((u) => u.storage_path!), 3600) : { data: [] };
  const urlOf = new Map(uploads.map((u, i) => [u.id, signed?.[i]?.signedUrl ?? ""]));
  const hiddenIds = new Set((hidden ?? []).map((h) => h.video_link_id));

  const mine: LibraryVideo[] = (own ?? []).map((v) => ({
    key: `own:${v.id}`,
    source: v.kind as "youtube" | "upload",
    id: v.id,
    title: v.title,
    detail: v.kind === "upload" ? "Uploaded by you" : v.channel ?? "YouTube",
    thumbnail: v.kind === "youtube" && v.youtube_id ? youtubeThumbnail(v.youtube_id) : null,
    url: v.kind === "youtube" && v.youtube_id ? youtubeWatchUrl(v.youtube_id) : urlOf.get(v.id) ?? "",
    durationSeconds: v.duration_seconds,
    visible: v.visible,
  }));
  const fromClass: LibraryVideo[] = (classVideos ?? []).map((v) => {
    const id = youtubeIdFrom(v.url);
    return {
      key: `class:${v.id}`,
      source: "class" as const,
      id: v.id,
      title: v.title,
      detail: `Class video · ${v.subjects?.name ?? ""} Ch ${v.chapters?.chapter_number ?? ""}`,
      thumbnail: id ? youtubeThumbnail(id) : null,
      url: v.url,
      durationSeconds: null,
      visible: !hiddenIds.has(v.id),
    };
  });
  return { child, videos: [...mine, ...fromClass] };
}

/** The tick box: show or hide a video on the child's Watch screen. */
export async function setVisible(ctx: ParentContext, childId: string, source: LibraryVideo["source"], id: string, visible: boolean) {
  const child = await ownChild(ctx, childId);
  if (source === "class") {
    const { error } = visible
      ? await ctx.supabase.from("child_hidden_video_links").delete().eq("child_id", child.id).eq("video_link_id", id)
      : await ctx.supabase.from("child_hidden_video_links").upsert({ child_id: child.id, video_link_id: id, family_id: child.family_id }, { onConflict: "child_id,video_link_id" });
    if (error) throw new Error(error.message);
    return;
  }
  const { error } = await ctx.supabase.from("child_videos").update({ visible }).eq("id", id).eq("child_id", child.id);
  if (error) throw new Error(error.message);
}

/** Removes a video the parent added (an uploaded file is deleted too). */
export async function removeVideo(ctx: ParentContext, childId: string, id: string) {
  const child = await ownChild(ctx, childId);
  const { data } = await ctx.supabase.from("child_videos").select("id, storage_path").eq("id", id).eq("child_id", child.id).maybeSingle();
  if (!data) throw new VideoError("Video not found.", "not-found");
  const { error } = await ctx.supabase.from("child_videos").delete().eq("id", data.id);
  if (error) throw new Error(error.message);
  if (data.storage_path) await ctx.supabase.storage.from(BUCKET).remove([data.storage_path]);
}
