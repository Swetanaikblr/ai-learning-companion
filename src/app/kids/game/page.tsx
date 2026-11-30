import { IntroCard } from "@/features/guide/components/intro-card";
import Link from "next/link";
import { Suspense } from "react";
import { Spinner } from "@/components/ui/spinner";
import { MemoryMatch } from "@/features/game/components/memory-match";
import { getAllowance } from "@/features/game/server";
import { requireKidApp } from "@/features/kids/settings";

export const metadata = { title: "Games" };

async function Game() {
  const { child, settings } = await requireKidApp("game");
  const allowance = await getAllowance(child.id, { minutes: settings.gameMinutes, lockMinutes: settings.gameLockMinutes });
  const timeZone = child.families?.timezone || "Asia/Kolkata";
  if (allowance.locked && allowance.lockedUntil) {
    const opensAt = new Date(allowance.lockedUntil).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone });
    return (
      <div className="mx-auto max-w-md rounded-[2rem] bg-white p-8 text-center shadow-sm">
        <p className="text-5xl" aria-hidden>😴</p>
        <h1 className="mt-3 text-2xl font-extrabold">Games are resting</h1>
        <p className="mt-2 text-slate-600">You&apos;ve had your game time. Games open again at <b>{opensAt}</b>.</p>
        <p className="mt-1 text-sm text-slate-500">How about drawing, a quiz or a stretch break meanwhile?</p>
        <Link href="/kids/home" className="mt-5 inline-flex rounded-full bg-indigo-600 px-5 py-2.5 font-bold text-white">Back to home</Link>
      </div>
    );
  }
  return (
    <>
      <div className="mx-auto w-full max-w-3xl"><IntroCard guide="game" audience="child" storageId={child.id} /></div>
      <MemoryMatch remainingSeconds={allowance.remainingSeconds} minutes={settings.gameMinutes} lockMinutes={settings.gameLockMinutes} timeZone={timeZone} />
    </>
  );
}

export default function GamePage() {
  return (
    <main className="w-full px-4 py-6 sm:py-8">
      <Suspense fallback={<div className="flex justify-center py-20"><Spinner className="h-8 w-8" /></div>}>
        <Game />
      </Suspense>
    </main>
  );
}
