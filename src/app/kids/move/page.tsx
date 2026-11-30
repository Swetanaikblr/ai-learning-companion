import { IntroCard } from "@/features/guide/components/intro-card";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { StretchBreak } from "@/features/companion/components/stretch-break";
import { requireKidApp } from "@/features/kids/settings";
import { createAdminClient } from "@/lib/supabase/admin";

export const metadata = { title: "Move" };

async function Move() {
  const { child } = await requireKidApp("move");
  const { data: prefs } = await createAdminClient().from("child_preferences").select("companion_name, companion_voice, companion_voice_gender").eq("child_id", child.id).maybeSingle();
  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-6 sm:py-8">
      <header className="mb-6 flex items-center gap-3">
        <Link href="/kids/home" className="flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-sm hover:bg-slate-50" aria-label="Back to home">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <div>
          <h1 className="text-2xl font-extrabold">Move 🤸</h1>
          <p className="text-sm text-slate-500">A quick break for your body and eyes</p>
        </div>
      </header>
      <IntroCard guide="move" audience="child" storageId={child.id} />
      <StretchBreak companionName={prefs?.companion_name ?? "Echo"} voice={prefs?.companion_voice ?? null} gender={(prefs?.companion_voice_gender ?? "female") as "female" | "male"} />
    </main>
  );
}

export default function MovePage() {
  return (
    <Suspense fallback={<div className="flex justify-center py-20"><Spinner className="h-8 w-8" /></div>}>
      <Move />
    </Suspense>
  );
}
