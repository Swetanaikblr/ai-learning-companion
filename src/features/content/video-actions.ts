"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseStartTime, startFromUrl, videoLinksSchema, type VideoLinksResult } from "./video-links";

/** A YouTube video's title from its public oEmbed endpoint (no key needed); null for other sites or on failure. */
async function youtubeTitle(url: string): Promise<string | null> {
  const host = new URL(url).hostname.replace(/^www\.|^m\./, "");
  if (host !== "youtube.com" && host !== "youtu.be") return null;
  try {
    const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`, {
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { title?: unknown };
    return typeof data.title === "string" ? data.title.slice(0, 200) : null;
  } catch {
    return null;
  }
}

/** Adds one or more video links to a chapter (optionally a topic). Links already on that chapter/topic are skipped. */
export async function addVideoLinks(raw: unknown): Promise<VideoLinksResult> {
  const { userId } = await requireAdmin();
  const parsed = videoLinksSchema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      // links.2.url -> "links.2.url"; top-level fields by name.
      const key = issue.path.join(".");
      fieldErrors[key] ??= issue.message;
    }
    return { ok: false, error: "Please fix the highlighted fields.", fieldErrors };
  }
  const input = parsed.data;
  const academic = createAdminClient().schema("academic");

  // The chapter (and topic) must belong to the chosen subject and grade.
  const { data: chapter } = await academic
    .from("chapters")
    .select("id, subject_id, subjects!inner(grade_id, board_code)")
    .eq("id", input.chapterId)
    .eq("subject_id", input.subjectId)
    .maybeSingle();
  const subject = chapter?.subjects as { grade_id: number; board_code: string } | undefined;
  if (!chapter || subject?.grade_id !== input.gradeId) return { ok: false, error: "That chapter is not part of the chosen class and subject." };
  if (input.topicId) {
    const { data: topic } = await academic.from("topics").select("id").eq("id", input.topicId).eq("chapter_id", input.chapterId).maybeSingle();
    if (!topic) return { ok: false, error: "That topic is not part of the chosen chapter." };
  }

  // Skip links already attached to this chapter/topic (and repeats within this form).
  let existingQuery = academic.from("video_links").select("url").eq("chapter_id", input.chapterId).is("archived_at", null);
  existingQuery = input.topicId ? existingQuery.eq("topic_id", input.topicId) : existingQuery.is("topic_id", null);
  const { data: existing } = await existingQuery;
  const seen = new Set((existing ?? []).map((r) => r.url));
  const fresh = input.links.filter((l) => !seen.has(l.url) && (seen.add(l.url), true));

  const titled = await Promise.all(
    fresh.map(async (l, i) => ({
      board_code: subject.board_code,
      grade_id: input.gradeId,
      subject_id: input.subjectId,
      chapter_id: input.chapterId,
      topic_id: input.topicId ?? null,
      url: l.url,
      title: l.title || (await youtubeTitle(l.url)) || `Video ${i + 1} for this chapter`,
      start_seconds: parseStartTime(l.start) ?? startFromUrl(l.url),
      language: input.language,
      source: input.source || null,
      license: input.license || null,
      position: i,
      created_by: userId,
    })),
  );
  if (titled.length) {
    const { error } = await academic.from("video_links").insert(titled);
    if (error) return { ok: false, error: `Could not save the links: ${error.message}` };
  }
  revalidatePath("/admin/content/videos");
  return { ok: true, added: titled.length, skipped: input.links.length - titled.length };
}

export async function setVideoLinkArchived(id: string, archived: boolean) {
  await requireAdmin();
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "Invalid link." };
  const { error } = await createAdminClient()
    .schema("academic")
    .from("video_links")
    .update({ archived_at: archived ? new Date().toISOString() : null })
    .eq("id", id);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/admin/content/videos");
  return { ok: true };
}
