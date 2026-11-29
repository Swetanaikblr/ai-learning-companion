import Link from "next/link";
import { Suspense } from "react";
import { Spinner } from "@/components/ui/spinner";
import { activityMeta } from "@/features/children/options";
import { CompanionHome } from "@/features/companion/components/companion-home";
import { getCompanionState } from "@/features/companion/server";
import { KID_APPS, visibleApps } from "@/features/kids/apps";
import { requireKidSession } from "@/features/kids/session";
import { getKidSettings } from "@/features/kids/settings";
import { isTutorConfigured } from "@/features/tutor/service";
import { WaterTracker } from "@/features/companion/components/water-tracker";
import { UsageTracker } from "@/features/usage/usage-tracker";

// The app tiles come from KID_APPS; parents can switch any of them off.

async function KidHome({ searchParams }: PageProps<"/kids/home">) {
  const [{ child, sessionExp }, query] = await Promise.all([requireKidSession(), searchParams]);
  const [state, settings] = await Promise.all([getCompanionState(child), getKidSettings(child)]);
  const apps = visibleApps(settings.disabledApps);
  const switchedOff = typeof query.off === "string" ? KID_APPS.find((a) => a.key === query.off)?.title : null;

  return (
    <CompanionHome
      childId={child.id}
      sessionKey={String(sessionExp)}
      childName={state.name}
      avatar={child.avatar_emoji}
      clock={state.clock}
      dayPart={state.dayPart}
      companion={state.companion}
      greeting={state.greeting}
      suggestions={state.suggestions}
      aiReady={isTutorConfigured()}
    >
      <UsageTracker module="home" />
      <section className="mt-8">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">What are you in the mood for?</h2>
          <span className="text-xs text-slate-400">Safe personal space</span>
        </div>
        {switchedOff ? <p className="mb-3 rounded-2xl bg-amber-50 px-4 py-2 text-sm text-amber-900">{switchedOff} is switched off by your grown-up right now.</p> : null}
        <ul className={`grid grid-cols-2 gap-3 sm:grid-cols-4 ${apps.length > 6 ? "xl:grid-cols-9" : "lg:grid-cols-6"}`}>
          {apps.map((m) => {
            const body = (
              <>
                <span className="text-3xl" aria-hidden>{m.emoji}</span>
                <span className="font-bold text-slate-800">{m.title}</span>
                <span className="text-xs text-slate-500">{m.hint}</span>
                {!m.href ? <span className="mt-1 rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-semibold text-slate-500">Coming soon</span> : null}
              </>
            );
            const cls = `flex h-full flex-col items-center gap-1 rounded-2xl border bg-gradient-to-b ${m.tone} px-3 py-4 text-center shadow-sm transition`;
            return (
              <li key={m.key}>
                {m.href ? (
                  <Link href={m.href} className={`${cls} hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-indigo-400`}>
                    {body}
                  </Link>
                ) : (
                  <div className={`${cls} opacity-70`} aria-disabled>
                    {body}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section className="mt-8 grid gap-4 md:grid-cols-[2fr_1fr]">
        <div className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm">
          <h2 className="mb-3 font-bold">Today&apos;s plan</h2>
          {state.plan.length ? (
            <ol className="flex flex-col gap-2">
              {state.plan.map((e) => (
                <li
                  key={e.id}
                  className={`flex items-center gap-3 rounded-2xl px-4 py-2.5 ${e.now ? "bg-indigo-50 ring-1 ring-indigo-200" : e.done ? "opacity-50" : "bg-slate-50"}`}
                >
                  <span className="text-xl" aria-hidden>{activityMeta(e.activity_type).emoji}</span>
                  <span className="flex-1 font-semibold">{e.title}</span>
                  {e.now ? <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-bold uppercase text-white">Now</span> : null}
                  <span className="text-sm tabular-nums text-slate-500">{e.range}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-slate-500">Nothing planned today. Enjoy! 🎉</p>
          )}
        </div>
        <div className="flex flex-col gap-3">
          <div className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm">
            <p className="text-xs font-semibold text-slate-500">🎯 Today&apos;s goal</p>
            <p className="text-xl font-bold">{state.prefs.dailyGoal} min</p>
            <p className="text-xs text-slate-500">
              Study bursts of {state.prefs.sessionLength} min · break every {state.prefs.breakEvery} min
            </p>
          </div>
          <div className="rounded-3xl border border-sky-100 bg-sky-50/60 p-4 shadow-sm">
            <WaterTracker compact />
          </div>
          {state.prefs.healthReminders ? (
            <p className="rounded-3xl bg-emerald-50 px-5 py-4 text-sm font-medium text-emerald-900">
              💧 Sip water, rest your eyes every 20 minutes and stretch on breaks.
            </p>
          ) : null}
        </div>
      </section>
    </CompanionHome>
  );
}

export default function KidHomePage(props: PageProps<"/kids/home">) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center">
          <Spinner className="h-8 w-8" />
        </div>
      }
    >
      <KidHome {...props} />
    </Suspense>
  );
}
