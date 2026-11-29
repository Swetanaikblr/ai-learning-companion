"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireParent } from "@/lib/auth/parent";
import { MaterialError, addMaterial, deleteMaterial, materialUploadPaths, retryMaterial } from "./server";
import { MATERIAL_KINDS } from "./text";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

function failure(error: unknown): { ok: false; error: string } {
  if (error instanceof MaterialError) return { ok: false, error: error.message };
  console.error("[materials]", error instanceof Error ? error.message : error);
  return { ok: false, error: "Something went wrong. Please try again." };
}

const uuid = z.uuid();
const page = (childId: string) => `/children/${childId}/materials`;

export async function startMaterialUpload(childId: string, fileNames: string[]): Promise<Result<{ paths: string[] }>> {
  try {
    if (!uuid.safeParse(childId).success) throw new MaterialError("Child not found.");
    const names = z.array(z.string().min(1).max(300)).min(1).max(20).parse(fileNames);
    return { ok: true, paths: await materialUploadPaths(await requireParent(), childId, names) };
  } catch (error) {
    return failure(error);
  }
}

const materialSchema = z.object({
  title: z.string().trim().min(1, "Give it a title").max(200),
  kind: z.enum(MATERIAL_KINDS.map((k) => k.value) as [string, ...string[]]),
  subjectId: z.uuid().nullish(),
  chapterId: z.uuid().nullish(),
  collection: z.string().trim().max(60).nullish(),
  note: z.string().trim().max(500).nullish(),
  url: z
    .string()
    .trim()
    .max(1000)
    .refine((u) => !u || /^https?:\/\/[^\s]+\.[^\s]+/i.test(u), "That link doesn't look right (it should start with https://).")
    .nullish(),
  files: z.array(z.object({ path: z.string().max(500), size: z.number().int().min(1) })).max(20),
});

/** Saves a material and reads its text (can take up to a minute for photos). */
export async function saveMaterial(childId: string, input: unknown): Promise<Result<{ id: string; readable: boolean; note: string | null }>> {
  try {
    if (!uuid.safeParse(childId).success) throw new MaterialError("Child not found.");
    const parsed = materialSchema.safeParse(input);
    if (!parsed.success) throw new MaterialError(parsed.error.issues[0]?.message ?? "Check the form.");
    const saved = await addMaterial(await requireParent(), childId, { ...parsed.data, kind: parsed.data.kind as never, url: parsed.data.url || null });
    revalidatePath(page(childId));
    return { ok: true, ...saved };
  } catch (error) {
    return failure(error);
  }
}

export async function retryReading(childId: string, documentId: string): Promise<Result> {
  try {
    if (!uuid.safeParse(childId).success || !uuid.safeParse(documentId).success) throw new MaterialError("Material not found.");
    await retryMaterial(await requireParent(), childId, documentId);
    revalidatePath(page(childId));
    return { ok: true };
  } catch (error) {
    return failure(error);
  }
}

export async function removeMaterial(childId: string, documentId: string): Promise<Result> {
  try {
    if (!uuid.safeParse(childId).success || !uuid.safeParse(documentId).success) throw new MaterialError("Material not found.");
    await deleteMaterial(await requireParent(), childId, documentId);
    revalidatePath(page(childId));
    return { ok: true };
  } catch (error) {
    return failure(error);
  }
}
