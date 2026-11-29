"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireParent } from "@/lib/auth/parent";
import { VideoError, addYouTubeVideos, findVideos, recordUpload, removeVideo, setVisible, uploadPath } from "./server";
import type { FoundVideo } from "./youtube";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string; code?: string };

function failure(error: unknown): { ok: false; error: string; code?: string } {
  if (error instanceof VideoError) return { ok: false, error: error.message, code: error.code };
  console.error("[videos]", error instanceof Error ? error.message : error);
  return { ok: false, error: "Something went wrong. Please try again." };
}

const childId = z.uuid();
const page = (id: string) => `/children/${id}/videos`;

export async function searchVideos(child: string, input: string): Promise<Result<{ videos: (FoundVideo & { added: boolean })[] }>> {
  try {
    if (!childId.safeParse(child).success) throw new VideoError("Child not found.", "invalid");
    return { ok: true, videos: await findVideos(await requireParent(), child, z.string().max(500).parse(input)) };
  } catch (error) {
    return failure(error);
  }
}

const picksSchema = z.array(z.object({ youtubeId: z.string().regex(/^[A-Za-z0-9_-]{11}$/), durationSeconds: z.number().int().min(0).max(86400).nullable() })).min(1).max(20);

export async function addVideos(child: string, picks: unknown): Promise<Result<{ added: number }>> {
  try {
    if (!childId.safeParse(child).success) throw new VideoError("Child not found.", "invalid");
    const parsed = picksSchema.safeParse(picks);
    if (!parsed.success) throw new VideoError("Tick at least one video.", "invalid");
    const added = await addYouTubeVideos(await requireParent(), child, parsed.data);
    revalidatePath(page(child));
    return { ok: true, added };
  } catch (error) {
    return failure(error);
  }
}

export async function startUpload(child: string, fileName: string): Promise<Result<{ path: string }>> {
  try {
    if (!childId.safeParse(child).success) throw new VideoError("Child not found.", "invalid");
    return { ok: true, path: await uploadPath(await requireParent(), child, z.string().max(300).parse(fileName)) };
  } catch (error) {
    return failure(error);
  }
}

const uploadSchema = z.object({ path: z.string().max(500), title: z.string().max(200), mimeType: z.string().max(50), size: z.number().int().min(1) });

export async function finishUpload(child: string, input: unknown): Promise<Result> {
  try {
    if (!childId.safeParse(child).success) throw new VideoError("Child not found.", "invalid");
    const parsed = uploadSchema.safeParse(input);
    if (!parsed.success) throw new VideoError("Upload details are missing.", "invalid");
    await recordUpload(await requireParent(), child, parsed.data);
    revalidatePath(page(child));
    return { ok: true };
  } catch (error) {
    return failure(error);
  }
}

export async function toggleVideo(child: string, source: string, id: string, visible: boolean): Promise<Result> {
  try {
    if (!childId.safeParse(child).success || !z.uuid().safeParse(id).success) throw new VideoError("Video not found.", "invalid");
    const kind = z.enum(["youtube", "upload", "class"]).parse(source);
    await setVisible(await requireParent(), child, kind, id, Boolean(visible));
    revalidatePath(page(child));
    return { ok: true };
  } catch (error) {
    return failure(error);
  }
}

export async function deleteVideo(child: string, id: string): Promise<Result> {
  try {
    if (!childId.safeParse(child).success || !z.uuid().safeParse(id).success) throw new VideoError("Video not found.", "invalid");
    await removeVideo(await requireParent(), child, id);
    revalidatePath(page(child));
    return { ok: true };
  } catch (error) {
    return failure(error);
  }
}
