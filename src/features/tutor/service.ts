import "server-only";
import { getCompanionState } from "@/features/companion/server";
import { classifyMessage, unsafeReply, type Classification } from "@/features/companion/topics";
import { searchContent } from "@/features/content/retrieval";
import { alertParents } from "@/features/kids/alerts";
import { findFamilyNotes } from "@/features/materials/search";
import { isChatConfigured, streamChat, type ChatTurn } from "@/lib/ai/chat";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database, Json } from "@/types/database";
import {
  HISTORY_MESSAGES,
  QUESTIONS_PER_HOUR,
  SOURCES_PER_QUESTION,
  TUTOR_MESSAGES,
  ageFromBirthDate,
  buildBookExcerpts,
  buildCompanionPrompt,
  buildQuestionTurn,
  buildSystemPrompt,
  citedSourceNumbers,
  rankLinkedVideos,
  conversationTitle,
  retrievalQuery,
  toModelHistory,
  withOpeningTurn,
  type BookExcerpt,
  type LinkedVideo,
  type TutorChild,
  type TutorEvent,
  type TutorSource,
} from "./prompt";

/*
 * The tutor runs in Kids mode, which has no Supabase user session, so it uses
 * the admin client. Every query below is scoped to the verified child id, and
 * the grade used for book search comes from the child's profile only.
 */

type ChildRow = Database["public"]["Tables"]["child_profiles"]["Row"];

export function isTutorConfigured() {
  return isChatConfigured();
}

/** Profile details that shape how the tutor teaches this child. */
export async function getTutorChild(child: ChildRow): Promise<TutorChild & { subjectOptions: { id: string; name: string }[] }> {
  const admin = createAdminClient();
  const [{ data: prefs }, { data: interests }, { data: chosen }] = await Promise.all([
    admin.from("child_preferences").select("preferred_language, tutor_tone, learning_style, difficulty_preference").eq("child_id", child.id).maybeSingle(),
    admin.from("child_interests").select("interest").eq("child_id", child.id).limit(8),
    admin.from("child_subjects").select("subject_id").eq("child_id", child.id),
  ]);
  const { data: subjects } = chosen?.length
    ? await admin.schema("academic").from("subjects").select("id, name").in("id", chosen.map((s) => s.subject_id)).order("display_order")
    : { data: [] as { id: string; name: string }[] };

  return {
    name: child.display_name || child.first_name,
    grade: child.grade_id ?? 0,
    board: child.board,
    age: ageFromBirthDate(child.date_of_birth),
    language: prefs?.preferred_language,
    tone: prefs?.tutor_tone,
    learningStyle: prefs?.learning_style,
    difficulty: prefs?.difficulty_preference,
    interests: (interests ?? []).map((i) => i.interest),
    subjects: (subjects ?? []).map((s) => s.name),
    subjectOptions: subjects ?? [],
  };
}

export async function listTutorConversations(childId: string, limit = 20) {
  const { data } = await createAdminClient()
    .from("conversations")
    .select("id, title, mode, last_message_at, created_at")
    .eq("child_id", childId)
    .in("mode", ["tutor", "free_chat"])
    .is("archived_at", null)
    .order("last_message_at", { ascending: false, nullsFirst: false })
    .limit(limit);
  return data ?? [];
}

export interface TutorMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources: TutorSource[];
  cited: number[];
}

/** Messages of one of this child's conversations, or null if it isn't theirs. */
export async function getTutorConversation(childId: string, conversationId: string) {
  const admin = createAdminClient();
  const { data: conversation } = await admin
    .from("conversations")
    .select("id, title, mode")
    .eq("id", conversationId)
    .eq("child_id", childId)
    .maybeSingle();
  if (!conversation) return null;
  const { data: rows } = await admin
    .from("conversation_messages")
    .select("id, role, content, content_blocks")
    .eq("conversation_id", conversation.id)
    .eq("child_id", childId)
    .in("role", ["user", "assistant"])
    .order("created_at")
    .limit(200);
  const messages: TutorMessage[] = (rows ?? []).map((m) => {
    const meta = (m.content_blocks ?? {}) as { sources?: TutorSource[]; cited?: number[] };
    return {
      id: m.id,
      role: m.role as "user" | "assistant",
      content: m.content,
      sources: Array.isArray(meta.sources) ? meta.sources : [],
      cited: Array.isArray(meta.cited) ? meta.cited : [],
    };
  });
  return { ...conversation, messages };
}

async function questionsInLastHour(childId: string) {
  const { count } = await createAdminClient()
    .from("conversation_messages")
    .select("id", { count: "exact", head: true })
    .eq("child_id", childId)
    .eq("role", "user")
    .gte("created_at", new Date(Date.now() - 60 * 60 * 1000).toISOString());
  return count ?? 0;
}

/** Book search within the child's own grade; falls back to keyword search if embeddings fail. */
async function findBookExcerpts(child: ChildRow, query: string, subjectId?: string | null, keywordOnly = false): Promise<BookExcerpt[]> {
  if (!child.grade_id) return [];
  const academic = createAdminClient().schema("academic");
  const scope = { gradeId: child.grade_id, boardCode: child.board, subjectId, query, limit: SOURCES_PER_QUESTION, ...(keywordOnly ? { mode: "keyword" as const } : {}) };
  try {
    return (await searchContent(academic, scope)).results;
  } catch (error) {
    console.warn("[tutor] hybrid search failed, using keywords only:", error instanceof Error ? error.message : error);
    try {
      return (await searchContent(academic, { ...scope, mode: "keyword" })).results;
    } catch (inner) {
      console.error("[tutor] book search failed:", inner instanceof Error ? inner.message : inner);
      return [];
    }
  }
}

/** Videos admins linked to the chapters (or topics) the excerpts come from, best match first. */
async function findLinkedVideos(child: ChildRow, excerpts: (BookExcerpt & { chapter_id?: string | null; topic_id?: string | null })[]): Promise<LinkedVideo[]> {
  const chapterIds = [...new Set(excerpts.map((e) => e.chapter_id).filter((id): id is string => Boolean(id)))].slice(0, 4);
  if (!child.grade_id || !chapterIds.length) return [];
  const { data, error } = await createAdminClient()
    .schema("academic")
    .from("video_links")
    .select("id, title, url, start_seconds, chapter_id, topic_id, subjects!video_links_subject_fkey(name), chapters!video_links_chapter_fkey(chapter_number, title), topics!video_links_topic_fkey(topic_number, title)")
    .eq("grade_id", child.grade_id)
    .eq("board_code", child.board)
    .in("chapter_id", chapterIds)
    .is("archived_at", null)
    .order("position")
    .limit(30);
  if (error) {
    console.warn("[tutor] video lookup failed:", error.message);
    return [];
  }
  const videos = (data ?? []).map((v) => ({
    id: v.id,
    title: v.title,
    url: v.url,
    start_seconds: v.start_seconds,
    chapter_id: v.chapter_id,
    topic_id: v.topic_id,
    subject_name: v.subjects?.name ?? "",
    chapter_number: v.chapters?.chapter_number ?? null,
    chapter_title: v.chapters?.title ?? null,
    topic_number: v.topics?.topic_number ?? null,
    topic_title: v.topics?.title ?? null,
  }));
  return rankLinkedVideos(videos, excerpts);
}

/** Tells the child's parents (in-app notification) when a message needs their attention. */
async function notifyParents(child: ChildRow, question: string, classification: Classification, conversationId: string) {
  if (!classification.concern) return;
  try {
    const admin = createAdminClient();
    const { data: parents } = await admin.from("family_members").select("user_id").eq("family_id", child.family_id).eq("role", "parent");
    const name = child.display_name || child.first_name;
    const rows = (parents ?? [])
      .filter((p): p is { user_id: string } => Boolean(p.user_id))
      .map((p) => ({
        family_id: child.family_id,
        recipient_user_id: p.user_id,
        child_id: child.id,
        type: "system" as const,
        priority: classification.concern!.level === "high" ? "high" : "normal",
        title: `${name}: ${classification.concern!.reason}`,
        body: question.slice(0, 300),
        data: { kind: "chat_concern", conversation_id: conversationId, level: classification.concern!.level },
      }));
    if (rows.length) await admin.from("notifications").insert(rows);
  } catch (error) {
    console.error("[tutor] could not notify parents:", error instanceof Error ? error.message : error);
  }
}

export class TutorInputError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export interface TutorTurnInput {
  child: ChildRow;
  question: string;
  conversationId?: string | null;
  subjectId?: string | null;
  /** "companion": the Kids-home voice companion (short spoken replies); "tutor": the study tutor. */
  mode?: "tutor" | "companion";
  /** Companion chats opened from Kids home start with the spoken greeting; the chat screen doesn't. */
  greet?: boolean;
  signal?: AbortSignal;
}

/**
 * Answers one question. Checks run before anything is streamed (and throw
 * TutorInputError); after that the returned stream carries TutorEvents as
 * newline-delimited JSON.
 */
export async function startTutorTurn({ child, question, conversationId, subjectId, mode: requestedMode = "tutor", greet = true, signal }: TutorTurnInput) {
  if (!isTutorConfigured()) throw new TutorInputError(TUTOR_MESSAGES.notSetUp, 503);
  if (!child.grade_id) throw new TutorInputError("Ask a parent to set your class in your profile first.", 400);
  if ((await questionsInLastHour(child.id)) >= QUESTIONS_PER_HOUR) throw new TutorInputError(TUTOR_MESSAGES.rateLimited, 429);

  const admin = createAdminClient();

  // Conversation: continue one of this child's own, or start a new one.
  let conversation = conversationId
    ? (await admin.from("conversations").select("id, subject_id, mode").eq("id", conversationId).eq("child_id", child.id).maybeSingle()).data
    : null;
  if (conversationId && !conversation) throw new TutorInputError(TUTOR_MESSAGES.notFound, 404);
  // A continued chat keeps its own kind; companion chats are stored as 'free_chat'.
  const companion = conversation ? conversation.mode === "free_chat" : requestedMode === "companion";
  const companionState = companion ? await getCompanionState(child) : null;

  const { data: earlier } = conversation
    ? await admin
        .from("conversation_messages")
        .select("role, content")
        .eq("conversation_id", conversation.id)
        .eq("child_id", child.id)
        .in("role", ["user", "assistant"])
        .order("created_at", { ascending: false })
        .limit(HISTORY_MESSAGES)
    : { data: [] as { role: string; content: string }[] };
  // Companion chats open with the companion's greeting (an assistant turn); keep it as context.
  const ordered = (earlier ?? []).reverse() as { role: "user" | "assistant"; content: string }[];
  const opening = !conversation && companionState && greet ? [{ role: "assistant" as const, content: companionState.greeting.spoken }] : [];
  const history = toModelHistory(companion ? withOpeningTurn([...opening, ...ordered]) : ordered);
  const previousQuestion = [...history].reverse().find((m) => m.role === "user")?.content;

  if (!conversation) {
    const { data, error } = await admin
      .from("conversations")
      .insert({
        child_id: child.id,
        mode: companion ? "free_chat" : "tutor",
        title: companion ? `Chat with ${companionState?.companion.name ?? "Echo"}: ${conversationTitle(question)}` : conversationTitle(question),
        subject_id: subjectId ?? null,
      })
      .select("id, subject_id, mode")
      .single();
    if (error || !data) throw new Error(`Could not start a conversation: ${error?.message}`);
    conversation = data;
    if (companionState && greet) {
      // The greeting the child heard, computed here (never sent by the browser), so parents see the whole chat.
      await admin
        .from("conversation_messages")
        .insert({ conversation_id: data.id, child_id: child.id, role: "assistant", content: companionState.greeting.spoken, content_blocks: { greeting: true } });
    }
  }
  const activeConversation = conversation;

  // Sorted for the parent report; worrying messages also notify the parents.
  const classification = classifyMessage(question, { mode: companion ? "companion" : "tutor" });
  const { error: saveError } = await admin.from("conversation_messages").insert({
    conversation_id: activeConversation.id,
    child_id: child.id,
    role: "user",
    content: question,
    content_blocks: { topic: classification.topic, concern: classification.concern, mode: companion ? "companion" : "tutor" },
  });
  if (saveError) throw new Error(`Could not save the question: ${saveError.message}`);
  if (classification.concern) void notifyParents(child, question, classification, activeConversation.id);

  const [profile, bookExcerpts, notes] = await Promise.all([
    getTutorChild(child),
    // Companion small talk ("Good!", "Tiring") needs no book search; questions use keyword search,
    // which is instant and does not use the embedding provider's rate limit.
    companion && question.trim().split(/\s+/).length < 4
      ? Promise.resolve([] as BookExcerpt[])
      : findBookExcerpts(child, retrievalQuery(question, previousQuestion), subjectId ?? activeConversation.subject_id, companion),
    // Study help also looks in the child's own materials (school notes, notebook, worksheets).
    companion ? Promise.resolve([] as BookExcerpt[]) : findFamilyNotes(child, retrievalQuery(question, previousQuestion), 3, subjectId ?? activeConversation.subject_id),
  ]);
  const excerpts = [...bookExcerpts, ...notes];
  const book = buildBookExcerpts(excerpts, await findLinkedVideos(child, excerpts));

  const messages: ChatTurn[] = [
    ...history,
    { role: "user", content: buildQuestionTurn(book.text, question) },
  ];
  // History may end with an unanswered question (a failed earlier turn); merge so roles alternate.
  const merged = toModelHistory(messages);

  const encoder = new TextEncoder();
  const send = (controller: ReadableStreamDefaultController<Uint8Array>, event: TutorEvent) => {
    try {
      controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
    } catch {
      // the child left the page; the answer is still saved below
    }
  };

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      send(controller, { type: "start", conversationId: activeConversation.id, sources: book.sources });
      try {
        // The AI provider is a setting (AI_PROVIDER): Claude, or a free model while testing.
        const message = await streamChat({
          system: companion ? buildCompanionPrompt(profile, companionState?.companion.name ?? "Echo") : buildSystemPrompt(profile),
          messages: merged,
          maxTokens: companion ? 1500 : 4000,
          // Quick, friendly answers matter more than deep reasoning for a study buddy.
          effort: "low",
          signal,
          onText: (text) => send(controller, { type: "text", text }),
        });

        const streamed = message.text;
        // A full decline (even after fallback): replace any partial text with a kind message.
        // The provider declined, or our last check found the reply unsuitable for a child.
        const blocked = message.stopReason === "refusal" ? null : unsafeReply(streamed);
        const declined = message.stopReason === "refusal" || Boolean(blocked);
        if (blocked) void alertParents(child, { title: "A reply was blocked", body: `${child.display_name || child.first_name} asked: "${question.slice(0, 200)}". The AI's answer looked unsuitable (${blocked}), so a safe message was shown instead.`, data: { kind: "reply_blocked", conversation_id: activeConversation.id } });
        const answer = declined || !streamed.trim() ? (declined ? TUTOR_MESSAGES.declined : TUTOR_MESSAGES.failed) : streamed;
        const cited = declined ? [] : citedSourceNumbers(answer, book.sources.length);

        const { data: saved } = await admin
          .from("conversation_messages")
          .insert({
            conversation_id: activeConversation.id,
            child_id: child.id,
            role: "assistant",
            content: answer,
            content_blocks: { sources: book.sources, cited, flagged: declined } as unknown as Json,
            model: `${message.provider}:${message.model}`,
            input_tokens: message.usage.inputTokens,
            output_tokens: message.usage.outputTokens,
            stop_reason: message.stopReason,
          })
          .select("id")
          .single();
        send(controller, { type: "done", messageId: saved?.id ?? null, cited, replaced: answer !== streamed ? answer : undefined });
      } catch (error) {
        if (!signal?.aborted) {
          console.error("[tutor] answer failed:", error instanceof Error ? error.message : error);
          send(controller, { type: "error", message: TUTOR_MESSAGES.failed });
        }
      } finally {
        try {
          controller.close();
        } catch {
          // already closed because the child left the page
        }
      }
    },
  });
}
