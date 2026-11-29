import "server-only";
import { lookup } from "node:dns/promises";
import { isPrivateAddress, planLink, sniffDocument } from "./links";

/*
 * Downloads a document from a link a parent added, safely: public addresses
 * only (checked again on every redirect), a size cap and a time limit. Web
 * pages (HTML) are not read; only PDFs, Word files and photos.
 */

export class LinkError extends Error {}

const MAX_BYTES = 25 * 1024 * 1024;
const MAX_REDIRECTS = 5;

async function assertPublic(url: URL) {
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new LinkError("Only web links (https://) can be read.");
  if (url.port && !["80", "443"].includes(url.port)) throw new LinkError("That link can't be read.");
  const addresses = await lookup(url.hostname, { all: true }).catch(() => []);
  if (!addresses.length) throw new LinkError("That website couldn't be found.");
  if (addresses.some((a) => isPrivateAddress(a.address))) throw new LinkError("That link can't be read.");
}

export async function fetchDocument(link: string): Promise<{ bytes: Uint8Array; mime: string; ext: string; via: string }> {
  const plan = planLink(link);
  if (plan.kind === "unreadable") throw new LinkError(plan.reason);
  let url = new URL(plan.url);
  let res: Response | null = null;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertPublic(url);
    res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(20_000), headers: { "User-Agent": "Mozilla/5.0 (compatible; StudyMaterialsReader/1.0)", Accept: "application/pdf,image/*,application/vnd.openxmlformats-officedocument.wordprocessingml.document,*/*;q=0.5" } }).catch(() => null);
    if (!res) throw new LinkError("That link didn't respond. Check it opens in your browser.");
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      url = new URL(res.headers.get("location")!, url);
      await res.body?.cancel();
      continue;
    }
    break;
  }
  if (!res || (res.status >= 300 && res.status < 400)) throw new LinkError("That link redirects too many times.");
  if (res.status === 401 || res.status === 403) throw new LinkError(`This ${plan.via} file isn't shared publicly. Set sharing to "Anyone with the link", or upload the file instead.`);
  if (!res.ok) throw new LinkError(`The link didn't open (error ${res.status}). Check it opens in your browser.`);
  if (Number(res.headers.get("content-length") ?? 0) > MAX_BYTES) throw new LinkError("That file is over 25 MB. Download it and upload a smaller copy.");

  // Read up to the size cap.
  const reader = res.body?.getReader();
  if (!reader) throw new LinkError("That link had nothing to read.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BYTES) {
      await reader.cancel();
      throw new LinkError("That file is over 25 MB. Download it and upload a smaller copy.");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    bytes.set(c, at);
    at += c.length;
  }
  const type = sniffDocument(bytes);
  if (!type) {
    const html = /text\/html/i.test(res.headers.get("content-type") ?? "") || /^\s*<(!doctype|html)/i.test(new TextDecoder().decode(bytes.slice(0, 200)));
    throw new LinkError(
      plan.via === "Google Drive" && html
        ? 'This Google Drive file isn\'t shared publicly (or is too big for a direct download). Set sharing to "Anyone with the link", or upload the file instead.'
        : html
          ? "This link opens a web page, not a document, so the AI can't read it. Upload the notes as a PDF or photos instead."
          : "This link isn't a PDF, Word file or photo.",
    );
  }
  return { bytes, ...type, via: plan.via };
}
