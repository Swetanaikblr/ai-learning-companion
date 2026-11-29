// Study material links: which ones the app can read, and the direct download
// address for common sharing links (pure; no server code).

/** Sites that show documents only after signing in (or forbid downloading them). */
const SIGN_IN_SITES = /(^|\.)(scribd\.com|studocu\.com|coursehero\.com|slideshare\.net|academia\.edu|issuu\.com|docsity\.com|chegg\.com)$/i;

export type LinkPlan =
  | { kind: "download"; url: string; via: string }
  | { kind: "unreadable"; reason: string };

/** How to read a link: a direct download address, or why it can't be read. */
export function planLink(raw: string): LinkPlan {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return { kind: "unreadable", reason: "That link doesn't look right." };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return { kind: "unreadable", reason: "Only web links (https://) can be read." };
  const host = url.hostname.toLowerCase().replace(/^www\./, "");

  if (SIGN_IN_SITES.test(host)) {
    const site = host.split(".").slice(-2).join(".");
    return { kind: "unreadable", reason: `${site} only shows documents after signing in, so the AI can't read this link. If you're allowed to, download the file from ${site} and upload it here.` };
  }

  // Google Drive file: /file/d/<id>/view, open?id=<id>, uc?id=<id>
  if (host === "drive.google.com") {
    if (url.pathname.startsWith("/drive/folders")) return { kind: "unreadable", reason: "This is a Google Drive folder. Open it and share (or upload) the individual files instead." };
    const id = /\/file\/d\/([\w-]{10,})/.exec(url.pathname)?.[1] ?? url.searchParams.get("id");
    if (id && /^[\w-]{10,}$/.test(id)) return { kind: "download", url: `https://drive.google.com/uc?export=download&id=${id}`, via: "Google Drive" };
    return { kind: "unreadable", reason: "This Google Drive link doesn't point to a file." };
  }
  // Google Docs / Slides / Sheets: export as PDF.
  if (host === "docs.google.com") {
    const m = /^\/(document|presentation|spreadsheets)\/d\/([\w-]{10,})/.exec(url.pathname);
    if (m) {
      const [, type, id] = m;
      return { kind: "download", url: `https://docs.google.com/${type}/d/${id}/export?format=pdf`, via: type === "document" ? "Google Docs" : type === "presentation" ? "Google Slides" : "Google Sheets" };
    }
    return { kind: "unreadable", reason: "This Google Docs link doesn't point to a document." };
  }
  if (host === "photos.google.com" || host === "photos.app.goo.gl") return { kind: "unreadable", reason: "Google Photos links can't be read. Download the photos and upload them here (select all the pages together)." };
  // Dropbox: ?dl=1 gives the file itself.
  if (host === "dropbox.com" || host.endsWith(".dropbox.com")) {
    url.searchParams.set("dl", "1");
    return { kind: "download", url: url.toString(), via: "Dropbox" };
  }
  if (host === "1drv.ms" || host.endsWith("onedrive.live.com")) return { kind: "unreadable", reason: "OneDrive links can't be read directly. Download the file and upload it here." };

  // Anything else: try it, and accept it only if it turns out to be a document.
  return { kind: "download", url: url.toString(), via: host };
}

/** Is this address on a private network or the machine itself (never fetched)? */
export function isPrivateAddress(ip: string) {
  const v4 = ip.replace(/^::ffff:/i, "");
  const parts = v4.split(".").map(Number);
  if (parts.length === 4 && parts.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
    const [a, b] = parts;
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v6 = ip.toLowerCase();
  return v6 === "::" || v6 === "::1" || v6.startsWith("fc") || v6.startsWith("fd") || v6.startsWith("fe8") || v6.startsWith("fe9") || v6.startsWith("fea") || v6.startsWith("feb") || v6.startsWith("ff");
}

/** The file type from the first bytes (servers often send the wrong content type). */
export function sniffDocument(bytes: Uint8Array): { mime: string; ext: string } | null {
  const head = String.fromCharCode(...bytes.slice(0, 12));
  if (head.startsWith("%PDF")) return { mime: "application/pdf", ext: "pdf" };
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) return { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ext: "docx" };
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  if (bytes[0] === 0x89 && head.slice(1, 4) === "PNG") return { mime: "image/png", ext: "png" };
  if (head.startsWith("RIFF") && head.slice(8, 12) === "WEBP") return { mime: "image/webp", ext: "webp" };
  return null;
}
