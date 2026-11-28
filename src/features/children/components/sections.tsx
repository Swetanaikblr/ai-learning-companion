"use client";

import { useState, type ReactNode } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils/cn";
import {
  ACTIVITY_TYPES,
  AVATARS,
  BOARDS,
  DAYS,
  DIFFICULTIES,
  GRADES,
  GREETING_STYLES,
  INTEREST_CATEGORIES,
  LANGUAGES,
  LEARNING_STYLES,
  STUDY_TIMES,
  SUGGESTED_INTERESTS,
  TUTOR_TONES,
  activityMeta,
} from "../options";
import { timetableBlockSchema, issuesToFieldErrors, type Basics, type Interest, type Preferences, type TimetableBlock } from "../schema";
import type { SubjectOption } from "../queries";

type Errors = Record<string, string>;

export function Chip({ selected, onClick, children, className }: { selected: boolean; onClick: () => void; children: ReactNode; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors",
        selected
          ? "border-brand-600 bg-brand-600 text-white"
          : "border-border bg-surface text-foreground hover:border-brand-400 hover:bg-brand-50 dark:hover:bg-brand-950/40",
        className,
      )}
    >
      {children}
    </button>
  );
}

export function SectionTitle({ title, description }: { title: string; description?: string }) {
  return (
    <div className="mb-4">
      <h2 className="text-lg font-semibold">{title}</h2>
      {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
export function BasicsFields({ value, onChange, errors, prefix = "" }: { value: Basics; onChange: (v: Basics) => void; errors: Errors; prefix?: string }) {
  const set = <K extends keyof Basics>(key: K, v: Basics[K]) => onChange({ ...value, [key]: v });
  const e = (key: string) => errors[`${prefix}${key}`];
  return (
    <div className="flex flex-col gap-5">
      <div>
        <p className="mb-2 text-sm font-medium">Pick an avatar</p>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Avatar">
          {AVATARS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              role="radio"
              aria-checked={value.avatarEmoji === emoji}
              aria-label={`Avatar ${emoji}`}
              onClick={() => set("avatarEmoji", emoji)}
              className={cn(
                "flex h-12 w-12 items-center justify-center rounded-2xl border-2 text-2xl transition-transform hover:scale-105",
                value.avatarEmoji === emoji ? "border-brand-600 bg-brand-50 dark:bg-brand-950/50" : "border-transparent bg-muted",
              )}
            >
              {emoji}
            </button>
          ))}
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="First name" htmlFor="firstName" error={e("firstName")}>
          <Input id="firstName" value={value.firstName} onChange={(ev) => set("firstName", ev.target.value)} aria-invalid={!!e("firstName")} />
        </Field>
        <Field label="Last name (optional)" htmlFor="lastName" error={e("lastName")}>
          <Input id="lastName" value={value.lastName ?? ""} onChange={(ev) => set("lastName", ev.target.value)} />
        </Field>
        <Field label="What should the tutor call them?" htmlFor="displayName" hint="A nickname, or leave blank to use the first name." error={e("displayName")}>
          <Input id="displayName" value={value.displayName ?? ""} onChange={(ev) => set("displayName", ev.target.value)} />
        </Field>
        <Field label="Date of birth (optional)" htmlFor="dateOfBirth" error={e("dateOfBirth")}>
          <Input id="dateOfBirth" type="date" value={value.dateOfBirth ?? ""} onChange={(ev) => set("dateOfBirth", ev.target.value)} aria-invalid={!!e("dateOfBirth")} />
        </Field>
        <Field label="Grade" htmlFor="gradeId" error={e("gradeId")}>
          <Select id="gradeId" value={String(value.gradeId ?? "")} onChange={(ev) => set("gradeId", Number(ev.target.value))} aria-invalid={!!e("gradeId")}>
            <option value="">Choose a grade</option>
            {GRADES.map((g) => (
              <option key={g} value={g}>
                Class {g}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Board" htmlFor="board" hint={value.board !== "CBSE" ? "Lessons currently follow the CBSE syllabus." : undefined} error={e("board")}>
          <Select id="board" value={value.board} onChange={(ev) => set("board", ev.target.value as Basics["board"])}>
            {BOARDS.map((b) => (
              <option key={b.value} value={b.value}>
                {b.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="School (optional)" htmlFor="schoolName" className="sm:col-span-2" error={e("schoolName")}>
          <Input id="schoolName" value={value.schoolName ?? ""} onChange={(ev) => set("schoolName", ev.target.value)} />
        </Field>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
const SUBJECT_EMOJI: Record<string, string> = { ENG: "📘", HIN: "📙", MATH: "➗", SCI: "🔬", SST: "🌍" };

export function SubjectPicker({ subjects, gradeId, value, onChange, error }: { subjects: SubjectOption[]; gradeId: number | undefined; value: string[]; onChange: (v: string[]) => void; error?: string }) {
  const forGrade = subjects.filter((s) => s.grade_id === gradeId);
  if (!gradeId) return <p className="text-sm text-muted-foreground">Choose a grade first.</p>;
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id]);
  const allSelected = forGrade.length > 0 && forGrade.every((s) => value.includes(s.id));
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {forGrade.map((s) => {
          const selected = value.includes(s.id);
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => toggle(s.id)}
              aria-pressed={selected}
              className={cn(
                "flex items-center gap-3 rounded-xl border-2 p-4 text-left transition-colors",
                selected ? "border-brand-600 bg-brand-50 dark:bg-brand-950/40" : "border-border bg-surface hover:border-brand-300",
              )}
            >
              <span className="text-2xl" aria-hidden>{SUBJECT_EMOJI[s.code] ?? "📗"}</span>
              <span className="flex-1 font-medium">{s.name}</span>
              <span className={cn("h-5 w-5 rounded-full border-2", selected ? "border-brand-600 bg-brand-600" : "border-border")} aria-hidden />
            </button>
          );
        })}
      </div>
      <button type="button" className="self-start text-sm font-medium text-brand-600 hover:underline" onClick={() => onChange(allSelected ? [] : forGrade.map((s) => s.id))}>
        {allSelected ? "Clear all" : "Select all"}
      </button>
      {error ? <p className="text-sm text-red-600" role="alert">{error}</p> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
const EMPTY_BLOCK: TimetableBlock = { title: "", activityType: "self_study", days: [], startTime: "17:00", endTime: "18:00", subjectId: "" };

export const TIMETABLE_PRESETS: { label: string; block: TimetableBlock }[] = [
  { label: "🏫 School", block: { title: "School", activityType: "school", days: [1, 2, 3, 4, 5], startTime: "08:00", endTime: "14:00", subjectId: "" } },
  { label: "👩‍🏫 Tuition", block: { title: "Tuition", activityType: "tuition", days: [1, 3, 5], startTime: "16:00", endTime: "17:00", subjectId: "" } },
  { label: "🎈 Playtime", block: { title: "Playtime", activityType: "play", days: [1, 2, 3, 4, 5, 6, 7], startTime: "17:30", endTime: "18:30", subjectId: "" } },
  { label: "📚 Study time", block: { title: "Study time", activityType: "self_study", days: [1, 2, 3, 4, 5], startTime: "19:00", endTime: "19:45", subjectId: "" } },
  { label: "🌙 Bedtime", block: { title: "Sleep", activityType: "sleep", days: [1, 2, 3, 4, 5, 6, 7], startTime: "21:30", endTime: "06:30", subjectId: "" } },
];

export function TimetableBlockForm({ subjects, gradeId, onAdd, submitLabel = "Add to timetable", pending }: { subjects: SubjectOption[]; gradeId?: number; onAdd: (b: TimetableBlock) => Promise<boolean> | boolean; submitLabel?: string; pending?: boolean }) {
  const [block, setBlock] = useState<TimetableBlock>(EMPTY_BLOCK);
  const [errors, setErrors] = useState<Errors>({});
  const set = <K extends keyof TimetableBlock>(key: K, v: TimetableBlock[K]) => setBlock((b) => ({ ...b, [key]: v }));
  const gradeSubjects = subjects.filter((s) => s.grade_id === gradeId);

  const add = async () => {
    const parsed = timetableBlockSchema.safeParse(block);
    if (!parsed.success) return setErrors(issuesToFieldErrors(parsed.error));
    setErrors({});
    if (await onAdd(parsed.data)) setBlock(EMPTY_BLOCK);
  };

  return (
    <div className="flex flex-col gap-4 rounded-xl border border-dashed border-border p-4">
      <div className="flex flex-wrap gap-2">
        <span className="self-center text-xs font-medium uppercase tracking-wide text-muted-foreground">Quick add:</span>
        {TIMETABLE_PRESETS.map((p) => (
          <Chip key={p.label} selected={false} onClick={() => setBlock(p.block)}>
            {p.label}
          </Chip>
        ))}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Activity" htmlFor="tt-type">
          <Select id="tt-type" value={block.activityType} onChange={(e) => {
            const type = e.target.value as TimetableBlock["activityType"];
            setBlock((b) => ({ ...b, activityType: type, title: b.title || activityMeta(type).label }));
          }}>
            {ACTIVITY_TYPES.map((a) => (
              <option key={a.value} value={a.value}>
                {a.emoji} {a.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Name" htmlFor="tt-title" error={errors.title}>
          <Input id="tt-title" value={block.title} placeholder="e.g. Maths tuition" onChange={(e) => set("title", e.target.value)} aria-invalid={!!errors.title} />
        </Field>
        <Field label="Starts" htmlFor="tt-start" error={errors.startTime}>
          <Input id="tt-start" type="time" value={block.startTime} onChange={(e) => set("startTime", e.target.value)} />
        </Field>
        <Field
          label="Ends"
          htmlFor="tt-end"
          error={errors.endTime}
          hint={block.endTime && block.startTime && block.endTime < block.startTime ? "Ends the next day (overnight, like sleep)" : undefined}
        >
          <Input id="tt-end" type="time" value={block.endTime} onChange={(e) => set("endTime", e.target.value)} aria-invalid={!!errors.endTime} />
        </Field>
        {["tuition", "self_study", "homework"].includes(block.activityType) && gradeSubjects.length ? (
          <Field label="Subject (optional)" htmlFor="tt-subject" className="sm:col-span-2">
            <Select id="tt-subject" value={block.subjectId ?? ""} onChange={(e) => set("subjectId", e.target.value)}>
              <option value="">Any subject</option>
              {gradeSubjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
      </div>
      <div>
        <p className="mb-2 text-sm font-medium">Days</p>
        <div className="flex flex-wrap gap-2">
          {DAYS.map((d) => (
            <Chip key={d.value} selected={block.days.includes(d.value)} onClick={() => set("days", block.days.includes(d.value) ? block.days.filter((x) => x !== d.value) : [...block.days, d.value])}>
              {d.short}
            </Chip>
          ))}
        </div>
        {errors.days ? <p className="mt-1 text-sm text-red-600" role="alert">{errors.days}</p> : null}
      </div>
      <Button type="button" variant="secondary" onClick={add} disabled={pending} className="self-start">
        <Plus className="h-4 w-4" /> {submitLabel}
      </Button>
    </div>
  );
}

export interface WeekEntry {
  key: string;
  title: string;
  activityType: string;
  day: number;
  startTime: string;
  endTime: string;
}

/** Week grid of activities (mobile: stacked days). */
export function WeekView({ entries, onRemove }: { entries: WeekEntry[]; onRemove?: (key: string) => void }) {
  if (!entries.length) {
    return <p className="rounded-xl bg-muted px-4 py-6 text-center text-sm text-muted-foreground">No activities yet. Use quick add to start.</p>;
  }
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
      {DAYS.map((d) => {
        const items = entries.filter((e) => e.day === d.value).sort((a, b) => a.startTime.localeCompare(b.startTime));
        return (
          <div key={d.value} className="rounded-xl bg-muted/60 p-3">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{d.label}</p>
            <ul className="flex flex-col gap-2">
              {items.length ? items.map((item) => (
                <li key={item.key} className="group flex items-start gap-2 rounded-lg bg-surface p-2 text-sm shadow-sm">
                  <span aria-hidden>{activityMeta(item.activityType).emoji}</span>
                  <span className="flex-1">
                    <span className="block font-medium leading-tight">{item.title}</span>
                    <span className="text-xs text-muted-foreground">
                      {item.startTime.slice(0, 5)}–{item.endTime.slice(0, 5)}
                      {item.endTime.slice(0, 5) < item.startTime.slice(0, 5) ? " (next day)" : ""}
                    </span>
                  </span>
                  {onRemove ? (
                    <button type="button" onClick={() => onRemove(item.key)} className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-red-600" aria-label={`Remove ${item.title} on ${d.label}`}>
                      <X className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
                </li>
              )) : <li className="text-xs text-muted-foreground">Free day</li>}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
export function InterestsPicker({ value, onChange, error }: { value: Interest[]; onChange: (v: Interest[]) => void; error?: string }) {
  const [text, setText] = useState("");
  const [category, setCategory] = useState<Interest["category"]>("hobby");
  const has = (name: string) => value.some((i) => i.interest.toLowerCase() === name.toLowerCase());
  const toggle = (item: Interest) => onChange(has(item.interest) ? value.filter((i) => i.interest.toLowerCase() !== item.interest.toLowerCase()) : [...value, item]);
  const addCustom = () => {
    const name = text.trim();
    if (!name || has(name) || name.length > 40) return;
    onChange([...value, { interest: name, category }]);
    setText("");
  };
  const custom = value.filter((v) => !SUGGESTED_INTERESTS.some((s) => s.interest.toLowerCase() === v.interest.toLowerCase()));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        {[...SUGGESTED_INTERESTS, ...custom].map((item) => (
          <Chip key={item.interest} selected={has(item.interest)} onClick={() => toggle(item)}>
            {item.interest}
          </Chip>
        ))}
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input aria-label="Add your own interest" placeholder="Add another hobby or interest" value={text} maxLength={40} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCustom(); } }} />
        <Select aria-label="Interest category" value={category} onChange={(e) => setCategory(e.target.value as Interest["category"])} className="sm:w-44">
          {INTEREST_CATEGORIES.map((c) => (
            <option key={c.value} value={c.value}>{c.label}</option>
          ))}
        </Select>
        <Button type="button" variant="secondary" onClick={addCustom}>
          <Plus className="h-4 w-4" /> Add
        </Button>
      </div>
      {error ? <p className="text-sm text-red-600" role="alert">{error}</p> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
export function GreetingPicker({ value, onChange, name }: { value: Preferences["greetingStyle"]; onChange: (v: Preferences["greetingStyle"]) => void; name: string }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Greeting style">
      {GREETING_STYLES.map((g) => (
        <button
          key={g.value}
          type="button"
          role="radio"
          aria-checked={value === g.value}
          onClick={() => onChange(g.value)}
          className={cn(
            "rounded-xl border-2 p-4 text-left transition-colors",
            value === g.value ? "border-brand-600 bg-brand-50 dark:bg-brand-950/40" : "border-border bg-surface hover:border-brand-300",
          )}
        >
          <span className="flex items-center gap-2 font-semibold">
            <span className="text-xl" aria-hidden>{g.emoji}</span> {g.label}
          </span>
          <span className="mt-1 block text-sm text-muted-foreground">“{g.example.replaceAll("Aarav", name || "your child")}”</span>
        </button>
      ))}
    </div>
  );
}

function Toggle({ id, checked, onChange, label, description }: { id: string; checked: boolean; onChange: (v: boolean) => void; label: string; description: string }) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-border p-4">
      <span>
        <span className="block font-medium">{label}</span>
        <span className="text-sm text-muted-foreground">{description}</span>
      </span>
      <input id={id} type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span aria-hidden className="relative mt-1 h-6 w-11 shrink-0 rounded-full bg-muted ring-1 ring-border transition-colors peer-checked:bg-brand-600 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-600 after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:after:translate-x-5" />
    </label>
  );
}

export function StudyPreferencesFields({ value, onChange, errors, prefix = "" }: { value: Preferences; onChange: (v: Preferences) => void; errors: Errors; prefix?: string }) {
  const set = <K extends keyof Preferences>(key: K, v: Preferences[K]) => onChange({ ...value, [key]: v });
  const e = (key: string) => errors[`${prefix}${key}`];
  const options = (list: readonly { value: string; label: string }[]) => list.map((o) => <option key={o.value} value={o.value}>{o.label}</option>);
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Learns best with" htmlFor="learningStyle">
        <Select id="learningStyle" value={value.learningStyle} onChange={(ev) => set("learningStyle", ev.target.value as Preferences["learningStyle"])}>{options(LEARNING_STYLES)}</Select>
      </Field>
      <Field label="Tutor's tone" htmlFor="tutorTone">
        <Select id="tutorTone" value={value.tutorTone} onChange={(ev) => set("tutorTone", ev.target.value as Preferences["tutorTone"])}>{options(TUTOR_TONES)}</Select>
      </Field>
      <Field label="Difficulty" htmlFor="difficultyPreference">
        <Select id="difficultyPreference" value={value.difficultyPreference} onChange={(ev) => set("difficultyPreference", ev.target.value as Preferences["difficultyPreference"])}>{options(DIFFICULTIES)}</Select>
      </Field>
      <Field label="Language" htmlFor="preferredLanguage">
        <Select id="preferredLanguage" value={value.preferredLanguage} onChange={(ev) => set("preferredLanguage", ev.target.value as Preferences["preferredLanguage"])}>{options(LANGUAGES)}</Select>
      </Field>
      <Field label="Best time to study" htmlFor="preferredStudyTime">
        <Select id="preferredStudyTime" value={value.preferredStudyTime} onChange={(ev) => set("preferredStudyTime", ev.target.value as Preferences["preferredStudyTime"])}>{options(STUDY_TIMES)}</Select>
      </Field>
      <Field label="Daily study goal (minutes)" htmlFor="dailyStudyGoalMinutes" error={e("dailyStudyGoalMinutes")}>
        <Input id="dailyStudyGoalMinutes" type="number" min={15} max={300} step={5} value={value.dailyStudyGoalMinutes} onChange={(ev) => set("dailyStudyGoalMinutes", Number(ev.target.value))} aria-invalid={!!e("dailyStudyGoalMinutes")} />
      </Field>
      <Field label="Study session length (minutes)" htmlFor="sessionLengthMinutes" error={e("sessionLengthMinutes")}>
        <Input id="sessionLengthMinutes" type="number" min={10} max={120} step={5} value={value.sessionLengthMinutes} onChange={(ev) => set("sessionLengthMinutes", Number(ev.target.value))} aria-invalid={!!e("sessionLengthMinutes")} />
      </Field>
      <Field label="Take a break every (minutes)" htmlFor="breakIntervalMinutes" error={e("breakIntervalMinutes")}>
        <Input id="breakIntervalMinutes" type="number" min={5} max={60} step={5} value={value.breakIntervalMinutes} onChange={(ev) => set("breakIntervalMinutes", Number(ev.target.value))} aria-invalid={!!e("breakIntervalMinutes")} />
      </Field>
      <div className="flex flex-col gap-3 sm:col-span-2">
        <Toggle id="studyRemindersEnabled" checked={value.studyRemindersEnabled} onChange={(v) => set("studyRemindersEnabled", v)} label="Study reminders" description="Remind your child before planned study time." />
        {value.studyRemindersEnabled ? (
          <Field label="Remind how many minutes before?" htmlFor="studyReminderLeadMinutes" error={e("studyReminderLeadMinutes")} className="sm:w-64">
            <Input id="studyReminderLeadMinutes" type="number" min={0} max={60} step={5} value={value.studyReminderLeadMinutes} onChange={(ev) => set("studyReminderLeadMinutes", Number(ev.target.value))} />
          </Field>
        ) : null}
        <Toggle id="healthRemindersEnabled" checked={value.healthRemindersEnabled} onChange={(v) => set("healthRemindersEnabled", v)} label="Healthy-habit reminders" description="Eye rest every 20 min, water every hour and stretch breaks while studying." />
      </div>
    </div>
  );
}

export function PinFields({ pin, pinConfirm, onChange, errors, prefix = "" }: { pin: string; pinConfirm: string; onChange: (v: { pin: string; pinConfirm: string }) => void; errors: Errors; prefix?: string }) {
  const clean = (v: string) => v.replace(/\D/g, "").slice(0, 6);
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Child's PIN" htmlFor="pin" hint="4–6 digits. Your child uses it to open their profile." error={errors[`${prefix}pin`]}>
        <Input id="pin" type="password" inputMode="numeric" autoComplete="new-password" value={pin} onChange={(e) => onChange({ pin: clean(e.target.value), pinConfirm })} aria-invalid={!!errors[`${prefix}pin`]} className="tracking-[0.5em]" />
      </Field>
      <Field label="Repeat PIN" htmlFor="pinConfirm" error={errors[`${prefix}pinConfirm`]}>
        <Input id="pinConfirm" type="password" inputMode="numeric" autoComplete="new-password" value={pinConfirm} onChange={(e) => onChange({ pin, pinConfirm: clean(e.target.value) })} aria-invalid={!!errors[`${prefix}pinConfirm`]} className="tracking-[0.5em]" />
      </Field>
    </div>
  );
}
