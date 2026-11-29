// YouTube links and search results for the parent video library (pure; no server code).

const ID = /^[A-Za-z0-9_-]{11}$/;

/** The video id from a YouTube link (watch, youtu.be, shorts, embed, live, m.), or a bare id. Null if it isn't one. */
export function youtubeIdFrom(input: string): string | null {
  const text = input.trim();
  if (ID.test(text)) return text;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www|m|music)\./, "");
  let id: string | null = null;
  if (host === "youtu.be") id = url.pathname.split("/")[1] ?? null;
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (url.pathname === "/watch") id = url.searchParams.get("v");
    else {
      const [, kind, value] = url.pathname.split("/");
      if (["shorts", "embed", "live", "v"].includes(kind)) id = value ?? null;
    }
  }
  return id && ID.test(id) ? id : null;
}

/** Does the text look like a link (as opposed to a topic to search for)? */
export const looksLikeLink = (input: string) => /^(https?:\/\/|www\.|youtu\.?be|m\.youtube|youtube\.com)/i.test(input.trim());

/** "physics" -> "physics for class 6 students"; queries that already say who they're for are left alone. */
export function searchQuery(query: string, grade?: number | null) {
  const q = query.replace(/\s+/g, " ").trim();
  if (/\b(class|grade|std|standard|kids?|children|child|students?|ncert|cbse|icse)\b/i.test(q)) return q;
  return grade ? `${q} for class ${grade} students` : `${q} for kids`;
}

export const youtubeWatchUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;
export const youtubeThumbnail = (id: string) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;

/** ISO 8601 duration ("PT4M13S") in seconds. */
export function isoDurationSeconds(iso: string | null | undefined) {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso ?? "");
  if (!m) return null;
  const [, d, h, min, s] = m.map((x) => Number(x ?? 0));
  return d * 86400 + h * 3600 + min * 60 + s;
}

export function formatDuration(seconds: number | null | undefined) {
  if (seconds === null || seconds === undefined) return "";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

/** YouTube sends titles with HTML entities (&amp; &#39; …). */
export function decodeEntities(text: string) {
  return text
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

export interface FoundVideo {
  youtubeId: string;
  title: string;
  channel: string;
  thumbnail: string;
  durationSeconds: number | null;
}
