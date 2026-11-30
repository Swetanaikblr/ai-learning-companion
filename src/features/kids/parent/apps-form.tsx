"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils/cn";
import { KID_APPS } from "../apps";
import { saveKidSettings, unlockGames } from "./actions";

interface Settings {
  disabledApps: string[];
  exerciseEvery: number | null;
  waterEvery: number | null;
  sound: boolean;
  gameMinutes: number;
  gameLockMinutes: number;
  screenLimit: number | null;
  quietStart: string | null;
  quietEnd: string | null;
}

const EVERY = [15, 20, 30, 45, 60, 90, 120];
const GAME_MINUTES = [10, 15, 20, 30, 45, 60, 90];
const LOCK = [30, 60, 120, 180, 240, 360, 720, 1440];
const SCREEN = [30, 45, 60, 90, 120, 150, 180, 240];
const hours = (m: number) => (m < 60 ? `${m} minutes` : m === 1440 ? "24 hours (next day)" : `${m / 60} hour${m === 60 ? "" : "s"}`);

function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} className={cn("relative h-6 w-11 shrink-0 rounded-full transition-colors", on ? "bg-brand-600" : "bg-muted-foreground/30")}>
      <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all", on ? "left-[1.375rem]" : "left-0.5")} />
    </button>
  );
}

/** A parent's controls for Kids mode: which apps show, break reminders and game limits. */
export function AppsForm({ childId, childName, initial, game }: { childId: string; childName: string; initial: Settings; game: { locked: boolean; opensAt: string | null; leftMinutes: number } }) {
  const router = useRouter();
  const [s, setS] = useState(initial);
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const set = (patch: Partial<Settings>) => {
    setS((v) => ({ ...v, ...patch }));
    setMessage(null);
  };
  const appOn = (key: string) => !s.disabledApps.includes(key);

  const save = () =>
    start(async () => {
      const res = await saveKidSettings(childId, s);
      setMessage(res.ok ? { tone: "success", text: `Saved. ${childName} sees the changes next time Kids mode opens a page.` } : { tone: "error", text: res.error });
      if (res.ok) router.refresh();
    });

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Apps on {childName}&apos;s home screen</CardTitle>
          <CardDescription>Switch off any app you don&apos;t want {childName} to use. It disappears from the home screen and can&apos;t be opened.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-2 p-5 sm:grid-cols-2">
          {KID_APPS.map((a) => (
            <label key={a.key} className="flex items-center gap-3 rounded-lg border border-border px-3 py-2.5">
              <span className="text-2xl" aria-hidden>
                {a.emoji}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{a.title}</span>
                <span className="block truncate text-xs text-muted-foreground">{a.hint}</span>
              </span>
              <Toggle label={`${a.title} on`} on={appOn(a.key)} onChange={(on) => set({ disabledApps: on ? s.disabledApps.filter((k) => k !== a.key) : [...s.disabledApps, a.key] })} />
            </label>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Break reminders</CardTitle>
          <CardDescription>Pop-ups in Kids mode after {childName} has used the app for a while (time on screen only; quiet during exams and study sessions).</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 p-5">
          {(
            [
              ["water", "💧 Drink water", `Asks ${childName} how many glasses they drank, for your dashboard.`, "waterEvery"],
              ["exercise", "🤸 Exercise break", "Opens the Move stretch routine (or a quick stretch if Move is switched off).", "exerciseEvery"],
            ] as const
          ).map(([key, title, hint, field]) => (
            <div key={key} className="flex flex-wrap items-center gap-3 rounded-lg border border-border px-3 py-3">
              <Toggle label={`${title} reminder`} on={s[field] !== null} onChange={(on) => set({ [field]: on ? 30 : null })} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{title}</p>
                <p className="text-xs text-muted-foreground">{hint}</p>
              </div>
              <label className={cn("flex items-center gap-2 text-sm", s[field] === null && "opacity-40")}>
                every
                <Select value={s[field] ?? 30} onChange={(e) => set({ [field]: Number(e.target.value) })} disabled={s[field] === null} className="w-36">
                  {EVERY.map((m) => (
                    <option key={m} value={m}>
                      {hours(m)}
                    </option>
                  ))}
                </Select>
              </label>
            </div>
          ))}
          <label className="flex items-center gap-3 text-sm">
            <Toggle label="Beep with reminders" on={s.sound} onChange={(sound) => set({ sound })} /> Play a beep with each reminder
          </label>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>⏳ Screen time & quiet hours</CardTitle>
          <CardDescription>When the daily time is used up, or during quiet hours, Kids mode shows a rest screen. Tests stay open so a scheduled exam is never cut off.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 p-5">
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border px-3 py-3">
            <Toggle label="Daily screen time limit" on={s.screenLimit !== null} onChange={(on) => set({ screenLimit: on ? 90 : null })} />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">Daily screen time</p>
              <p className="text-xs text-muted-foreground">All of Kids mode together, counted while the app is on screen. Resets at midnight.</p>
            </div>
            <label className={cn("flex items-center gap-2 text-sm", s.screenLimit === null && "opacity-40")}>
              up to
              <Select value={s.screenLimit ?? 90} onChange={(e) => set({ screenLimit: Number(e.target.value) })} disabled={s.screenLimit === null} className="w-36">
                {SCREEN.map((m) => (
                  <option key={m} value={m}>
                    {hours(m)} a day
                  </option>
                ))}
              </Select>
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border px-3 py-3">
            <Toggle label="Quiet hours" on={s.quietStart !== null} onChange={(on) => set(on ? { quietStart: "21:00", quietEnd: "07:00" } : { quietStart: null, quietEnd: null })} />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">🌙 Quiet hours</p>
              <p className="text-xs text-muted-foreground">No apps during these hours, e.g. bedtime. Can run past midnight.</p>
            </div>
            <label className={cn("flex items-center gap-2 text-sm", s.quietStart === null && "opacity-40")}>
              from
              <input type="time" value={s.quietStart ?? "21:00"} onChange={(e) => set({ quietStart: e.target.value })} disabled={s.quietStart === null} className="rounded-md border border-border bg-background px-2 py-1.5" />
              to
              <input type="time" value={s.quietEnd ?? "07:00"} onChange={(e) => set({ quietEnd: e.target.value })} disabled={s.quietStart === null} className="rounded-md border border-border bg-background px-2 py-1.5" />
            </label>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>🎮 Game time</CardTitle>
          <CardDescription>
            {childName} can play for a set time; then games lock for the rest period you choose.
            {!appOn("game") ? " Games are switched off above." : ""}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 p-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm font-medium">
              Play for
              <Select value={s.gameMinutes} onChange={(e) => set({ gameMinutes: Number(e.target.value) })}>
                {GAME_MINUTES.map((m) => (
                  <option key={m} value={m}>
                    {hours(m)}
                  </option>
                ))}
              </Select>
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              Then lock games for
              <Select value={s.gameLockMinutes} onChange={(e) => set({ gameLockMinutes: Number(e.target.value) })}>
                {LOCK.map((m) => (
                  <option key={m} value={m}>
                    {hours(m)}
                  </option>
                ))}
              </Select>
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-3 rounded-lg bg-muted/50 px-3 py-2 text-sm">
            {game.locked ? (
              <>
                <span>🔒 Games are locked until {game.opensAt}.</span>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={pending}
                  onClick={() =>
                    start(async () => {
                      const res = await unlockGames(childId);
                      setMessage(res.ok ? { tone: "success", text: "Games unlocked." } : { tone: "error", text: res.error });
                      router.refresh();
                    })
                  }
                >
                  Unlock now
                </Button>
              </>
            ) : (
              <span>
                ✅ {game.leftMinutes} minute{game.leftMinutes === 1 ? "" : "s"} of game time left right now.
              </span>
            )}
          </div>
        </CardContent>
      </Card>

      {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}
      <div className="sticky bottom-3 flex justify-end">
        <Button onClick={save} disabled={pending} className="shadow-lg">
          {pending ? <Spinner className="h-4 w-4" /> : null} Save settings
        </Button>
      </div>
    </div>
  );
}
