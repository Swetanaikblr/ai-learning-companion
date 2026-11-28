"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { BookOpen, PlayCircle, SendHorizontal } from "lucide-react";
import { youtubeEmbedUrl } from "@/features/content/ingestion/transcript";
import { cn } from "@/lib/utils/cn";
import { MAX_QUESTION_CHARS, TUTOR_MESSAGES, type TutorEvent, type TutorSource } from "../prompt";
import { AnswerText } from "./answer-text";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources: TutorSource[];
  cited: number[];
  pending?: boolean;
  error?: boolean;
}

interface Props {
  childName: string;
  conversationId: string | null;
  initialMessages: ChatMessage[];
  subjects: { id: string; name: string }[];
  configured: boolean;
  /** Opened from "Ask Guide": step-by-step help with homework. */
  guide?: boolean;
  /** "companion": chat with the friend about anything; "tutor": study help from their books. */
  chatMode?: "companion" | "tutor";
  companionName?: string;
}

const STUDY_STARTERS = [
  "Explain the chapter I'm studying in simple words",
  "Quiz me with 3 questions on my last topic",
  "I didn't understand something in class. Can you help?",
  "Give me a fun fact from my Science book",
];

const FRIEND_STARTERS = [
  "Why is the sky blue?",
  "Tell me a funny joke! 😄",
  "How do volcanoes work?",
  "Tell me a short story about a brave cat",
];

export function TutorChat({ childName, conversationId, initialMessages, subjects, configured, guide = false, chatMode = "tutor", companionName = "Echo" }: Props) {
  const friend = chatMode === "companion";
  const STARTERS = friend ? FRIEND_STARTERS : STUDY_STARTERS;
  const avatar = friend ? "🤖" : "🦉";
  const router = useRouter();
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages);
  const [input, setInput] = useState("");
  const [subjectId, setSubjectId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(configured ? null : TUTOR_MESSAGES.notSetUp);
  const [openSource, setOpenSource] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages]);
  useEffect(() => () => abortRef.current?.abort(), []);

  const update = (id: string, change: (m: ChatMessage) => ChatMessage) =>
    setMessages((all) => all.map((m) => (m.id === id ? change(m) : m)));

  async function ask(question: string) {
    const text = question.trim();
    if (!text || busy || !configured) return;
    if (text.length > MAX_QUESTION_CHARS) return setNotice(TUTOR_MESSAGES.tooLong);

    const userId = `u-${Date.now()}`;
    const replyId = `a-${Date.now()}`;
    setMessages((all) => [
      ...all,
      { id: userId, role: "user", content: text, sources: [], cited: [] },
      { id: replyId, role: "assistant", content: "", sources: [], cited: [], pending: true },
    ]);
    setInput("");
    setNotice(null);
    setBusy(true);

    const controller = new AbortController();
    abortRef.current = controller;
    let newConversation: string | null = null;

    try {
      const res = await fetch("/api/kids/tutor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: text, conversationId, subjectId, mode: chatMode, greet: false }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        if (res.status === 401) router.push("/kids");
        throw new Error(body?.error ?? TUTOR_MESSAGES.failed);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const event = JSON.parse(line) as TutorEvent;
          if (event.type === "start") {
            if (!conversationId) newConversation = event.conversationId;
            update(replyId, (m) => ({ ...m, sources: event.sources }));
          } else if (event.type === "text") {
            update(replyId, (m) => ({ ...m, content: m.content + event.text }));
          } else if (event.type === "done") {
            update(replyId, (m) => ({ ...m, pending: false, cited: event.cited, content: event.replaced ?? m.content, id: event.messageId ?? m.id }));
          } else if (event.type === "error") {
            throw new Error(event.message);
          }
        }
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      const message = error instanceof Error ? error.message : TUTOR_MESSAGES.failed;
      update(replyId, (m) => ({ ...m, pending: false, error: true, content: m.content || message }));
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
    // A brand-new chat gets its own address and appears in the chat list.
    if (newConversation) router.replace(`/kids/tutor?c=${newConversation}`, { scroll: false });
  }

  const empty = messages.length === 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col rounded-3xl bg-white/80 shadow-sm">
      <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6" aria-live="polite">
        {empty ? (
          <div className="flex flex-col items-center gap-5 py-6 text-center">
            <span className="text-6xl" aria-hidden>{avatar}</span>
            <div>
              <h2 className="text-2xl font-bold">
                {friend ? `Hey ${childName}! What's on your mind?` : guide ? `Stuck on something, ${childName}?` : `Hi ${childName}! What shall we learn?`}
              </h2>
              <p className="mt-1 text-slate-600">
                {friend
                  ? `Ask ${companionName} anything: science, space, animals, sports, stories, jokes or your homework.`
                  : guide
                    ? "Type the question you're working on. I'll give you hints, one step at a time, so you can solve it yourself."
                    : <>Ask me anything from your books. I&apos;ll show you which page it&apos;s on.</>}
              </p>
            </div>
            <div className="grid w-full max-w-xl gap-2 sm:grid-cols-2">
              {STARTERS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setInput(s)}
                  disabled={!configured}
                  className="rounded-2xl bg-amber-50 px-4 py-3 text-left text-sm font-medium hover:bg-amber-100 disabled:opacity-50"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <ol className="flex flex-col gap-4">
            {messages.map((m) => (
              <li key={m.id} className={cn("flex", m.role === "user" ? "justify-end" : "justify-start")}>
                {m.role === "user" ? (
                  <div className="max-w-[85%] whitespace-pre-wrap rounded-3xl rounded-br-md bg-brand-600 px-4 py-3 text-white">{m.content}</div>
                ) : (
                  <div className="flex max-w-[92%] gap-2">
                    <span className="mt-1 text-2xl" aria-hidden>{avatar}</span>
                    <div
                      className={cn(
                        "min-w-0 rounded-3xl rounded-tl-md px-4 py-3",
                        m.error ? "bg-rose-50 text-rose-900" : "bg-sky-50",
                      )}
                    >
                      {m.content ? (
                        <AnswerText text={m.content} onCite={(n) => setOpenSource(`${m.id}:${n}`)} />
                      ) : (
                        <span className="inline-flex gap-1 py-2" aria-label="Thinking">
                          {[0, 1, 2].map((d) => (
                            <span key={d} className="h-2 w-2 animate-bounce rounded-full bg-sky-400" style={{ animationDelay: `${d * 150}ms` }} />
                          ))}
                        </span>
                      )}
                      {!m.pending && (m.cited.length || m.sources.some((x) => x.chunkId.startsWith("video:"))) ? (
                        <Sources message={m} open={openSource} onToggle={setOpenSource} />
                      ) : null}
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ol>
        )}
        <div ref={endRef} />
      </div>

      <form
        className="border-t border-slate-200/70 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(input);
        }}
      >
        {notice ? <p className="mb-2 rounded-2xl bg-amber-100 px-3 py-2 text-sm font-medium text-amber-900">{notice}</p> : null}
        {subjects.length > 1 && !friend ? (
          <div className="mb-2 flex flex-wrap gap-1.5" role="group" aria-label="Subject">
            {[{ id: null, name: "All subjects" }, ...subjects].map((s) => (
              <button
                key={s.id ?? "all"}
                type="button"
                onClick={() => setSubjectId(s.id)}
                aria-pressed={subjectId === s.id}
                className={cn(
                  "rounded-full px-3 py-1 text-xs font-semibold",
                  subjectId === s.id ? "bg-sky-600 text-white" : "bg-sky-100 text-sky-900 hover:bg-sky-200",
                )}
              >
                {s.name}
              </button>
            ))}
          </div>
        ) : null}
        <div className="flex items-end gap-2">
          <label htmlFor="tutor-question" className="sr-only">Your question</label>
          <textarea
            id="tutor-question"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void ask(input);
              }
            }}
            rows={2}
            maxLength={MAX_QUESTION_CHARS}
            disabled={!configured}
            placeholder={configured ? (friend ? `Ask ${companionName} anything…` : "Type your question…") : "Not switched on yet"}
            className="min-h-12 flex-1 resize-none rounded-2xl border border-slate-200 bg-white px-4 py-3 text-base outline-none focus:border-sky-400 focus:ring-4 focus:ring-sky-100 disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={busy || !input.trim() || !configured}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-600 text-white shadow-sm hover:bg-brand-700 disabled:opacity-40"
            aria-label="Send question"
          >
            <SendHorizontal className="h-5 w-5" />
          </button>
        </div>
        <p className="mt-1.5 px-1 text-[11px] text-slate-500">
          {friend ? `I'm ${companionName}, an AI friend, and I can make mistakes.` : "I'm an AI study buddy and can make mistakes. Check with your book or a grown-up."} Your parents can see these chats.
        </p>
      </form>
    </div>
  );
}

function Sources({ message, open, onToggle }: { message: ChatMessage; open: string | null; onToggle: (key: string | null) => void }) {
  const cited = message.cited.map((n) => message.sources.find((s) => s.n === n)).filter((s): s is TutorSource => Boolean(s));
  const [playing, setPlaying] = useState<number | null>(null);
  const books = cited.filter((s) => s.kind !== "video");
  // Videos the answer mentioned, plus teacher-linked videos for the chapters the answer used.
  const usedChapters = new Set(books.map((s) => s.chapter).filter(Boolean));
  const linked = message.sources.filter((s) => s.chunkId.startsWith("video:") && !cited.includes(s) && s.chapter && usedChapters.has(s.chapter));
  const videos = [...cited.filter((s) => s.kind === "video"), ...linked];
  if (!books.length && !videos.length) return null;
  const where = (s: TutorSource) => [s.chapter, s.topic, s.pages].filter(Boolean).join(" · ");

  return (
    <div className="mt-3 flex flex-col gap-2 border-t border-sky-200/70 pt-2">
      {books.length ? (
        <div>
          <p className="mb-1 flex items-center gap-1 text-xs font-semibold text-slate-600">
            <BookOpen className="h-3.5 w-3.5" /> From your book{books.some((s) => s.kind === "notes") ? " and notes" : ""}
          </p>
          <ul className="flex flex-col gap-1">
            {books.map((s) => {
              const key = `${message.id}:${s.n}`;
              return (
                <li key={s.n}>
                  <button
                    type="button"
                    onClick={() => onToggle(open === key ? null : key)}
                    className={cn(
                      "flex w-full items-start gap-2 rounded-xl px-2 py-1 text-left text-xs",
                      open === key ? "bg-sky-100" : "hover:bg-sky-100/60",
                    )}
                  >
                    <SourceNumber n={s.n} />
                    <span>
                      <strong>{s.kind === "notes" && s.title ? s.title : s.subject}</strong>
                      {where(s) ? ` · ${where(s)}` : ""}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
      {videos.length ? (
        <div>
          <p className="mb-1 flex items-center gap-1 text-xs font-semibold text-slate-600">
            <PlayCircle className="h-3.5 w-3.5" /> Watch
          </p>
          <ul className="flex flex-col gap-1.5">
            {videos.map((s) => {
              const embed = s.url ? youtubeEmbedUrl(s.url, s.startSeconds) : null;
              return (
                <li key={s.n} className={cn("rounded-xl text-xs", open === `${message.id}:${s.n}` && "bg-sky-100")}>
                  <div className="flex items-start gap-2 px-2 py-1">
                    <SourceNumber n={s.n} />
                    <span className="flex-1">
                      <strong>{s.title ?? "Explanation video"}</strong>
                      {s.at ? ` · from ${s.at}` : ""}
                      {s.chapter ? <span className="block text-slate-500">{s.chapter}</span> : null}
                    </span>
                    {embed ? (
                      <button
                        type="button"
                        onClick={() => setPlaying(playing === s.n ? null : s.n)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-full bg-rose-500 px-2.5 py-1 font-semibold text-white hover:bg-rose-600"
                      >
                        <PlayCircle className="h-3.5 w-3.5" /> {playing === s.n ? "Close" : "Watch"}
                      </button>
                    ) : s.url ? (
                      <a
                        href={s.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex shrink-0 items-center gap-1 rounded-full bg-rose-500 px-2.5 py-1 font-semibold text-white hover:bg-rose-600"
                      >
                        <PlayCircle className="h-3.5 w-3.5" /> Open
                      </a>
                    ) : null}
                  </div>
                  {embed && playing === s.n ? (
                    <div className="mt-1 aspect-video w-full overflow-hidden rounded-xl bg-black">
                      <iframe
                        src={`${embed}&autoplay=1`}
                        title={s.title ?? "Explanation video"}
                        className="h-full w-full"
                        allow="autoplay; encrypted-media; picture-in-picture"
                        allowFullScreen
                        referrerPolicy="strict-origin-when-cross-origin"
                        sandbox="allow-scripts allow-same-origin allow-presentation"
                      />
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function SourceNumber({ n }: { n: number }) {
  return (
    <span className="mt-px inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-sky-200 px-1 text-[10px] font-bold text-sky-900">
      {n}
    </span>
  );
}
