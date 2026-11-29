import "server-only";
import type { ParentContext } from "@/lib/auth/parent";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database, Json } from "@/types/database";
import { PRACTICE_KINDS } from "./practice";
import { extractQa } from "./practice-server";
import { LinkError, fetchDocument } from "./fetch-link";
import { ReadError, readMaterial } from "./read";
import { MATERIAL_KINDS, MATERIAL_TYPES, MAX_MATERIAL_BYTES, MAX_MATERIAL_FILES, chunkText, type MaterialKind } from "./text";

/*
 * Parent study materials. Rows are written with the parent's own client (RLS);
 * only the read-out text chunks are written by the server (admin client),
 * after checking the document belongs to this parent's family.
 */

type ChildRow = Database["public"]["Tables"]["child_profiles"]["Row"];
const BUCKET = "family-files";

export class MaterialError extends Error {}

async function ownChild(ctx: ParentContext, childId: string) {
  const { data } = await ctx.supabase.from("child_profiles").select("*").eq("id", childId).eq("family_id", ctx.family.id).maybeSingle();
  if (!data) throw new MaterialError("Child not found.");
  return data;
}

/**
 * Every subject of the child's class with its chapters, whether or not a
 * textbook has been uploaded (parents may have notes for Maths before the book).
 */
async function classSubjects(child: ChildRow) {
  if (!child.grade_id) return [];
  const { data } = await createAdminClient()
    .schema("academic")
    .from("subjects")
    .select("id, name, display_order, chapters(id, chapter_number, title)")
    .eq("grade_id", child.grade_id)
    .eq("board_code", child.board)
    .order("display_order");
  return (data ?? []).map((s) => ({ id: s.id, name: s.name, chapters: [...(s.chapters ?? [])].sort((a, b) => a.chapter_number - b.chapter_number) }));
}

/** Subjects and chapters to tag materials with, and the groups already used. */
export async function materialOptions(ctx: ParentContext, childId: string) {
  const child = await ownChild(ctx, childId);
  const [subjects, { data: groups }] = await Promise.all([
    classSubjects(child),
    ctx.supabase.from("family_documents").select("collection").eq("child_id", child.id).not("collection", "is", null),
  ]);
  const used = [...new Set((groups ?? []).map((g) => g.collection!).filter(Boolean))];
  return {
    child,
    subjects: subjects.map((s) => ({ id: s.id, name: s.name, chapters: s.chapters.map((c) => ({ id: c.id, label: `Ch ${c.chapter_number}: ${c.title}` })) })),
    collections: [...new Set([...used, "Unit test 1", "Unit test 2", "Half-yearly exam", "Final exam"])],
  };
}

/** Where the browser uploads each file of a new material. */
export async function materialUploadPaths(ctx: ParentContext, childId: string, fileNames: string[]) {
  const child = await ownChild(ctx, childId);
  if (!fileNames.length || fileNames.length > MAX_MATERIAL_FILES) throw new MaterialError(`Choose 1 to ${MAX_MATERIAL_FILES} files.`);
  const folder = `${child.family_id}/${child.id}/materials/${crypto.randomUUID()}`;
  return fileNames.map((name, i) => {
    const ext = (name.split(".").pop() ?? "").toLowerCase();
    if (!MATERIAL_TYPES[ext]) throw new MaterialError(`"${name}" isn't a PDF, Word file or photo.`);
    return `${folder}/${String(i + 1).padStart(2, "0")}.${ext}`;
  });
}

export interface NewMaterial {
  title: string;
  kind: MaterialKind;
  subjectId?: string | null;
  chapterId?: string | null;
  collection?: string | null;
  note?: string | null;
  url?: string | null;
  files: { path: string; size: number }[];
}

/** Saves a material and reads its text. Returns its id (status 'ready' or 'failed'). */
export async function addMaterial(ctx: ParentContext, childId: string, input: NewMaterial) {
  const child = await ownChild(ctx, childId);
  if (!MATERIAL_KINDS.some((k) => k.value === input.kind)) throw new MaterialError("Choose what kind of material it is.");
  if (!input.files.length && !input.url) throw new MaterialError("Upload a file or add a link.");
  const prefix = `${child.family_id}/${child.id}/materials/`;
  for (const f of input.files) {
    const ext = (f.path.split(".").pop() ?? "").toLowerCase();
    if (!f.path.startsWith(prefix) || !/^[0-9a-f-]{36}\/\d{2}\.[a-z]+$/.test(f.path.slice(prefix.length)) || !MATERIAL_TYPES[ext]) throw new MaterialError("That upload isn't for this child.");
    if (f.size <= 0 || f.size > MAX_MATERIAL_BYTES) throw new MaterialError("Each file can be up to 25 MB.");
  }
  // Subject and chapter must be from the child's own class.
  const options = await classSubjects(child);
  const subject = input.subjectId ? options.find((s) => s.id === input.subjectId) : null;
  if (input.subjectId && !subject) throw new MaterialError("Choose one of your child's subjects.");
  if (input.chapterId && !subject?.chapters.some((c) => c.id === input.chapterId)) throw new MaterialError("Choose a chapter from that subject.");

  const paths = input.files.map((f) => f.path);
  const firstExt = (paths[0]?.split(".").pop() ?? "").toLowerCase();
  const { data: doc, error } = await ctx.supabase
    .from("family_documents")
    .insert({
      family_id: child.family_id,
      child_id: child.id,
      title: input.title.trim().slice(0, 200) || "Study material",
      document_type: input.kind,
      subject_id: subject?.id ?? null,
      chapter_id: input.chapterId ?? null,
      collection: input.collection?.trim().slice(0, 60) || null,
      note: input.note?.trim().slice(0, 500) || null,
      source_url: input.url || null,
      storage_path: paths[0] ?? null,
      file_paths: paths,
      mime_type: paths.length ? MATERIAL_TYPES[firstExt] : null,
      size_bytes: input.files.reduce((n, f) => n + f.size, 0),
      status: paths.length ? "processing" : "ready",
    })
    .select("id")
    .single();
  if (error || !doc) throw new Error(`Could not save the material: ${error?.message}`);
  if (paths.length) await readAndStore(ctx, child, doc.id, paths);
  else if (input.url) await readLink(ctx, child, doc.id, input.url);
  const { data: saved } = await ctx.supabase.from("family_documents").select("status, error_message, file_paths").eq("id", doc.id).maybeSingle();
  return { id: doc.id, readable: Boolean(saved?.file_paths.length) && saved?.status === "ready", note: saved?.error_message ?? null };
}

/**
 * A link: if it leads to a document (public Google Drive/Docs, Dropbox, a PDF
 * or photo), keep a private copy and read it like an upload. Otherwise it stays
 * a link, with a note saying why the AI can't read it.
 */
async function readLink(ctx: ParentContext, child: ChildRow, documentId: string, link: string) {
  try {
    const file = await fetchDocument(link);
    const path = `${child.family_id}/${child.id}/materials/${crypto.randomUUID()}/01.${file.ext}`;
    const { error } = await ctx.supabase.storage.from(BUCKET).upload(path, file.bytes, { contentType: file.mime, upsert: false });
    if (error) throw new Error(`Could not keep a copy: ${error.message}`);
    await ctx.supabase.from("family_documents").update({ storage_path: path, file_paths: [path], mime_type: file.mime, size_bytes: file.bytes.length, status: "processing", error_message: null }).eq("id", documentId);
    await readAndStore(ctx, child, documentId, [path]);
  } catch (e) {
    const reason = e instanceof LinkError ? e.message : "That link couldn't be read. Upload the file instead.";
    if (!(e instanceof LinkError)) console.error("[materials] link failed", e);
    // Still a useful link for the parent; the note explains why the AI can't use it.
    await ctx.supabase.from("family_documents").update({ status: "ready", error_message: reason }).eq("id", documentId);
  }
}

/** Reads the files' text and stores it as searchable chunks. Never throws for a bad file: marks it failed. */
async function readAndStore(ctx: ParentContext, child: ChildRow, documentId: string, paths: string[]) {
  const admin = createAdminClient();
  try {
    const files = await Promise.all(
      paths.map(async (path) => {
        const { data, error } = await ctx.supabase.storage.from(BUCKET).download(path);
        if (error || !data) throw new ReadError("A file didn't finish uploading. Please try again.");
        return { bytes: new Uint8Array(await data.arrayBuffer()), mime: MATERIAL_TYPES[(path.split(".").pop() ?? "").toLowerCase()] };
      }),
    );
    const { text, pages } = await readMaterial(files);
    const chunks = chunkText(text);
    await admin.from("family_document_chunks").delete().eq("document_id", documentId).eq("family_id", child.family_id);
    const { error } = await admin.from("family_document_chunks").insert(chunks.map((content, i) => ({ document_id: documentId, family_id: child.family_id, chunk_index: i, content, token_count: Math.ceil(content.length / 4) })));
    if (error) throw new Error(error.message);
    // Questions and answers for oral practice (best effort; worked out later if this fails).
    const { data: doc } = await ctx.supabase.from("family_documents").select("document_type").eq("id", documentId).maybeSingle();
    const qa = doc && PRACTICE_KINDS.includes(doc.document_type) ? await extractQa(text, child.grade_id).catch(() => null) : null;
    await ctx.supabase.from("family_documents").update({ status: "ready", page_count: pages, error_message: null, ...(qa ? { qa: qa as unknown as Json } : {}) }).eq("id", documentId);
  } catch (e) {
    const message = e instanceof ReadError ? e.message : "The text couldn't be read. Try again, or upload a clearer file.";
    if (!(e instanceof ReadError)) console.error("[materials] read failed", e);
    await ctx.supabase.from("family_documents").update({ status: "failed", error_message: message }).eq("id", documentId);
  }
}

/** Tries reading a failed material again. */
export async function retryMaterial(ctx: ParentContext, childId: string, documentId: string) {
  const child = await ownChild(ctx, childId);
  const { data } = await ctx.supabase.from("family_documents").select("id, file_paths, source_url").eq("id", documentId).eq("child_id", child.id).maybeSingle();
  if (data && !data.file_paths.length && data.source_url) return readLink(ctx, child, data.id, data.source_url);
  if (!data?.file_paths.length) throw new MaterialError("Nothing to read for that material.");
  await ctx.supabase.from("family_documents").update({ status: "processing", error_message: null }).eq("id", data.id);
  await readAndStore(ctx, child, data.id, data.file_paths);
}

export async function deleteMaterial(ctx: ParentContext, childId: string, documentId: string) {
  const child = await ownChild(ctx, childId);
  const { data } = await ctx.supabase.from("family_documents").select("id, file_paths").eq("id", documentId).eq("child_id", child.id).maybeSingle();
  if (!data) throw new MaterialError("Material not found.");
  const { error } = await ctx.supabase.from("family_documents").delete().eq("id", data.id);
  if (error) throw new Error(error.message);
  if (data.file_paths.length) await ctx.supabase.storage.from(BUCKET).remove(data.file_paths);
}

export interface MaterialItem {
  id: string;
  title: string;
  kind: string;
  subject: string | null;
  chapter: string | null;
  collection: string | null;
  note: string | null;
  url: string | null;
  files: { name: string; url: string }[];
  status: string;
  error: string | null;
  pages: number | null;
  createdAt: string;
  /** Questions found for oral practice (null: not worked out yet). */
  questions: number | null;
  lastPractice: { correct: number; partly: number; asked: number; at: string } | null;
}

export async function listMaterials(ctx: ParentContext, childId: string): Promise<MaterialItem[]> {
  const child = await ownChild(ctx, childId);
  const { data } = await ctx.supabase
    .from("family_documents")
    .select("id, title, document_type, subject_id, chapter_id, collection, note, source_url, file_paths, status, error_message, page_count, created_at, qa")
    .eq("child_id", child.id)
    .order("created_at", { ascending: false })
    .limit(200);
  const docs = data ?? [];
  const allPaths = docs.flatMap((d) => d.file_paths);
  const subjectIds = [...new Set(docs.map((d) => d.subject_id).filter((x): x is string => Boolean(x)))];
  const chapterIds = [...new Set(docs.map((d) => d.chapter_id).filter((x): x is string => Boolean(x)))];
  const [{ data: signed }, { data: subjects }, { data: chapters }] = await Promise.all([
    allPaths.length ? ctx.supabase.storage.from(BUCKET).createSignedUrls(allPaths, 3600) : Promise.resolve({ data: [] as { signedUrl: string }[] }),
    subjectIds.length ? ctx.supabase.schema("academic").from("subjects").select("id, name").in("id", subjectIds) : Promise.resolve({ data: [] as { id: string; name: string }[] }),
    chapterIds.length ? ctx.supabase.schema("academic").from("chapters").select("id, chapter_number, title").in("id", chapterIds) : Promise.resolve({ data: [] as { id: string; chapter_number: number; title: string }[] }),
  ]);
  const urlOf = new Map(allPaths.map((p, i) => [p, signed?.[i]?.signedUrl ?? ""]));
  const { data: practice } = await ctx.supabase.from("practice_attempts").select("document_ids, asked, correct, partly, created_at").eq("child_id", child.id).gt("asked", 0).order("created_at", { ascending: false }).limit(100);
  const lastPracticeOf = (id: string) => {
    const p = (practice ?? []).find((x) => x.document_ids.includes(id));
    return p ? { correct: p.correct, partly: p.partly, asked: p.asked, at: p.created_at } : null;
  };
  const subjectOf = new Map((subjects ?? []).map((s) => [s.id, s.name]));
  const chapterOf = new Map((chapters ?? []).map((c) => [c.id, `Ch ${c.chapter_number}: ${c.title}`]));
  return docs.map((d) => ({
    id: d.id,
    title: d.title,
    kind: d.document_type,
    subject: d.subject_id ? subjectOf.get(d.subject_id) ?? null : null,
    chapter: d.chapter_id ? chapterOf.get(d.chapter_id) ?? null : null,
    collection: d.collection,
    note: d.note,
    url: d.source_url,
    files: d.file_paths.map((p, i) => ({ name: d.file_paths.length > 1 ? `Page ${i + 1}` : "Open file", url: urlOf.get(p) ?? "" })),
    status: d.status,
    error: d.error_message,
    pages: d.page_count,
    createdAt: d.created_at,
    questions: Array.isArray(d.qa) ? d.qa.length : null,
    lastPractice: lastPracticeOf(d.id),
  }));
}

/** Read materials for a test paper: ones for this subject (or no subject), with their groups. */
export async function materialsForTests(ctx: ParentContext, childId: string) {
  const child = await ownChild(ctx, childId);
  const { data } = await ctx.supabase
    .from("family_documents")
    .select("id, title, subject_id, collection, document_type")
    .eq("child_id", child.id)
    .eq("status", "ready")
    .not("file_paths", "eq", "{}")
    .order("created_at", { ascending: false })
    .limit(100);
  return (data ?? []).map((d) => ({ id: d.id, title: d.title, subjectId: d.subject_id, collection: d.collection, kind: d.document_type }));
}

/** The text of the chosen materials, for writing a test paper (capped). */
export async function materialText(ctx: ParentContext, childId: string, documentIds: string[], maxChars = 12_000) {
  if (!documentIds.length) return [];
  const child = await ownChild(ctx, childId);
  const { data: docs } = await ctx.supabase.from("family_documents").select("id, title").eq("child_id", child.id).in("id", documentIds);
  const ids = (docs ?? []).map((d) => d.id);
  if (!ids.length) return [];
  const { data: chunks } = await ctx.supabase.from("family_document_chunks").select("document_id, chunk_index, content").in("document_id", ids).order("chunk_index").limit(400);
  const share = Math.floor(maxChars / ids.length);
  return (docs ?? []).map((d) => {
    let text = "";
    for (const c of (chunks ?? []).filter((x) => x.document_id === d.id)) {
      if (text.length + c.content.length > share) break;
      text += `${c.content}\n\n`;
    }
    return { title: d.title, text: text.trim() };
  }).filter((m) => m.text);
}
