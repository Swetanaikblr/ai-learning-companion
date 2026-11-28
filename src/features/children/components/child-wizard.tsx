"use client";

import { useMemo, useState, useTransition } from "react";
import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils/cn";
import { createChild } from "../actions";
import { activityMeta, BOARDS, DAYS, GREETING_STYLES } from "../options";
import type { SubjectOption } from "../queries";
import {
  basicsSchema,
  DEFAULT_PREFERENCES,
  interestsSchema,
  issuesToFieldErrors,
  pinSchema,
  preferencesSchema,
  subjectsSchema,
  timetableSchema,
  type Basics,
  type Interest,
  type Preferences,
  type TimetableBlock,
} from "../schema";
import {
  BasicsFields,
  GreetingPicker,
  InterestsPicker,
  PinFields,
  SectionTitle,
  StudyPreferencesFields,
  SubjectPicker,
  TimetableBlockForm,
  WeekView,
} from "./sections";

const STEPS = [
  { key: "basics", title: "About", emoji: "👋" },
  { key: "subjects", title: "Subjects", emoji: "📚" },
  { key: "timetable", title: "Day plan", emoji: "🗓️" },
  { key: "interests", title: "Interests", emoji: "🎨" },
  { key: "preferences", title: "Study style", emoji: "⏱️" },
  { key: "access", title: "PIN & review", emoji: "🔐" },
] as const;

export function ChildWizard({ subjects }: { subjects: SubjectOption[] }) {
  const [step, setStep] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [pending, startTransition] = useTransition();

  const [basics, setBasics] = useState<Basics>({ firstName: "", lastName: "", displayName: "", dateOfBirth: "", gradeId: undefined as unknown as number, board: "CBSE", schoolName: "", avatarEmoji: "🦊" });
  const [subjectIds, setSubjectIds] = useState<string[]>([]);
  const [timetable, setTimetable] = useState<TimetableBlock[]>([]);
  const [interests, setInterests] = useState<Interest[]>([]);
  const [preferences, setPreferences] = useState<Preferences>(DEFAULT_PREFERENCES);
  const [access, setAccess] = useState({ pin: "", pinConfirm: "" });

  const name = basics.displayName || basics.firstName;
  const gradeSubjects = subjects.filter((s) => s.grade_id === basics.gradeId);

  const changeBasics = (next: Basics) => {
    // Keep only subjects that belong to the newly chosen grade.
    if (next.gradeId !== basics.gradeId) setSubjectIds([]);
    setBasics(next);
  };

  const validators = [
    () => basicsSchema.safeParse(basics),
    () => subjectsSchema.safeParse({ subjectIds }),
    () => timetableSchema.safeParse({ timetable }),
    () => interestsSchema.safeParse({ interests }),
    () => preferencesSchema.safeParse(preferences),
    () => pinSchema.safeParse(access),
  ];
  const prefixes = ["", "", "", "", "", ""];

  const validateStep = (index: number) => {
    const result = validators[index]();
    if (result.success) {
      setErrors({});
      return true;
    }
    const fieldErrors = issuesToFieldErrors(result.error);
    setErrors(Object.fromEntries(Object.entries(fieldErrors).map(([k, v]) => [prefixes[index] + k, v])));
    return false;
  };

  const next = () => {
    if (validateStep(step)) {
      setStep((s) => Math.min(s + 1, STEPS.length - 1));
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };
  const back = () => {
    setErrors({});
    setStep((s) => Math.max(s - 1, 0));
  };

  const submit = () => {
    if (!validateStep(step)) return;
    setFormError(undefined);
    startTransition(async () => {
      const result = await createChild({ basics, subjects: { subjectIds }, timetable: { timetable }, interests: { interests }, preferences, access });
      // On success the action redirects; anything returned is an error.
      if (result?.error) {
        setFormError(result.error);
        const firstBad = STEPS.findIndex((s) => Object.keys(result.fieldErrors ?? {}).some((k) => k.startsWith(s.key)));
        if (firstBad >= 0) setStep(firstBad);
        const stripped = Object.fromEntries(Object.entries(result.fieldErrors ?? {}).map(([k, v]) => [k.split(".").slice(1).join("."), v]));
        setErrors(stripped);
      }
    });
  };

  const weekEntries = useMemo(
    () =>
      timetable.flatMap((block, index) =>
        block.days.map((day) => ({ key: `${index}:${day}`, title: block.title, activityType: block.activityType, day, startTime: block.startTime, endTime: block.endTime })),
      ),
    [timetable],
  );
  const removeEntry = (key: string) => {
    const [index, day] = key.split(":").map(Number);
    setTimetable((list) =>
      list
        .map((block, i) => (i === index ? { ...block, days: block.days.filter((d) => d !== day) } : block))
        .filter((block) => block.days.length > 0),
    );
  };

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <ol className="flex gap-1 overflow-x-auto pb-1" aria-label="Progress">
        {STEPS.map((s, i) => (
          <li key={s.key} className="flex-1">
            <button
              type="button"
              onClick={() => i < step && setStep(i)}
              disabled={i > step}
              aria-current={i === step ? "step" : undefined}
              className={cn(
                "flex w-full min-w-20 flex-col items-center gap-1 rounded-xl px-2 py-2 text-xs font-medium transition-colors",
                i === step ? "bg-brand-600 text-white" : i < step ? "bg-brand-100 text-brand-800 dark:bg-brand-900/50 dark:text-brand-100" : "bg-muted text-muted-foreground",
              )}
            >
              <span className="text-lg" aria-hidden>{i < step ? "✅" : s.emoji}</span>
              {s.title}
            </button>
          </li>
        ))}
      </ol>

      <Card>
        <CardContent className="p-6">
          {step === 0 ? (
            <>
              <SectionTitle title="Tell us about your child" description="This helps the tutor pitch lessons at the right level." />
              <BasicsFields value={basics} onChange={changeBasics} errors={errors} />
            </>
          ) : null}

          {step === 1 ? (
            <>
              <SectionTitle title={`Which subjects does ${name} study?`} description={`CBSE Class ${basics.gradeId} subjects. You can change these later.`} />
              <SubjectPicker subjects={subjects} gradeId={basics.gradeId} value={subjectIds} onChange={setSubjectIds} error={errors.subjectIds} />
            </>
          ) : null}

          {step === 2 ? (
            <>
              <SectionTitle title={`Plan ${name}'s week`} description="Add school, tuition, playtime and study slots. This step is optional." />
              <div className="flex flex-col gap-5">
                <TimetableBlockForm subjects={subjects} gradeId={basics.gradeId} onAdd={(block) => { setTimetable((t) => [...t, block]); return true; }} />
                <WeekView entries={weekEntries} onRemove={removeEntry} />
                {errors.timetable ? <p className="text-sm text-red-600" role="alert">{errors.timetable}</p> : null}
              </div>
            </>
          ) : null}

          {step === 3 ? (
            <>
              <SectionTitle title={`What does ${name} love?`} description="The tutor uses interests to make examples fun. Pick as many as you like." />
              <InterestsPicker value={interests} onChange={setInterests} error={errors.interests} />
              <div className="mt-8">
                <SectionTitle title="How should we say hello?" description="Pick the greeting style your child will see each day." />
                <GreetingPicker value={preferences.greetingStyle} onChange={(v) => setPreferences({ ...preferences, greetingStyle: v })} name={name} />
              </div>
            </>
          ) : null}

          {step === 4 ? (
            <>
              <SectionTitle title="Study preferences & reminders" description="Sensible defaults are filled in. Adjust anything you like." />
              <StudyPreferencesFields value={preferences} onChange={setPreferences} errors={errors} />
            </>
          ) : null}

          {step === 5 ? (
            <>
              <SectionTitle title={`Set ${name}'s PIN`} description="Your child picks their avatar and types this PIN to open their profile in Kids mode." />
              <PinFields pin={access.pin} pinConfirm={access.pinConfirm} onChange={setAccess} errors={errors} />
              <div className="mt-8 rounded-xl bg-muted/60 p-5">
                <h3 className="mb-3 font-semibold">Review</h3>
                <dl className="grid gap-3 text-sm sm:grid-cols-2">
                  <Review label="Child">{basics.avatarEmoji} {basics.firstName} {basics.lastName}{basics.displayName ? ` (“${basics.displayName}”)` : ""}</Review>
                  <Review label="Grade & board">Class {basics.gradeId} · {BOARDS.find((b) => b.value === basics.board)?.label}</Review>
                  <Review label="Subjects">{gradeSubjects.filter((s) => subjectIds.includes(s.id)).map((s) => s.name).join(", ")}</Review>
                  <Review label="Week plan">{timetable.length ? timetable.map((b) => `${activityMeta(b.activityType).emoji} ${b.title} (${b.days.map((d) => DAYS[d - 1].short).join(", ")})`).join(" · ") : "Not set yet"}</Review>
                  <Review label="Interests">{interests.map((i) => i.interest).join(", ") || "None yet"}</Review>
                  <Review label="Greeting">{GREETING_STYLES.find((g) => g.value === preferences.greetingStyle)?.label}</Review>
                  <Review label="Study">{preferences.dailyStudyGoalMinutes} min a day · {preferences.sessionLengthMinutes} min sessions · break every {preferences.breakIntervalMinutes} min</Review>
                  <Review label="Reminders">{[preferences.studyRemindersEnabled && `Study (${preferences.studyReminderLeadMinutes} min before)`, preferences.healthRemindersEnabled && "Healthy habits"].filter(Boolean).join(" · ") || "Off"}</Review>
                </dl>
              </div>
            </>
          ) : null}

          {formError ? <Alert tone="error" className="mt-6">{formError}</Alert> : null}

          <div className="mt-8 flex items-center justify-between gap-3">
            <Button variant="ghost" onClick={back} disabled={step === 0 || pending}>
              <ArrowLeft className="h-4 w-4" /> Back
            </Button>
            {step < STEPS.length - 1 ? (
              <Button onClick={next}>
                {step === 2 && !timetable.length ? "Skip for now" : "Continue"} <ArrowRight className="h-4 w-4" />
              </Button>
            ) : (
              <Button onClick={submit} disabled={pending} aria-busy={pending}>
                {pending ? <Spinner className="h-4 w-4" /> : <Check className="h-4 w-4" />}
                {pending ? "Creating profile…" : `Create ${name}'s profile`}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function Review({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="mt-0.5">{children}</dd>
    </div>
  );
}
