import { z } from "zod";
import { kidAppSession } from "@/features/kids/settings";
import { notesForPage } from "@/features/materials/search";
import { parseAssessment, type Assessment } from "@/features/study/pages";
import { buildAssessPrompt, buildExplainPrompt, pageTurn } from "@/features/study/prompts";
import { getStudyChapter } from "@/features/study/server";
import { TUTOR_MESSAGES } from "@/features/tutor/prompt";
import { getTutorChild, isTutorConfigured } from "@/features/tutor/service";
import { streamChat } from "@/lib/ai/chat";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/types/database";

export const maxDuration = 120;

const body = z.object({
  chapterId: z.uuid(),
  /** Index into the chapter's pages (0-based). */
  page: z.number().int().min(0).max(500),
  action: z.enum(["explain", "assess"]),
  /** The child's own explanation (assess). */
  answer: z.string().trim().max(4000).optional(),
  /** How much of the page the child read aloud, 0-1 (assess). */
  readCoverage: z.number().min(0).max(1).optional(),
  simpler: z.boolean().optional(),
  conversationId: z.uuid().nullish(),
});

const fail = (message: string, status: number) => Response.json({ error: message }, { status });

/**
 * Chapter study session for Kids mode.
 *   explain: streams a spoken-style explanation of one page (text/plain);
 *   assess:  checks the child's own explanation of a page they read (JSON).
 * The page text always comes from the server (the child's own class), never the browser.
 * Both are saved as a 'revision' conversation so parents see the session.
 */
export async function POST(request: Request) {
  const { session, off } = await kidAppSession("study");
  if (!session) return fail("Please pick your profile again.", 401);
  if (off) return fail("A grown-up has switched this off.", 403);
  if (!isTutorConfigured()) return fail(TUTOR_MESSAGES.notSetUp, 503);
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid request.", 400);
  const input = parsed.data;
  const { child } = session;

  const chapter = await getStudyChapter(child, input.chapterId);
  const page = chapter?.pages[input.page];
  if (!chapter || !page) return fail("That page isn't in your books.", 404);

  const admin = createAdminClient();
  const [profile, { data: prefs }] = await Promise.all([
    getTutorChild(child),
    admin.from("child_preferences").select("companion_name").eq("child_id", child.id).maybeSingle(),
  ]);
  const companionName = prefs?.companion_name ?? "Echo";

  // The session's conversation (one per chapter session), for the parent report.
  let conversationId = input.conversationId ?? null;
  if (conversationId) {
    const { data } = await admin.from("conversations").select("id").eq("id", conversationId).eq("child_id", child.id).maybeSingle();
    conversationId = data?.id ?? null;
  }
  if (!conversationId) {
    const { data } = await admin
      .from("conversations")
      .insert({ child_id: child.id, mode: "revision", title: `Study: Ch ${chapter.number} ${chapter.title}`.slice(0, 200) })
      .select("id")
      .single();
    conversationId = data?.id ?? null;
  }
  const save = (row: { role: "user" | "assistant"; content: string; blocks: Record<string, unknown>; model?: string }) =>
    conversationId
      ? admin.from("conversation_messages").insert({
          conversation_id: conversationId,
          child_id: child.id,
          role: row.role,
          content: row.content,
          content_blocks: row.blocks as Json,
          model: row.model ?? null,
        })
      : Promise.resolve(null);
  const where = { chapter: chapter.number, chapter_title: chapter.title, page: page.page, topics: page.topics };

  if (input.action === "explain") {
    // The child's school notes for this chapter (if a parent added them), used alongside the book.
    const schoolNotes = await notesForPage(child, chapter.id, page.text).catch(() => "");
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const push = (text: string) => {
          try {
            controller.enqueue(encoder.encode(text));
          } catch {
            // the child left the page
          }
        };
        try {
          const result = await streamChat({
            system: buildExplainPrompt(profile, companionName, input.simpler),
            messages: [{ role: "user", content: pageTurn(page.text, `${schoolNotes ? `<school_notes>\n${schoolNotes}\n</school_notes>\n\n` : ""}${input.simpler ? "Please explain this page again, more simply." : "Please explain this page."}`) }],
            maxTokens: 1500,
            signal: request.signal,
            onText: push,
          });
          await save({ role: "assistant", content: result.text, blocks: { study: { ...where, kind: "explain" } }, model: `${result.provider}:${result.model}` });
        } catch (error) {
          if (!request.signal.aborted) {
            console.error("[study] explain failed:", error instanceof Error ? error.message : error);
            push("\n\nOops, I lost my place for a moment. Tap Explain again!");
          }
        } finally {
          try {
            controller.close();
          } catch {
            // already closed
          }
        }
      },
    });
    return new Response(stream, {
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Conversation-Id": conversationId ?? "" },
    });
  }

  // assess
  const answer = input.answer?.trim();
  if (!answer) return fail("Tell me about the page first!", 400);
  let assessment: Assessment | null = null;
  try {
    const result = await streamChat({
      system: buildAssessPrompt(profile, companionName),
      messages: [{ role: "user", content: pageTurn(page.text, `<explanation>\n${answer}\n</explanation>`) }],
      maxTokens: 800,
      signal: request.signal,
    });
    assessment = parseAssessment(result.text);
  } catch (error) {
    console.error("[study] assess failed:", error instanceof Error ? error.message : error);
  }
  assessment ??= { score: 50, verdict: "good", feedback: "Nice explaining! I couldn't check it properly just now, so let's keep going.", missed: [] };

  await save({ role: "user", content: answer, blocks: { topic: "study", concern: null, mode: "study", study: { ...where, kind: "explain_back", read_coverage: input.readCoverage ?? null } } });
  await save({ role: "assistant", content: assessment.feedback, blocks: { study: { ...where, kind: "assessment" }, assessment } });
  return Response.json({ ...assessment, conversationId });
}
