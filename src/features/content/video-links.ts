// Validation shared by the admin "Videos" form and its server actions.
import { z } from "zod";
import { CONTENT_GRADES } from "./schema";

export const MAX_LINKS_PER_SAVE = 20;

/** "1:20", "01:02:03", "80" (seconds) or "" -> seconds (null when empty); undefined when invalid. */
export function parseStartTime(value: string | undefined | null): number | null | undefined {
  const v = (value ?? "").trim();
  if (!v) return null;
  if (/^\d{1,5}$/.test(v)) return Number(v);
  const m = /^(?:(\d{1,2}):)?([0-5]?\d):([0-5]\d)$/.exec(v);
  if (!m) return undefined;
  return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

/** Reads a start time already in the link ("?t=80", "?t=1m20s", "#t=80s"), as YouTube and Vimeo share them. */
export function startFromUrl(url: string): number | null {
  try {
    const u = new URL(url);
    const raw = u.searchParams.get("t") ?? u.searchParams.get("start") ?? /(?:^|&)t=([^&]+)/.exec(u.hash.slice(1))?.[1] ?? null;
    if (!raw) return null;
    if (/^\d+s?$/.test(raw)) return Number.parseInt(raw, 10);
    const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(raw);
    return m && (m[1] || m[2] || m[3]) ? Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) : null;
  } catch {
    return null;
  }
}

/**
 * Links copied from a search-results page or a social app point at a redirect,
 * not the video ("google.com/url?…", "google.com/goto?…", "l.facebook.com/…").
 */
export function isRedirectLink(url: string) {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, "");
    if (/^google\.[a-z.]+$/.test(host) && /^\/(url|goto|aclk|imgres)\b/.test(u.pathname)) return true;
    if (/^(l|lm)\.facebook\.com$|^l\.instagram\.com$|^t\.co$|^lnkd\.in$/.test(host)) return true;
    if (/^bing\.com$/.test(host) && u.pathname.startsWith("/ck/")) return true;
    return false;
  } catch {
    return false;
  }
}

const linkSchema = z.object({
  url: z
    .string()
    .trim()
    .max(500, "Links must be 500 characters or fewer")
    .pipe(z.url({ protocol: /^https$/, error: "Enter a full https:// link" }))
    .refine((url) => !isRedirectLink(url), "This is a search-result link, not the video. Open the video, then copy the address from the browser's address bar (or use Share → Copy link)."),
  // Optional: YouTube titles are looked up automatically when left empty.
  title: z.string().trim().max(200).optional(),
  start: z.string().trim().max(12).optional().refine((v) => parseStartTime(v) !== undefined, "Use m:ss, e.g. 1:20"),
});

export const videoLinksSchema = z.object({
  gradeId: z.coerce.number().int().refine((g) => (CONTENT_GRADES as readonly number[]).includes(g), "Choose a grade from 6 to 10"),
  subjectId: z.uuid("Choose a subject"),
  chapterId: z.uuid("Choose a chapter"),
  topicId: z.uuid().optional(),
  language: z.enum(["en", "hi"]),
  source: z.string().trim().max(300).optional(),
  license: z.string().trim().max(300).optional(),
  links: z.array(linkSchema).min(1, "Add at least one link").max(MAX_LINKS_PER_SAVE, `Add up to ${MAX_LINKS_PER_SAVE} links at a time`),
  authorized: z.literal(true, { error: "Confirm these videos may be used" }),
});

export type VideoLinksInput = z.infer<typeof videoLinksSchema>;

export type VideoLinksResult =
  | { ok: true; added: number; skipped: number }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };
