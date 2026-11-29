"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireParent } from "@/lib/auth/parent";
import { DURATIONS, TOTAL_MARKS } from "./paper";
import { TestError, adjustMarks, createTestPaper, deleteTest, regeneratePaper, scheduleExam, unscheduleExam } from "./server";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

function failure(error: unknown): { ok: false; error: string } {
  if (error instanceof TestError) return { ok: false, error: error.message };
  console.error("[tests]", error instanceof Error ? error.message : error);
  return { ok: false, error: "Something went wrong. Please try again." };
}

const newTestSchema = z.object({
  childId: z.uuid(),
  subjectId: z.uuid("Choose a subject"),
  chapterIds: z.array(z.uuid()).min(1, "Choose at least one chapter").max(10, "Up to 10 chapters"),
  totalMarks: z.number().refine((n) => (TOTAL_MARKS as readonly number[]).includes(n), "Choose the total marks"),
  minutes: z.number().refine((n) => (DURATIONS as readonly number[]).includes(n), "Choose the time allowed"),
  title: z.string().trim().max(200).optional(),
  materialIds: z.array(z.uuid()).max(30).optional(),
});

export async function createTest(input: unknown): Promise<Result<{ testId: string }>> {
  try {
    const parsed = newTestSchema.safeParse(input);
    if (!parsed.success) throw new TestError(parsed.error.issues[0]?.message ?? "Check the form.");
    const ctx = await requireParent();
    const { childId, ...rest } = parsed.data;
    const testId = await createTestPaper(ctx, childId, rest);
    revalidatePath(`/children/${childId}/tests`);
    return { ok: true, testId };
  } catch (error) {
    return failure(error);
  }
}

const ids = z.object({ childId: z.uuid(), testId: z.uuid() });

export async function regenerateTest(childId: string, testId: string): Promise<Result> {
  try {
    if (!ids.safeParse({ childId, testId }).success) throw new TestError("Test not found.");
    await regeneratePaper(await requireParent(), childId, testId);
    revalidatePath(`/children/${childId}/tests/${testId}`);
    return { ok: true };
  } catch (error) {
    return failure(error);
  }
}

export async function scheduleTest(childId: string, testId: string, scheduledAtIso: string, minutes: number): Promise<Result> {
  try {
    if (!ids.safeParse({ childId, testId }).success) throw new TestError("Test not found.");
    if (!(DURATIONS as readonly number[]).includes(minutes)) throw new TestError("Choose the time allowed.");
    await scheduleExam(await requireParent(), childId, testId, new Date(scheduledAtIso), minutes);
    revalidatePath(`/children/${childId}/tests/${testId}`);
    revalidatePath(`/children/${childId}/tests`);
    return { ok: true };
  } catch (error) {
    return failure(error);
  }
}

export async function unscheduleTest(childId: string, testId: string): Promise<Result> {
  try {
    if (!ids.safeParse({ childId, testId }).success) throw new TestError("Test not found.");
    await unscheduleExam(await requireParent(), childId, testId);
    revalidatePath(`/children/${childId}/tests/${testId}`);
    return { ok: true };
  } catch (error) {
    return failure(error);
  }
}

export async function removeTest(childId: string, testId: string): Promise<Result> {
  try {
    if (!ids.safeParse({ childId, testId }).success) throw new TestError("Test not found.");
    await deleteTest(await requireParent(), childId, testId);
    revalidatePath(`/children/${childId}/tests`);
    return { ok: true };
  } catch (error) {
    return failure(error);
  }
}

export async function changeMarks(childId: string, testId: string, questionId: string, marks: number): Promise<Result> {
  try {
    if (!ids.safeParse({ childId, testId }).success || !z.uuid().safeParse(questionId).success) throw new TestError("Answer not found.");
    if (!Number.isFinite(marks)) throw new TestError("Enter a number.");
    await adjustMarks(await requireParent(), childId, testId, questionId, marks);
    revalidatePath(`/children/${childId}/tests/${testId}`);
    revalidatePath(`/children/${childId}/tests`);
    return { ok: true };
  } catch (error) {
    return failure(error);
  }
}
