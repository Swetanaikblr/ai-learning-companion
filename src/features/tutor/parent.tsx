import "server-only";
import { TOPIC_LABELS, classifyMessage, type ChatTopic, type ConcernLevel } from "@/features/companion/topics";
import type { ParentContext } from "@/lib/auth/parent";

type Supabase = ParentContext["supabase"];

interface ReportItem {
  id: string;
  question: string;
  askedAt: string;
  topic: ChatTopic;
  concern: { level: ConcernLevel; reason: string } | null;
  with: "companion" | "tutor" | "study";
  answer: string | null;
  declined: boolean;
  /** Study sessions: the page explained and how well (0–100). */
  study: { chapter: number; page: number; score: number | null } | null;
}

const DAY = 24 * 60 * 60 * 1000;

/**
 * What a child said to the tutor and the voice companion, for their parent:
 * a 7-day summary by topic, messages that need attention (30 days), and the
 * latest questions with the answers they got. RLS limits this to the
 * parent's own children.
 */
export async function getChildChatReport(supabase: Supabase, childId: string) {
  const since = new Date(Date.now() - 30 * DAY).toISOString();
  const { data } = await supabase
    .from("conversation_messages")
    .select("id, role, content, content_blocks, created_at, conversation_id")
    .eq("child_id", childId)
    .in("role", ["user", "assistant"])
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(400);
  const rows = data ?? [];

  const items: ReportItem[] = rows
    .filter((r) => r.role === "user")
    .map((q) => {
      const meta = (q.content_blocks ?? {}) as { topic?: ChatTopic; concern?: ReportItem["concern"]; mode?: "companion" | "tutor" | "study"; study?: { chapter: number; page: number } };
      // Messages saved before topics existed are sorted now.
      const sorted = meta.topic ? { topic: meta.topic, concern: meta.concern ?? null } : classifyMessage(q.content);
      // The answer: the first assistant message after this question in the same chat.
      const answer = rows
        .filter((r) => r.role === "assistant" && r.conversation_id === q.conversation_id && r.created_at > q.created_at)
        .at(-1);
      const answerMeta = (answer?.content_blocks ?? {}) as { flagged?: boolean; assessment?: { score?: number } };
      return {
        id: q.id,
        question: q.content,
        askedAt: q.created_at,
        topic: sorted.topic,
        concern: sorted.concern,
        with: meta.mode ?? "tutor",
        answer: answer?.content ?? null,
        declined: Boolean(answerMeta.flagged),
        study: meta.study ? { chapter: meta.study.chapter, page: meta.study.page, score: answerMeta.assessment?.score ?? null } : null,
      };
    });

  const weekAgo = Date.now() - 7 * DAY;
  const week = items.filter((i) => Date.parse(i.askedAt) >= weekAgo);
  const byTopic = Object.fromEntries((Object.keys(TOPIC_LABELS) as ChatTopic[]).map((t) => [t, week.filter((i) => i.topic === t).length])) as Record<ChatTopic, number>;
  const attention = items.filter((i) => i.concern || i.declined);

  return {
    week: { total: week.length, byTopic, concerns: week.filter((i) => i.concern || i.declined).length },
    attention,
    recent: items.slice(0, 25),
  };
}

/** Count of messages needing attention in the last 7 days, for the dashboard. */
export async function countRecentConcerns(supabase: Supabase, childIds: string[]) {
  if (!childIds.length) return {} as Record<string, number>;
  const { data } = await supabase
    .from("conversation_messages")
    .select("child_id, content, content_blocks")
    .in("child_id", childIds)
    .eq("role", "user")
    .gte("created_at", new Date(Date.now() - 7 * DAY).toISOString())
    .limit(1000);
  const counts: Record<string, number> = {};
  for (const r of data ?? []) {
    const meta = (r.content_blocks ?? {}) as { concern?: unknown; topic?: string };
    const concern = meta.topic ? meta.concern : classifyMessage(r.content).concern;
    if (concern) counts[r.child_id] = (counts[r.child_id] ?? 0) + 1;
  }
  return counts;
}

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });

function Item({ item, companionName, highlight = false }: { item: ReportItem; companionName: string; highlight?: boolean }) {
  const t = TOPIC_LABELS[item.topic];
  return (
    <li className={highlight ? "rounded-xl border border-rose-200 bg-rose-50/60 p-3 dark:border-rose-900 dark:bg-rose-950/30" : "py-3"}>
      <details>
        <summary className="flex cursor-pointer list-none flex-col gap-1.5 sm:flex-row sm:items-start sm:gap-3">
          <span className="flex-1 text-sm font-medium">&ldquo;{item.question}&rdquo;</span>
          <span className="flex shrink-0 flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            {item.concern ? (
              <span className={`rounded-full px-2 py-0.5 font-semibold ${item.concern.level === "high" ? "bg-rose-600 text-white" : "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200"}`}>
                {item.concern.level === "high" ? "⚠ " : ""}
                {item.concern.reason}
              </span>
            ) : null}
            {item.declined ? <span className="rounded-full bg-rose-100 px-2 py-0.5 font-semibold text-rose-800 dark:bg-rose-950 dark:text-rose-200">Declined</span> : null}
            <span className="rounded-full bg-muted px-2 py-0.5">
              {t.emoji} {t.label}
            </span>
            {item.study ? (
              <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
                📖 Explained Ch {item.study.chapter}, p. {item.study.page}
                {item.study.score !== null ? ` · understood ${item.study.score}%` : ""}
              </span>
            ) : (
              <span className="rounded-full border border-border px-2 py-0.5">{item.with === "companion" ? companionName : "Study buddy"}</span>
            )}
            <time dateTime={item.askedAt}>{when(item.askedAt)}</time>
          </span>
        </summary>
        {item.answer ? (
          <p className="mt-2 whitespace-pre-wrap rounded-xl bg-muted p-3 text-sm text-muted-foreground">
            <span className="mb-1 block text-xs font-semibold">{item.with === "companion" ? `${companionName} answered:` : item.with === "study" ? `${companionName}'s feedback:` : "Study buddy answered:"}</span>
            {item.answer}
          </p>
        ) : (
          <p className="mt-2 text-xs text-muted-foreground">No answer was given (the tutor may not be switched on yet).</p>
        )}
      </details>
    </li>
  );
}

export function ChatReport({ name, companionName, report }: { name: string; companionName: string; report: Awaited<ReturnType<typeof getChildChatReport>> }) {
  const { week, attention, recent } = report;
  return (
    <section className="mt-8 rounded-2xl border border-border bg-surface p-5">
      <h2 className="text-lg font-semibold">What {name} asks the AI</h2>
      <p className="mb-4 text-sm text-muted-foreground">
        Everything {name} says to {companionName} (the voice companion) and the study buddy in Kids mode. Click a message to see the answer.
      </p>

      <div className="mb-5 flex flex-wrap gap-2 text-sm">
        <span className="rounded-full bg-brand-50 px-3 py-1 font-semibold text-brand-800 dark:bg-brand-950/50 dark:text-brand-200">
          This week: {week.total} message{week.total === 1 ? "" : "s"}
        </span>
        {(Object.keys(TOPIC_LABELS) as ChatTopic[])
          .filter((t) => week.byTopic[t])
          .map((t) => (
            <span key={t} className="rounded-full bg-muted px-3 py-1">
              {TOPIC_LABELS[t].emoji} {TOPIC_LABELS[t].label}: {week.byTopic[t]}
            </span>
          ))}
        {week.concerns ? (
          <span className="rounded-full bg-rose-100 px-3 py-1 font-semibold text-rose-800 dark:bg-rose-950 dark:text-rose-200">⚠ Needs attention: {week.concerns}</span>
        ) : null}
      </div>

      {attention.length ? (
        <div className="mb-6">
          <h3 className="mb-2 text-sm font-semibold text-rose-700 dark:text-rose-300">Needs your attention (last 30 days)</h3>
          <p className="mb-3 text-xs text-muted-foreground">
            Flagged automatically when {name} mentions feelings, worries, bullying, safety or grown-up topics. Flags can be wrong; a gentle chat usually helps.
          </p>
          <ul className="flex flex-col gap-2">
            {attention.slice(0, 10).map((item) => (
              <Item key={item.id} item={item} companionName={companionName} highlight />
            ))}
          </ul>
        </div>
      ) : null}

      <h3 className="mb-1 text-sm font-semibold">Latest messages</h3>
      {recent.length ? (
        <ul className="flex flex-col divide-y divide-border">
          {recent.map((item) => (
            <Item key={item.id} item={item} companionName={companionName} />
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No messages yet.</p>
      )}
    </section>
  );
}
