import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database, Json } from "@/types/database";
import { cleanTitle, pngSize } from "./canvas";

/*
 * The child's drawings: PNGs in the family's private storage folder plus a
 * media_assets row (kind 'drawing'). Kids mode has no Supabase user session, so
 * this uses the admin client with every query scoped to the verified child.
 */

type ChildRow = Database["public"]["Tables"]["child_profiles"]["Row"];

export class DrawingError extends Error {}

const BUCKET = "family-files";
export const MAX_DRAWING_BYTES = 4 * 1024 * 1024;
const MAX_DRAWINGS = 200;

const isPng = (b: Uint8Array) => b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a;


export async function listDrawings(child: ChildRow, limit = 60) {
  const admin = createAdminClient();
  const { data } = await admin
    .from("media_assets")
    .select("id, title, storage_path, width, height, created_at, updated_at")
    .eq("child_id", child.id)
    .eq("kind", "drawing")
    .order("updated_at", { ascending: false })
    .limit(limit);
  const rows = data ?? [];
  const { data: signed } = rows.length ? await admin.storage.from(BUCKET).createSignedUrls(rows.map((r) => r.storage_path), 3600) : { data: [] };
  return rows.map((r, i) => ({ id: r.id, title: r.title ?? "My drawing", url: signed?.[i]?.signedUrl ?? "", updatedAt: r.updated_at }));
}

/** Saves a new drawing, or replaces an existing one of this child's (same id). Returns its id. */
export async function saveDrawing(child: ChildRow, bytes: Uint8Array, opts: { id?: string | null; title?: string | null }) {
  if (!isPng(bytes)) throw new DrawingError("That isn't a drawing.");
  if (bytes.length > MAX_DRAWING_BYTES) throw new DrawingError("That drawing is too big to save.");
  const { width, height } = pngSize(bytes);
  if (!width || !height || width > 4000 || height > 4000) throw new DrawingError("That drawing is too big to save.");
  const admin = createAdminClient();
  const title = cleanTitle(opts.title);

  if (opts.id) {
    const { data: existing } = await admin.from("media_assets").select("id, storage_path").eq("id", opts.id).eq("child_id", child.id).eq("kind", "drawing").maybeSingle();
    if (!existing) throw new DrawingError("That drawing isn't yours.");
    const { error } = await admin.storage.from(BUCKET).upload(existing.storage_path, bytes, { contentType: "image/png", upsert: true });
    if (error) throw new Error(`Could not save the drawing: ${error.message}`);
    await admin.from("media_assets").update({ title, size_bytes: bytes.length, width, height }).eq("id", existing.id);
    return existing.id;
  }

  const { count } = await admin.from("media_assets").select("id", { count: "exact", head: true }).eq("child_id", child.id).eq("kind", "drawing");
  if ((count ?? 0) >= MAX_DRAWINGS) throw new DrawingError(`Your gallery is full (${MAX_DRAWINGS} drawings). Delete some old ones first.`);
  const path = `${child.family_id}/${child.id}/drawings/${crypto.randomUUID()}.png`;
  const { error } = await admin.storage.from(BUCKET).upload(path, bytes, { contentType: "image/png", upsert: false });
  if (error) throw new Error(`Could not save the drawing: ${error.message}`);
  const { data: row, error: rowError } = await admin
    .from("media_assets")
    .insert({ family_id: child.family_id, child_id: child.id, kind: "drawing", title, storage_path: path, mime_type: "image/png", size_bytes: bytes.length, width, height, metadata: { canvas: "sketchpad" } as Json })
    .select("id")
    .single();
  if (rowError || !row) {
    await admin.storage.from(BUCKET).remove([path]);
    throw new Error(`Could not save the drawing: ${rowError?.message}`);
  }
  return row.id;
}

export async function deleteDrawing(child: ChildRow, id: string) {
  const admin = createAdminClient();
  const { data } = await admin.from("media_assets").select("id, storage_path").eq("id", id).eq("child_id", child.id).eq("kind", "drawing").maybeSingle();
  if (!data) throw new DrawingError("That drawing isn't yours.");
  await admin.storage.from(BUCKET).remove([data.storage_path]);
  await admin.from("media_assets").delete().eq("id", data.id);
}
