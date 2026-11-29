"use client";

import { useState, useTransition, type ReactNode } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils/cn";
import {
  addTimetableBlock,
  deleteTimetableEntry,
  setChildPin,
  updateBasics,
  updateInterests,
  updatePreferences,
  updateSubjects,
} from "../actions";
import type { ChildDetail, SubjectOption } from "../queries";
import type { ActionResult, Basics, Interest, Preferences } from "../schema";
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

const TABS = [
  { key: "profile", label: "Profile" },
  { key: "subjects", label: "Subjects" },
  { key: "timetable", label: "Timetable" },
  { key: "interests", label: "Interests & greeting" },
  { key: "study", label: "Study & reminders" },
  { key: "access", label: "PIN" },
] as const;

type TabKey = (typeof TABS)[number]["key"];

function useSave() {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ActionResult>({});
  const save = (run: () => Promise<ActionResult>) =>
    new Promise<boolean>((resolve) =>
      start(async () => {
        const r = await run();
        setResult(r);
        resolve(Boolean(r.ok));
      }),
    );
  return { pending, result, save, errors: result.fieldErrors ?? {} };
}

function SaveBar({ pending, result, onSave, label = "Save changes" }: { pending: boolean; result: ActionResult; onSave: () => void; label?: string }) {
  return (
    <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div aria-live="polite" className="min-h-5">
        {result.error ? <Alert tone="error">{result.error}</Alert> : null}
        {result.ok && result.message ? <Alert tone="success">{result.message}</Alert> : null}
        {result.fieldErrors && !result.error ? <Alert tone="error">Please check the highlighted fields.</Alert> : null}
      </div>
      <Button onClick={onSave} disabled={pending} aria-busy={pending} className="sm:self-end">
        {pending ? <Spinner className="h-4 w-4" /> : null} {label}
      </Button>
    </div>
  );
}

export function ChildEditor({ detail, subjects, initialTab }: { detail: ChildDetail; subjects: SubjectOption[]; initialTab?: string }) {
  const [tab, setTab] = useState<TabKey>(TABS.some((t) => t.key === initialTab) ? (initialTab as TabKey) : "profile");
  const { child, preferences: prefRow } = detail;
  const id = child.id;
  const name = child.display_name || child.first_name;

  return (
    <div className="flex flex-col gap-6">
      <div role="tablist" aria-label="Child settings" className="flex gap-1 overflow-x-auto rounded-xl bg-muted p-1">
        {TABS.map((t) => (
          <button
            key={t.key}
            role="tab"
            type="button"
            id={`tab-${t.key}`}
            aria-selected={tab === t.key}
            aria-controls={`panel-${t.key}`}
            onClick={() => setTab(t.key)}
            className={cn(
              "whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition-colors",
              tab === t.key ? "bg-surface text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      <Card>
        <CardContent className="p-6" >
          <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
            {tab === "profile" ? <ProfileTab id={id} initial={{
              firstName: child.first_name, lastName: child.last_name ?? "", displayName: child.display_name ?? "",
              dateOfBirth: child.date_of_birth ?? "", gradeId: child.grade_id ?? 6, board: child.board as Basics["board"],
              schoolName: child.school_name ?? "", avatarEmoji: child.avatar_emoji as Basics["avatarEmoji"],
            }} /> : null}
            {tab === "subjects" ? <SubjectsTab id={id} gradeId={child.grade_id ?? undefined} subjects={subjects} initial={detail.subjectIds} /> : null}
            {tab === "timetable" ? <TimetableTab id={id} gradeId={child.grade_id ?? undefined} subjects={subjects} entries={detail.timetable} /> : null}
            {tab === "interests" ? <InterestsTab id={id} name={name} initial={detail.interests as Interest[]} greeting={(prefRow?.greeting_style ?? "cheerful") as Preferences["greetingStyle"]} prefs={toPrefs(prefRow)} /> : null}
            {tab === "study" ? <StudyTab id={id} initial={toPrefs(prefRow)} /> : null}
            {tab === "access" ? <AccessTab id={id} name={name} hasPin={detail.hasPin} lockedUntil={detail.lockedUntil} /> : null}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function toPrefs(row: ChildDetail["preferences"]): Preferences {
  return {
    greetingStyle: (row?.greeting_style ?? "cheerful") as Preferences["greetingStyle"],
    companionName: row?.companion_name ?? "Echo",
    companionVoiceGender: (row?.companion_voice_gender ?? "female") as Preferences["companionVoiceGender"],
    learningStyle: (row?.learning_style ?? "mixed") as Preferences["learningStyle"],
    tutorTone: (row?.tutor_tone ?? "encouraging") as Preferences["tutorTone"],
    difficultyPreference: (row?.difficulty_preference ?? "balanced") as Preferences["difficultyPreference"],
    preferredLanguage: (row?.preferred_language ?? "en") as Preferences["preferredLanguage"],
    preferredStudyTime: (row?.preferred_study_time ?? "evening") as Preferences["preferredStudyTime"],
    sessionLengthMinutes: row?.session_length_minutes ?? 30,
    breakIntervalMinutes: row?.break_interval_minutes ?? 25,
    dailyStudyGoalMinutes: row?.daily_study_goal_minutes ?? 60,
    studyRemindersEnabled: row?.study_reminders_enabled ?? true,
    studyReminderLeadMinutes: row?.study_reminder_lead_minutes ?? 10,
    healthRemindersEnabled: row?.health_reminders_enabled ?? true,
  };
}

function ProfileTab({ id, initial }: { id: string; initial: Basics }) {
  const [value, setValue] = useState(initial);
  const { pending, result, save, errors } = useSave();
  return (
    <>
      <SectionTitle title="Profile" description="Changing the grade clears subjects from the old grade." />
      <BasicsFields value={value} onChange={setValue} errors={errors} />
      <SaveBar pending={pending} result={result} onSave={() => save(() => updateBasics(id, value))} />
    </>
  );
}

function SubjectsTab({ id, gradeId, subjects, initial }: { id: string; gradeId?: number; subjects: SubjectOption[]; initial: string[] }) {
  const [value, setValue] = useState(initial);
  const { pending, result, save, errors } = useSave();
  return (
    <>
      <SectionTitle title="Subjects" description={`CBSE Class ${gradeId} subjects.`} />
      <SubjectPicker subjects={subjects} gradeId={gradeId} value={value} onChange={setValue} error={errors.subjectIds} />
      <SaveBar pending={pending} result={result} onSave={() => save(() => updateSubjects(id, { subjectIds: value }))} />
    </>
  );
}

function TimetableTab({ id, gradeId, subjects, entries }: { id: string; gradeId?: number; subjects: SubjectOption[]; entries: ChildDetail["timetable"] }) {
  const { pending, result, save } = useSave();
  return (
    <>
      <SectionTitle title="Weekly timetable" description="School, tuition, playtime and study slots. Changes save immediately." />
      <div className="flex flex-col gap-5">
        <WeekView
          entries={entries.map((e) => ({ key: e.id, title: e.title, activityType: e.activity_type, day: e.day_of_week, startTime: e.start_time, endTime: e.end_time }))}
          onRemove={(entryId) => void save(() => deleteTimetableEntry(id, entryId))}
        />
        <TimetableBlockForm subjects={subjects} gradeId={gradeId} pending={pending} onAdd={(block) => save(() => addTimetableBlock(id, block))} />
        <div aria-live="polite">
          {result.error ? <Alert tone="error">{result.error}</Alert> : null}
          {result.ok && result.message ? <Alert tone="success">{result.message}</Alert> : null}
        </div>
      </div>
    </>
  );
}

function InterestsTab({ id, name, initial, greeting, prefs }: { id: string; name: string; initial: Interest[]; greeting: Preferences["greetingStyle"]; prefs: Preferences }) {
  const [value, setValue] = useState(initial);
  const [style, setStyle] = useState(greeting);
  const [companion, setCompanion] = useState(prefs.companionName);
  const [voiceGender, setVoiceGender] = useState(prefs.companionVoiceGender);
  const { pending, result, save, errors } = useSave();
  return (
    <>
      <SectionTitle title="Hobbies & interests" />
      <InterestsPicker value={value} onChange={setValue} error={errors.interests} />
      <div className="mt-8">
        <SectionTitle title="Greeting style" />
        <GreetingPicker value={style} onChange={setStyle} name={name} />
      </div>
      <div className="mt-8 max-w-sm">
        <SectionTitle title="Voice companion" description={`The friendly voice that greets ${name} in Kids mode. ${name} can also rename it there.`} />
        <Field label="Companion name" htmlFor="companionName" error={errors["companionName"]}>
          <Input id="companionName" value={companion} maxLength={20} onChange={(e) => setCompanion(e.target.value)} aria-invalid={Boolean(errors["companionName"])} />
        </Field>
        <fieldset className="mt-4">
          <legend className="mb-1.5 text-sm font-medium">Voice</legend>
          <div className="flex gap-2" role="radiogroup">
            {([
              ["female", "👩 Female"],
              ["male", "👨 Male"],
            ] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={voiceGender === value}
                onClick={() => setVoiceGender(value)}
                className={cn(
                  "rounded-xl border px-4 py-2 text-sm font-medium",
                  voiceGender === value ? "border-brand-500 bg-brand-50 text-brand-800 dark:bg-brand-950/50 dark:text-brand-200" : "border-border hover:bg-muted",
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground">{name} gets a natural AI voice ({voiceGender}) and can pick another in Kids mode.</p>
        </fieldset>
      </div>
      <SaveBar
        pending={pending}
        result={result}
        onSave={() =>
          save(async () => {
            const a = await updateInterests(id, { interests: value });
            if (!a.ok) return a;
            const b = await updatePreferences(id, { ...prefs, greetingStyle: style, companionName: companion, companionVoiceGender: voiceGender });
            return b.ok ? { ok: true, message: "Interests and greeting saved." } : b;
          })
        }
      />
    </>
  );
}

function StudyTab({ id, initial }: { id: string; initial: Preferences }) {
  const [value, setValue] = useState(initial);
  const { pending, result, save, errors } = useSave();
  return (
    <>
      <SectionTitle title="Study preferences & reminders" />
      <StudyPreferencesFields value={value} onChange={setValue} errors={errors} />
      <SaveBar pending={pending} result={result} onSave={() => save(() => updatePreferences(id, value))} />
    </>
  );
}

function AccessTab({ id, name, hasPin, lockedUntil }: { id: string; name: string; hasPin: boolean; lockedUntil: string | null }) {
  const [value, setValue] = useState({ pin: "", pinConfirm: "" });
  const { pending, result, save, errors } = useSave();
  const locked = lockedUntil && new Date(lockedUntil) > new Date();
  return (
    <>
      <SectionTitle title={`${name}'s PIN`} description="Used to open their profile in Kids mode. Only you can change it." />
      <div className="mb-5 flex flex-col gap-3">
        <Status ok={hasPin}>{hasPin ? "A PIN is set." : "No PIN yet: set one so your child can sign in."}</Status>
        {locked ? <Alert tone="error">The profile is locked after too many wrong PINs. Setting a new PIN unlocks it.</Alert> : null}
      </div>
      <PinFields pin={value.pin} pinConfirm={value.pinConfirm} onChange={setValue} errors={errors} />
      <SaveBar
        pending={pending}
        result={result}
        label={hasPin ? "Change PIN" : "Set PIN"}
        onSave={async () => {
          if (await save(() => setChildPin(id, value))) setValue({ pin: "", pinConfirm: "" });
        }}
      />
    </>
  );
}

function Status({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <p className={cn("flex items-center gap-2 text-sm font-medium", ok ? "text-emerald-700 dark:text-emerald-300" : "text-amber-700 dark:text-amber-300")}>
      <span aria-hidden>{ok ? "✅" : "⚠️"}</span> {children}
    </p>
  );
}
