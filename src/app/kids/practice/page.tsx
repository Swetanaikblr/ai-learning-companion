import { IntroCard } from "@/features/guide/components/intro-card";
import { Suspense } from "react";
import { Spinner } from "@/components/ui/spinner";
import { requireKidApp } from "@/features/kids/settings";
import { PracticeRoom } from "@/features/materials/components/practice-room";
import { listPracticeSets } from "@/features/materials/practice-server";
import { createAdminClient } from "@/lib/supabase/admin";

export const metadata = { title: "Practice" };

async function Practice() {
  const { child } = await requireKidApp("practice");
  const [{ sets, recent, linksOnly }, { data: prefs }] = await Promise.all([
    listPracticeSets(child),
    createAdminClient().from("child_preferences").select("companion_name, companion_voice, companion_voice_gender, preferred_language").eq("child_id", child.id).maybeSingle(),
  ]);
  return (
    <>
      <div className="mx-auto w-full max-w-3xl"><IntroCard guide="practice" audience="child" storageId={child.id} /></div>
    <PracticeRoom
      childName={child.display_name || child.first_name}
      companionName={prefs?.companion_name ?? "Echo"}
      voice={prefs?.companion_voice ?? null}
      voiceGender={(prefs?.companion_voice_gender ?? "female") as "female" | "male"}
      language={prefs?.preferred_language ?? "en"}
      sets={sets}
      recent={recent}
      linksOnly={linksOnly}
    />
    </>
  );
}

export default function PracticePage() {
  return (
    <main className="w-full px-4 py-6 sm:py-8">
      <Suspense fallback={<div className="flex justify-center py-20"><Spinner className="h-8 w-8" /></div>}>
        <Practice />
      </Suspense>
    </main>
  );
}
