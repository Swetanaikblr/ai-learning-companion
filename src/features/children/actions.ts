"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { KIDS_DEVICE_COOKIE, KIDS_DEVICE_MAX_AGE, kidsCookieOptions } from "@/lib/auth/kids-cookies";
import { requireParent, type ParentContext } from "@/lib/auth/parent";
import { randomToken, sha256Hex } from "@/lib/auth/signed-token";
import {
  basicsSchema,
  createChildSchema,
  interestsSchema,
  issuesToFieldErrors,
  pinSchema,
  preferencesSchema,
  subjectsSchema,
  timetableBlockSchema,
  type ActionResult,
} from "./schema";

const childIdSchema = z.uuid();

const prefsToRow = (p: z.output<typeof preferencesSchema>) => ({
  greeting_style: p.greetingStyle,
  companion_name: p.companionName,
  companion_voice_gender: p.companionVoiceGender,
  learning_style: p.learningStyle,
  tutor_tone: p.tutorTone,
  difficulty_preference: p.difficultyPreference,
  preferred_language: p.preferredLanguage,
  preferred_study_time: p.preferredStudyTime,
  session_length_minutes: p.sessionLengthMinutes,
  break_interval_minutes: p.breakIntervalMinutes,
  daily_study_goal_minutes: p.dailyStudyGoalMinutes,
  study_reminders_enabled: p.studyRemindersEnabled,
  study_reminder_lead_minutes: p.studyReminderLeadMinutes,
  health_reminders_enabled: p.healthRemindersEnabled,
});

/** Confirms the child is visible to this parent (RLS hides other families' children). */
async function requireOwnChild(ctx: ParentContext, childId: unknown) {
  const id = childIdSchema.safeParse(childId);
  if (!id.success) return null;
  const { data } = await ctx.supabase
    .from("child_profiles")
    .select("id, family_id, grade_id")
    .eq("id", id.data)
    .eq("family_id", ctx.family.id)
    .maybeSingle();
  return data;
}

const NOT_FOUND: ActionResult = { error: "We couldn't find that child in your family." };
const FAILED: ActionResult = { error: "Something went wrong while saving. Please try again." };

// ---------------------------------------------------------------------------
// Registration wizard
// ---------------------------------------------------------------------------
export async function createChild(input: unknown): Promise<ActionResult> {
  const ctx = await requireParent();
  const parsed = createChildSchema.safeParse(input);
  if (!parsed.success) {
    return { error: "Please check the highlighted fields.", fieldErrors: issuesToFieldErrors(parsed.error) };
  }
  const { basics, subjects, timetable, interests, preferences, access } = parsed.data;

  const { data: childId, error } = await ctx.supabase.rpc("create_child_profile", {
    target_family_id: ctx.family.id,
    profile: {
      first_name: basics.firstName,
      last_name: basics.lastName,
      display_name: basics.displayName,
      date_of_birth: basics.dateOfBirth,
      grade_id: basics.gradeId,
      board: basics.board,
      school_name: basics.schoolName,
      avatar_emoji: basics.avatarEmoji,
      subject_ids: subjects.subjectIds,
      interests: interests.interests,
      timetable: timetable.timetable.map((b) => ({
        title: b.title,
        activity_type: b.activityType,
        subject_id: b.subjectId,
        days: b.days,
        start_time: b.startTime,
        end_time: b.endTime,
      })),
      preferences: prefsToRow(preferences),
      pin: access.pin,
    },
  });

  if (error || !childId) {
    if (error?.message.includes("grade")) {
      return { error: "Some subjects don't match the selected grade. Please re-select subjects." };
    }
    return FAILED;
  }

  revalidatePath("/dashboard");
  redirect(`/children/${childId}?created=1`);
}

// ---------------------------------------------------------------------------
// Editing an existing child
// ---------------------------------------------------------------------------
export async function updateBasics(childId: string, input: unknown): Promise<ActionResult> {
  const ctx = await requireParent();
  if (!(await requireOwnChild(ctx, childId))) return NOT_FOUND;
  const parsed = basicsSchema.safeParse(input);
  if (!parsed.success) return { fieldErrors: issuesToFieldErrors(parsed.error) };
  const b = parsed.data;

  const { error } = await ctx.supabase
    .from("child_profiles")
    .update({
      first_name: b.firstName,
      last_name: b.lastName || null,
      display_name: b.displayName || null,
      date_of_birth: b.dateOfBirth || null,
      grade_id: b.gradeId,
      board: b.board,
      school_name: b.schoolName || null,
      avatar_emoji: b.avatarEmoji,
    })
    .eq("id", childId);
  if (error) return FAILED;
  revalidatePath(`/children/${childId}`);
  return { ok: true, message: "Profile saved." };
}

export async function updateSubjects(childId: string, input: unknown): Promise<ActionResult> {
  const ctx = await requireParent();
  if (!(await requireOwnChild(ctx, childId))) return NOT_FOUND;
  const parsed = subjectsSchema.safeParse(input);
  if (!parsed.success) return { fieldErrors: issuesToFieldErrors(parsed.error) };

  const { data: current, error: readError } = await ctx.supabase
    .from("child_subjects")
    .select("subject_id")
    .eq("child_id", childId);
  if (readError) return FAILED;

  const wanted = new Set(parsed.data.subjectIds);
  const existing = new Set((current ?? []).map((r) => r.subject_id));
  const toRemove = [...existing].filter((id) => !wanted.has(id));
  const toAdd = [...wanted].filter((id) => !existing.has(id));

  if (toRemove.length) {
    const { error } = await ctx.supabase.from("child_subjects").delete().eq("child_id", childId).in("subject_id", toRemove);
    if (error) return FAILED;
  }
  if (toAdd.length) {
    const { error } = await ctx.supabase.from("child_subjects").insert(toAdd.map((subject_id) => ({ child_id: childId, subject_id })));
    if (error) return { error: "Some subjects don't match this child's grade." };
  }
  revalidatePath(`/children/${childId}`);
  return { ok: true, message: "Subjects saved." };
}

export async function addTimetableBlock(childId: string, input: unknown): Promise<ActionResult> {
  const ctx = await requireParent();
  if (!(await requireOwnChild(ctx, childId))) return NOT_FOUND;
  const parsed = timetableBlockSchema.safeParse(input);
  if (!parsed.success) return { fieldErrors: issuesToFieldErrors(parsed.error) };
  const b = parsed.data;

  const { error } = await ctx.supabase.from("timetable_entries").insert(
    b.days.map((day) => ({
      child_id: childId,
      title: b.title,
      activity_type: b.activityType,
      subject_id: b.subjectId || null,
      day_of_week: day,
      start_time: b.startTime,
      end_time: b.endTime,
    })),
  );
  if (error) return FAILED;
  revalidatePath(`/children/${childId}`);
  return { ok: true, message: "Added to the timetable." };
}

export async function deleteTimetableEntry(childId: string, entryId: string): Promise<ActionResult> {
  const ctx = await requireParent();
  if (!(await requireOwnChild(ctx, childId)) || !childIdSchema.safeParse(entryId).success) return NOT_FOUND;
  const { error } = await ctx.supabase.from("timetable_entries").delete().eq("id", entryId).eq("child_id", childId);
  if (error) return FAILED;
  revalidatePath(`/children/${childId}`);
  return { ok: true };
}

export async function updateInterests(childId: string, input: unknown): Promise<ActionResult> {
  const ctx = await requireParent();
  if (!(await requireOwnChild(ctx, childId))) return NOT_FOUND;
  const parsed = interestsSchema.safeParse(input);
  if (!parsed.success) return { fieldErrors: issuesToFieldErrors(parsed.error) };

  const { error: delError } = await ctx.supabase.from("child_interests").delete().eq("child_id", childId);
  if (delError) return FAILED;
  if (parsed.data.interests.length) {
    const { error } = await ctx.supabase
      .from("child_interests")
      .insert(parsed.data.interests.map((i) => ({ child_id: childId, interest: i.interest, category: i.category })));
    if (error) return FAILED;
  }
  revalidatePath(`/children/${childId}`);
  return { ok: true, message: "Interests saved." };
}

export async function updatePreferences(childId: string, input: unknown): Promise<ActionResult> {
  const ctx = await requireParent();
  if (!(await requireOwnChild(ctx, childId))) return NOT_FOUND;
  const parsed = preferencesSchema.safeParse(input);
  if (!parsed.success) return { fieldErrors: issuesToFieldErrors(parsed.error) };

  const { error } = await ctx.supabase.from("child_preferences").update(prefsToRow(parsed.data)).eq("child_id", childId);
  if (error) return FAILED;

  // Keep the default health reminders in step with the toggle.
  const { data: reminders } = await ctx.supabase.from("health_reminders").select("id").eq("child_id", childId);
  if (parsed.data.healthRemindersEnabled && !reminders?.length) {
    await ctx.supabase.from("health_reminders").insert([
      { child_id: childId, reminder_type: "eye_rest", title: "Rest your eyes", message: "Look at something far away for 20 seconds.", schedule_kind: "interval", interval_minutes: 20 },
      { child_id: childId, reminder_type: "water", title: "Drink some water", message: "Time for a sip of water!", schedule_kind: "interval", interval_minutes: 60 },
      { child_id: childId, reminder_type: "stretch", title: "Stretch break", message: "Stand up and stretch for a minute.", schedule_kind: "interval", interval_minutes: 45 },
    ]);
  } else {
    await ctx.supabase.from("health_reminders").update({ is_active: parsed.data.healthRemindersEnabled }).eq("child_id", childId);
  }

  revalidatePath(`/children/${childId}`);
  return { ok: true, message: "Preferences saved." };
}

export async function setChildPin(childId: string, input: unknown): Promise<ActionResult> {
  const ctx = await requireParent();
  if (!(await requireOwnChild(ctx, childId))) return NOT_FOUND;
  const parsed = pinSchema.safeParse(input);
  if (!parsed.success) return { fieldErrors: issuesToFieldErrors(parsed.error) };

  const { error } = await ctx.supabase.rpc("set_child_pin", { target_child_id: childId, new_pin: parsed.data.pin });
  if (error) return { error: error.message.includes("easy") ? "That PIN is too easy to guess." : FAILED.error };
  revalidatePath(`/children/${childId}`);
  return { ok: true, message: "PIN updated. Any lock on the profile has been cleared." };
}

// ---------------------------------------------------------------------------
// Kids mode devices
// ---------------------------------------------------------------------------

/**
 * Turns this browser into a Kids-mode device for the family, then signs the
 * parent out so children never hold the parent's session.
 */
export async function openKidsMode(formData: FormData) {
  const ctx = await requireParent();
  const label = z.string().trim().min(1).max(60).catch("Family device").parse(formData.get("label") ?? "Family device");

  const token = randomToken();
  const { error } = await ctx.supabase.from("child_access_devices").insert({
    family_id: ctx.family.id,
    token_hash: await sha256Hex(token),
    label,
    created_by: ctx.userId,
  });
  if (error) throw new Error("Could not set up Kids mode on this device.");

  const cookieStore = await cookies();
  cookieStore.set(KIDS_DEVICE_COOKIE, token, kidsCookieOptions(KIDS_DEVICE_MAX_AGE));
  await ctx.supabase.auth.signOut();
  redirect("/kids");
}

export async function revokeDevice(formData: FormData) {
  const ctx = await requireParent();
  const id = childIdSchema.safeParse(formData.get("deviceId"));
  if (!id.success) return;
  await ctx.supabase
    .from("child_access_devices")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", id.data)
    .eq("family_id", ctx.family.id);
  revalidatePath("/settings");
}

/**
 * Removes a child profile (soft delete): switched off and hidden everywhere,
 * Kids mode signs them out, but all their data is kept and can be restored.
 * The parent confirms by typing the child's first name.
 */
export async function removeChild(childId: string, confirmName: string): Promise<ActionResult> {
  const ctx = await requireParent();
  if (!(await requireOwnChild(ctx, childId))) return NOT_FOUND;
  const { data: child } = await ctx.supabase.from("child_profiles").select("first_name").eq("id", childId).maybeSingle();
  if (!child || confirmName.trim().toLowerCase() !== child.first_name.trim().toLowerCase()) return { error: `Type ${child?.first_name ?? "the child's first name"} to confirm.` };
  const { error } = await ctx.supabase.from("child_profiles").update({ is_active: false, deleted_at: new Date().toISOString() }).eq("id", childId);
  if (error) return FAILED;
  revalidatePath("/dashboard");
  redirect("/dashboard?removed=1");
}

/** Brings back a removed child profile with everything it had. */
export async function restoreChild(childId: string): Promise<ActionResult> {
  const ctx = await requireParent();
  if (!(await requireOwnChild(ctx, childId))) return NOT_FOUND;
  const { error } = await ctx.supabase.from("child_profiles").update({ is_active: true, deleted_at: null }).eq("id", childId);
  if (error) return FAILED;
  revalidatePath("/dashboard");
  return { ok: true, message: "Profile restored." };
}
