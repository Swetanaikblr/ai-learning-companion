import { IntroCard } from "@/features/guide/components/intro-card";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft, SlidersHorizontal } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { Spinner } from "@/components/ui/spinner";
import { allowanceOf, normalise, type AllowanceState } from "@/features/game/allowance";
import { AppsForm } from "@/features/kids/parent/apps-form";
import { requireParent } from "@/lib/auth/parent";

export const metadata: Metadata = { title: "Apps & limits" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function Apps({ params }: PageProps<"/children/[childId]/apps">) {
  const [{ childId }, ctx] = await Promise.all([params, requireParent()]);
  const { data: child } = UUID.test(childId) ? await ctx.supabase.from("child_profiles").select("id, first_name, display_name").eq("id", childId).eq("family_id", ctx.family.id).maybeSingle() : { data: null };
  if (!child) return <EmptyState icon={SlidersHorizontal} title="Child not found" description="This profile isn't part of your family." />;
  const [{ data: prefs }, { data: allowance }] = await Promise.all([
    ctx.supabase.from("child_preferences").select("disabled_apps, exercise_reminder_minutes, water_reminder_minutes, reminder_sound, game_minutes, game_lock_minutes, daily_screen_time_limit_minutes, quiet_hours_start, quiet_hours_end").eq("child_id", child.id).maybeSingle(),
    ctx.supabase.from("game_allowance").select("played_seconds, last_beat_at, locked_until").eq("child_id", child.id).maybeSingle(),
  ]);
  const settings = {
    disabledApps: prefs?.disabled_apps ?? [],
    exerciseEvery: prefs ? prefs.exercise_reminder_minutes : 30,
    waterEvery: prefs ? prefs.water_reminder_minutes : 30,
    sound: prefs?.reminder_sound ?? true,
    gameMinutes: prefs?.game_minutes ?? 30,
    gameLockMinutes: prefs?.game_lock_minutes ?? 180,
    screenLimit: prefs?.daily_screen_time_limit_minutes || null,
    quietStart: prefs?.quiet_hours_start?.slice(0, 5) ?? null,
    quietEnd: prefs?.quiet_hours_end?.slice(0, 5) ?? null,
  };
  const limits = { minutes: settings.gameMinutes, lockMinutes: settings.gameLockMinutes };
  const now = new Date();
  const status = allowanceOf(normalise(allowance as AllowanceState | null, now, limits), now, limits);
  const timeZone = ctx.family.timezone || "Asia/Kolkata";
  const name = child.display_name || child.first_name;
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{name}&apos;s apps & limits</h1>
        <p className="text-sm text-muted-foreground">Choose what {name} can use in Kids mode, how often break reminders pop up, and how long games can be played.</p>
      </div>
      <IntroCard guide="apps" audience="parent" />
      <AppsForm
        childId={child.id}
        childName={name}
        initial={settings}
        game={{ locked: status.locked, opensAt: status.lockedUntil ? new Date(status.lockedUntil).toLocaleString("en-IN", { hour: "numeric", minute: "2-digit", day: "numeric", month: "short", timeZone }) : null, leftMinutes: Math.ceil(status.remainingSeconds / 60) }}
      />
    </div>
  );
}

export default function AppsPage(props: PageProps<"/children/[childId]/apps">) {
  return (
    <>
      <Suspense>
        <Back {...props} />
      </Suspense>
      <Suspense fallback={<Spinner />}>
        <Apps {...props} />
      </Suspense>
    </>
  );
}

async function Back({ params }: PageProps<"/children/[childId]/apps">) {
  const { childId } = await params;
  return (
    <Link href={`/children/${childId}`} className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="h-4 w-4" /> Back to profile
    </Link>
  );
}
