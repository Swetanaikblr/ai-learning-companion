import Link from "next/link";
import { Suspense } from "react";
import { Spinner } from "@/components/ui/spinner";
import { requireKidSession } from "@/features/kids/session";
import { QuizPlayer } from "@/features/quiz/components/quiz-player";
import { getQuizForChild } from "@/features/quiz/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const metadata = { title: "Quiz" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function Play({ params }: PageProps<"/kids/quiz/[quizId]">) {
  const [{ child }, { quizId }] = await Promise.all([requireKidSession(), params]);
  const [quiz, { data: prefs }] = await Promise.all([
    UUID.test(quizId) ? getQuizForChild(child, quizId) : null,
    createAdminClient().from("child_preferences").select("companion_voice, companion_voice_gender").eq("child_id", child.id).maybeSingle(),
  ]);
  if (!quiz) {
    return (
      <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-10 text-center">
        <p className="font-semibold">That quiz isn&apos;t here.</p>
        <Link href="/kids/quiz" className="mt-4 inline-flex rounded-full bg-indigo-600 px-5 py-2 text-sm font-semibold text-white">Pick a quiz</Link>
      </div>
    );
  }
  return (
    <QuizPlayer
      quiz={quiz}
      childName={child.display_name || child.first_name}
      voice={prefs?.companion_voice ?? null}
      voiceGender={(prefs?.companion_voice_gender ?? "female") as "female" | "male"}
    />
  );
}

export default function QuizPlayPage(props: PageProps<"/kids/quiz/[quizId]">) {
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-6 sm:py-8">
      <Suspense fallback={<div className="flex justify-center py-20"><Spinner className="h-8 w-8" /></div>}>
        <Play {...props} />
      </Suspense>
    </main>
  );
}
