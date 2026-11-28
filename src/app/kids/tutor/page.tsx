import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft, Plus } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { requireKidSession } from "@/features/kids/session";
import { TutorChat, type ChatMessage } from "@/features/tutor/components/tutor-chat";
import { getTutorChild, getTutorConversation, isTutorConfigured, listTutorConversations } from "@/features/tutor/service";
import { cn } from "@/lib/utils/cn";

export const metadata = { title: "My tutor" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function Tutor({ searchParams }: PageProps<"/kids/tutor">) {
  const [{ child }, query] = await Promise.all([requireKidSession(), searchParams]);
  const requested = typeof query.c === "string" && UUID.test(query.c) ? query.c : null;

  const [profile, conversations, conversation] = await Promise.all([
    getTutorChild(child),
    listTutorConversations(child.id),
    requested ? getTutorConversation(child.id, requested) : null,
  ]);
  const messages: ChatMessage[] = conversation?.messages ?? [];

  return (
    <div className="mx-auto flex h-[calc(100dvh-2rem)] w-full max-w-6xl flex-col gap-4 sm:h-[calc(100dvh-4rem)]">
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link href="/kids/home" className="flex h-10 w-10 items-center justify-center rounded-full bg-white/80 shadow-sm hover:bg-white" aria-label="Back to home">
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <div>
            <h1 className="text-xl font-bold sm:text-2xl">My study buddy</h1>
            <p className="text-sm text-slate-600">Class {profile.grade} · answers from your own books</p>
          </div>
        </div>
        <Link href="/kids/tutor" className="inline-flex items-center gap-1.5 rounded-full bg-white/80 px-4 py-2 text-sm font-semibold shadow-sm hover:bg-white">
          <Plus className="h-4 w-4" /> New chat
        </Link>
      </header>

      <div className="flex min-h-0 flex-1 gap-4">
        {conversations.length ? (
          <nav aria-label="My chats" className="hidden w-60 shrink-0 flex-col gap-1 overflow-y-auto rounded-3xl bg-white/60 p-3 md:flex">
            <p className="px-2 pb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">My chats</p>
            {conversations.map((c) => (
              <Link
                key={c.id}
                href={`/kids/tutor?c=${c.id}`}
                className={cn(
                  "truncate rounded-2xl px-3 py-2 text-sm",
                  c.id === conversation?.id ? "bg-white font-semibold shadow-sm" : "hover:bg-white/70",
                )}
              >
                {c.title || "Chat"}
              </Link>
            ))}
          </nav>
        ) : null}

        <TutorChat
          key={conversation?.id ?? "new"}
          childName={profile.name}
          conversationId={conversation?.id ?? null}
          initialMessages={messages}
          subjects={profile.subjectOptions}
          configured={isTutorConfigured()}
          guide={query.guide === "1"}
        />
      </div>
    </div>
  );
}

export default function TutorPage(props: PageProps<"/kids/tutor">) {
  return (
    <main className="px-3 py-4 sm:px-4 sm:py-8">
      <Suspense fallback={<div className="flex justify-center py-20"><Spinner className="h-8 w-8" /></div>}>
        <Tutor {...props} />
      </Suspense>
    </main>
  );
}
