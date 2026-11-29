import Link from "next/link";
import { Suspense } from "react";
import { Spinner } from "@/components/ui/spinner";
import { requireKidSession } from "@/features/kids/session";
import { ExamRoom } from "@/features/tests/components/exam-room";
import { getExam } from "@/features/tests/exam";
import { createAdminClient } from "@/lib/supabase/admin";

export const metadata = { title: "Test" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function Exam({ params }: PageProps<"/kids/tests/[testId]">) {
  const [{ child }, { testId }] = await Promise.all([requireKidSession(), params]);
  const [exam, { data: prefs }] = await Promise.all([
    UUID.test(testId) ? getExam(child, testId).catch(() => null) : null,
    createAdminClient().from("child_preferences").select("companion_name, companion_voice, companion_voice_gender, preferred_language").eq("child_id", child.id).maybeSingle(),
  ]);
  if (!exam) {
    return (
      <div className="mx-auto max-w-md rounded-3xl border border-dashed border-slate-300 bg-white p-10 text-center">
        <p className="text-4xl" aria-hidden>📄</p>
        <p className="mt-2 font-semibold">This test isn&apos;t ready for you.</p>
        <Link href="/kids/tests" className="mt-4 inline-flex rounded-full bg-indigo-600 px-5 py-2 text-sm font-semibold text-white">My tests</Link>
      </div>
    );
  }
  return (
    <ExamRoom
      initial={exam}
      childName={child.display_name || child.first_name}
      companionName={prefs?.companion_name ?? "Echo"}
      voice={prefs?.companion_voice ?? null}
      voiceGender={(prefs?.companion_voice_gender ?? "female") as "female" | "male"}
      language={prefs?.preferred_language ?? "en"}
    />
  );
}

export default function KidsExamPage(props: PageProps<"/kids/tests/[testId]">) {
  return (
    <main className="w-full px-4 py-6 sm:py-8">
      <Suspense fallback={<div className="flex justify-center py-20"><Spinner className="h-8 w-8" /></div>}>
        <Exam {...props} />
      </Suspense>
    </main>
  );
}
