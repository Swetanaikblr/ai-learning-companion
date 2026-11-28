import { z } from "zod";
import {
  ACTIVITY_TYPES,
  AVATARS,
  BOARDS,
  DIFFICULTIES,
  GREETING_STYLES,
  INTEREST_CATEGORIES,
  LANGUAGES,
  LEARNING_STYLES,
  STUDY_TIMES,
  TUTOR_TONES,
  values,
} from "./options";

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM");
const toMinutes = (value: string) => {
  const [h, m] = value.split(":").map(Number);
  return h * 60 + m;
};

export const basicsSchema = z.object({
  firstName: z.string().trim().min(1, "Enter your child's first name").max(80),
  lastName: z.string().trim().max(80).optional().default(""),
  displayName: z.string().trim().max(40, "Keep it under 40 characters").optional().default(""),
  dateOfBirth: z
    .string()
    .optional()
    .default("")
    .refine((value) => {
      if (!value) return true;
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return false;
      const age = (Date.now() - date.getTime()) / (365.25 * 24 * 3600 * 1000);
      return age >= 5 && age <= 19;
    }, "Enter a valid date of birth"),
  gradeId: z.coerce.number().int().min(6, "Choose a grade").max(10, "Choose a grade"),
  board: z.enum(values(BOARDS)),
  schoolName: z.string().trim().max(120).optional().default(""),
  avatarEmoji: z.enum(AVATARS),
});

export const subjectsSchema = z.object({
  subjectIds: z.array(z.uuid()).min(1, "Choose at least one subject").max(15),
});

export const timetableBlockSchema = z
  .object({
    title: z.string().trim().min(1, "Give it a name").max(120),
    activityType: z.enum(values(ACTIVITY_TYPES)),
    days: z.array(z.number().int().min(1).max(7)).min(1, "Pick at least one day").max(7),
    startTime: time,
    endTime: time,
    subjectId: z.uuid().optional().or(z.literal("")).default(""),
  })
  // An end time earlier than the start means the activity ends the next day (e.g. Sleep 22:00–07:00).
  .refine((block) => toMinutes(block.endTime) !== toMinutes(block.startTime), {
    path: ["endTime"],
    message: "Start and end can't be the same time",
  })
  .transform((block) => ({ ...block, days: [...new Set(block.days)].sort() }));

export const timetableSchema = z.object({
  timetable: z.array(timetableBlockSchema).max(40, "That's a lot of activities: keep it under 40"),
});

export const interestSchema = z.object({
  interest: z.string().trim().min(1).max(40, "Keep each interest under 40 characters"),
  category: z.enum(values(INTEREST_CATEGORIES)),
});

export const interestsSchema = z.object({
  interests: z
    .array(interestSchema)
    .max(20, "Up to 20 interests")
    .refine((list) => new Set(list.map((i) => i.interest.toLowerCase())).size === list.length, "Each interest only once"),
});

/** The Kids-mode companion's name: letters, spaces and simple punctuation (same rule as the database). */
export const companionNameSchema = z
  .string()
  .trim()
  .min(1, "Give your companion a name")
  .max(20, "Keep it under 20 characters")
  .refine((v) => !/[<>{}[\]\\/@#$%^*=+|~`"0-9]/.test(v), "Use letters only");

export const preferencesSchema = z
  .object({
    greetingStyle: z.enum(values(GREETING_STYLES)),
    companionName: companionNameSchema.default("Echo"),
    companionVoiceGender: z.enum(["female", "male"]).default("female"),
    learningStyle: z.enum(values(LEARNING_STYLES)),
    tutorTone: z.enum(values(TUTOR_TONES)),
    difficultyPreference: z.enum(values(DIFFICULTIES)),
    preferredLanguage: z.enum(values(LANGUAGES)),
    preferredStudyTime: z.enum(values(STUDY_TIMES)),
    sessionLengthMinutes: z.coerce.number().int().min(10, "At least 10 minutes").max(120, "At most 120 minutes"),
    breakIntervalMinutes: z.coerce.number().int().min(5, "At least 5 minutes").max(60, "At most 60 minutes"),
    dailyStudyGoalMinutes: z.coerce.number().int().min(15, "At least 15 minutes").max(300, "At most 5 hours"),
    studyRemindersEnabled: z.boolean(),
    studyReminderLeadMinutes: z.coerce.number().int().min(0).max(60, "At most 60 minutes before"),
    healthRemindersEnabled: z.boolean(),
  })
  .refine((p) => p.breakIntervalMinutes <= p.sessionLengthMinutes, {
    path: ["breakIntervalMinutes"],
    message: "Breaks should come before the session ends",
  });

export const pinSchema = z
  .object({
    pin: z
      .string()
      .regex(/^\d{4,6}$/, "Use 4 to 6 digits")
      .refine((pin) => !/^(\d)\1+$/.test(pin), "Avoid repeating the same digit")
      .refine((pin) => !["1234", "12345", "123456", "4321", "54321", "654321"].includes(pin), "That PIN is too easy to guess"),
    pinConfirm: z.string(),
  })
  .refine((p) => p.pin === p.pinConfirm, { path: ["pinConfirm"], message: "PINs do not match" });

export const createChildSchema = z.object({
  basics: basicsSchema,
  subjects: subjectsSchema,
  timetable: timetableSchema,
  interests: interestsSchema,
  preferences: preferencesSchema,
  access: pinSchema,
});

// Form state uses the parsed (output) shapes; the server re-validates everything.
export type Basics = z.output<typeof basicsSchema>;
export type TimetableBlock = z.output<typeof timetableBlockSchema>;
export type Interest = z.output<typeof interestSchema>;
export type Preferences = z.output<typeof preferencesSchema>;
export type CreateChildInput = z.output<typeof createChildSchema>;

export const DEFAULT_PREFERENCES: Preferences = {
  greetingStyle: "cheerful",
  companionName: "Echo",
  companionVoiceGender: "female",
  learningStyle: "mixed",
  tutorTone: "encouraging",
  difficultyPreference: "balanced",
  preferredLanguage: "en",
  preferredStudyTime: "evening",
  sessionLengthMinutes: 30,
  breakIntervalMinutes: 25,
  dailyStudyGoalMinutes: 60,
  studyRemindersEnabled: true,
  studyReminderLeadMinutes: 10,
  healthRemindersEnabled: true,
};

/** Flattens zod issues into { "basics.firstName": "message" }. */
export function issuesToFieldErrors(error: z.ZodError): Record<string, string> {
  const result: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".");
    if (!result[key]) result[key] = issue.message;
  }
  return result;
}

export interface ActionResult {
  ok?: boolean;
  error?: string;
  fieldErrors?: Record<string, string>;
  message?: string;
}
