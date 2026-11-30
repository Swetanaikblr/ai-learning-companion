import { IntroCard } from "@/features/guide/components/intro-card";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft, Plus } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { requireKidSession } from "@/features/kids/session";
import { getKidLock, getKidSettings } from "@/features/kids/settings";
import { redirect } from "next/navigation";
import { UsageTracker } from "@/features/usage/usage-tracker";
import { createAdminClient } from "@/lib/supabase/admin";
import { TutorChat, type ChatMessage } from "@/features/tutor/components/tutor-chat";
import { getTutorChild, getTutorConversation, isTutorConfigured, listTutorConversations } from "@/features/tutor/service";
import { cn } from "@/lib/utils/cn";

export const metadata = { title: "Chat" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function Tutor({ searchParams }: PageProps<"/kids/tutor">) {
  const [{ child }, query] = await Promise.all([requireKidSession(), searchParams]);
  // Homework help (study mode) can be switched off by a parent; friend chat stays.
  if (query.mode === "study" && (await getKidSettings(child)).disabledApps.includes("homework")) redirect("/kids/home?off=homework");
  if ((await getKidLock(child)).locked) redirect("/kids/home");
  const requested = typeof query.c === "string" && UUID.test(query.c) ? query.c : null;

  const [profile, conversations, conversation, { data: prefs }] = await Promise.all([
    getTutorChild(child),
    listTutorConversations(child.id),
    requested ? getTutorConversation(child.id, requested) : null,
    createAdminClient().from("child_preferences").select("companion_name").eq("child_id", child.id).maybeSingle(),
  ]);
  const messages: ChatMessage[] = conversation?.messages ?? [];
  const companionName = prefs?.companion_name ?? "Echo";
  // An open chat keeps its kind; a new one is a friend chat unless "Study help" was chosen.
  const friend = conversation ? conversation.mode === "free_chat" : query.mode !== "study";

  return (
    <div className="mx-auto flex h-[calc(100dvh-2rem)] w-full max-w-6xl flex-col gap-4 sm:h-[calc(100dvh-4rem)]">
      <UsageTracker module={friend ? "chat" : "study"} detail={friend ? undefined : { mode: "questions" }} />
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link href="/kids/home" className="flex h-10 w-10 items-center justify-center rounded-full bg-white/80 shadow-sm hover:bg-white" aria-label="Back to home">
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <div>
            <h1 className="text-xl font-bold sm:text-2xl">{friend ? `Chat with ${companionName}` : "Homework help"}</h1>
            <p className="text-sm text-slate-600">{friend ? "Ask me anything, I'm all ears!" : `Class ${profile.grade} · answers from your own books`}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="hidden rounded-full bg-white/80 p-1 shadow-sm sm:flex" role="tablist" aria-label="Chat type">
            <Link href="/kids/tutor" role="tab" aria-selected={friend} className={cn("rounded-full px-3 py-1.5 text-sm font-semibold", friend ? "bg-indigo-600 text-white" : "text-slate-600 hover:bg-white")}>
              💬 Chat
            </Link>
            <Link href="/kids/tutor?mode=study" role="tab" aria-selected={!friend} className={cn("rounded-full px-3 py-1.5 text-sm font-semibold", !friend ? "bg-indigo-600 text-white" : "text-slate-600 hover:bg-white")}>
              💡 Homework help
            </Link>
          </div>
          {!friend ? (
            <Link href="/kids/study" className="inline-flex items-center gap-1.5 rounded-full bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700">
              📖 Study a chapter
            </Link>
          ) : null}
          <Link href={friend ? "/kids/tutor" : "/kids/tutor?mode=study"} className="inline-flex items-center gap-1.5 rounded-full bg-white/80 px-4 py-2 text-sm font-semibold shadow-sm hover:bg-white">
            <Plus className="h-4 w-4" /> New chat
          </Link>
        </div>
      </header>
      <IntroCard guide={friend ? "echo" : "homework"} audience="child" storageId={child.id} />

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
                <span aria-hidden>{c.mode === "free_chat" ? "💬 " : "📚 "}</span>
                {(c.title || "Chat").replace(/^Chat with [^:]+: /, "")}
              </Link>
            ))}
          </nav>
        ) : null}

        <TutorChat
          key={conversation?.id ?? (friend ? "new-chat" : "new-study")}
          childName={profile.name}
          conversationId={conversation?.id ?? null}
          initialMessages={messages}
          subjects={profile.subjectOptions}
          configured={isTutorConfigured()}
          chatMode={friend ? "companion" : "tutor"}
          companionName={companionName}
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
