import Link from "next/link";
import { Suspense } from "react";
import { Spinner } from "@/components/ui/spinner";
import { requireKidSession } from "@/features/kids/session";
import { StudySession } from "@/features/study/components/study-session";
import { getStudyChapter } from "@/features/study/server";
import { isTutorConfigured } from "@/features/tutor/service";
import { createAdminClient } from "@/lib/supabase/admin";

export const metadata = { title: "Study session" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function Session({ params }: PageProps<"/kids/study/[chapterId]">) {
  const [{ child }, { chapterId }] = await Promise.all([requireKidSession(), params]);
  const [chapter, { data: prefs }] = await Promise.all([
    UUID.test(chapterId) ? getStudyChapter(child, chapterId) : null,
    createAdminClient()
      .from("child_preferences")
      .select("companion_name, companion_voice, companion_voice_gender, preferred_language, break_interval_minutes")
      .eq("child_id", child.id)
      .maybeSingle(),
  ]);
  if (!chapter) {
    return (
      <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-10 text-center">
        <p className="text-4xl" aria-hidden>📚</p>
        <p className="mt-2 font-semibold">This chapter isn&apos;t in your books.</p>
        <Link href="/kids/study" className="mt-4 inline-flex rounded-full bg-indigo-600 px-5 py-2 text-sm font-semibold text-white">Pick a chapter</Link>
      </div>
    );
  }
  return (
    <StudySession
      chapter={chapter}
      childName={child.display_name || child.first_name}
      companionName={prefs?.companion_name ?? "Echo"}
      voice={prefs?.companion_voice ?? null}
      voiceGender={(prefs?.companion_voice_gender ?? "female") as "female" | "male"}
      language={prefs?.preferred_language ?? "en"}
      breakEveryMinutes={prefs?.break_interval_minutes ?? 20}
      aiReady={isTutorConfigured()}
    />
  );
}

export default function StudySessionPage(props: PageProps<"/kids/study/[chapterId]">) {
  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:py-8">
      <Suspense fallback={<div className="flex justify-center py-20"><Spinner className="h-8 w-8" /></div>}>
        <Session {...props} />
      </Suspense>
    </main>
  );
}
