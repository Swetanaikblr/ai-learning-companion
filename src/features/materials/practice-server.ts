import "server-only";
import { streamChat } from "@/lib/ai/chat";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database, Json } from "@/types/database";
import { PRACTICE_KINDS, buildJudgePrompt, buildQaPrompt, judgeTurn, parseQa, parseVerdict, quickVerdict, type QaItem, type Verdict } from "./practice";

/*
 * Oral practice, Kids-mode side (admin client, every query scoped to the
 * verified child). Teacher's answers are only sent to the browser after the
 * child has answered.
 */

type ChildRow = Database["public"]["Tables"]["child_profiles"]["Row"];

export class PracticeError extends Error {}

export const ROUND_SIZE = 10;

/** Finds the question/answer pairs in a material's text with the AI (one call). */
export async function extractQa(text: string, grade: number | null): Promise<QaItem[]> {
  const result = await streamChat({ system: buildQaPrompt(grade), messages: [{ role: "user", content: `<notes>\n${text.slice(0, 24_000)}\n</notes>` }], maxTokens: 8000, temperature: 0.2 });
  return parseQa(result.text);
}

/** Loads (and, the first time, works out) the questions of the child's materials. */
async function questionsOf(child: ChildRow, documentIds: string[]) {
  const admin = createAdminClient();
  const { data: docs } = await admin.from("family_documents").select("id, title, document_type, qa, status").eq("child_id", child.id).eq("status", "ready").in("id", documentIds);
  const out: { id: string; title: string; qa: QaItem[] }[] = [];
  for (const d of docs ?? []) {
    let qa = (d.qa ?? null) as QaItem[] | null;
    if (qa === null && PRACTICE_KINDS.includes(d.document_type)) {
      const { data: chunks } = await admin.from("family_document_chunks").select("content").eq("document_id", d.id).eq("family_id", child.family_id).order("chunk_index").limit(40);
      const text = (chunks ?? []).map((c) => c.content).join("\n\n");
      qa = text ? await extractQa(text, child.grade_id).catch(() => null) : [];
      if (qa) await admin.from("family_documents").update({ qa: qa as unknown as Json }).eq("id", d.id);
    }
    out.push({ id: d.id, title: d.title, qa: qa ?? [] });
  }
  return out;
}

/** The child's materials that can be practised, with how many questions each has. */
export async function listPracticeSets(child: ChildRow) {
  const admin = createAdminClient();
  const [{ data: docs }, { data: attempts }] = await Promise.all([
    admin.from("family_documents").select("id, title, collection, document_type, qa, file_paths, subject_id").eq("child_id", child.id).eq("status", "ready").order("created_at", { ascending: false }).limit(100),
    admin.from("practice_attempts").select("id, title, asked, correct, partly, created_at").eq("child_id", child.id).order("created_at", { ascending: false }).limit(5),
  ]);
  const subjectIds = [...new Set((docs ?? []).map((d) => d.subject_id).filter((x): x is string => Boolean(x)))];
  const { data: subjects } = subjectIds.length ? await admin.schema("academic").from("subjects").select("id, name").in("id", subjectIds) : { data: [] as { id: string; name: string }[] };
  const subjectOf = new Map((subjects ?? []).map((x) => [x.id, x.name]));
  const sets = (docs ?? [])
    .filter((d) => d.file_paths.length && PRACTICE_KINDS.includes(d.document_type))
    .map((d) => ({ id: d.id, title: d.title, collection: d.collection, subject: d.subject_id ? subjectOf.get(d.subject_id) ?? null : null, questions: Array.isArray(d.qa) ? d.qa.length : null }))
    .filter((d) => d.questions !== 0);
  // Links the AI couldn't read (e.g. Scribd), so the empty screen can say why.
  const linksOnly = (docs ?? []).filter((d) => !d.file_paths.length).length;
  return { sets, recent: (attempts ?? []).filter((a) => a.asked > 0), linksOnly };
}

/** Starts a round: up to ROUND_SIZE questions from the chosen materials (no answers). */
export async function startPractice(child: ChildRow, documentIds: string[]) {
  const docs = await questionsOf(child, documentIds);
  const all = docs.flatMap((d) => d.qa.map((item, i) => ({ key: `${d.id}:${i}`, q: item.q, docTitle: d.title })));
  if (!all.length) throw new PracticeError("I couldn't find questions in those notes yet. Ask a grown-up to add notes with questions and answers.");
  // A fresh mix each round.
  const round = all
    .map((x) => ({ x, r: Math.random() }))
    .sort((a, b) => a.r - b.r)
    .slice(0, ROUND_SIZE)
    .map(({ x }) => x);
  const title = docs.length === 1 ? docs[0].title : `${docs.length} materials`;
  const { data: attempt, error } = await createAdminClient()
    .from("practice_attempts")
    .insert({ child_id: child.id, document_ids: docs.map((d) => d.id), title: title.slice(0, 200) })
    .select("id")
    .single();
  if (error || !attempt) throw new Error(`Could not start practice: ${error?.message}`);
  return { attemptId: attempt.id, questions: round.map(({ key, q }) => ({ key, q })) };
}

/** Checks one spoken answer against the teacher's answer, and records it in the round. */
export async function checkAnswer(child: ChildRow, attemptId: string, key: string, answer: string, final: boolean) {
  const admin = createAdminClient();
  const [docId, index] = key.split(":");
  const { data: attempt } = await admin.from("practice_attempts").select("id, document_ids, answers, asked, correct, partly").eq("id", attemptId).eq("child_id", child.id).maybeSingle();
  if (!attempt || !attempt.document_ids.includes(docId)) throw new PracticeError("That question isn't in this practice.");
  const { data: doc } = await admin.from("family_documents").select("qa").eq("id", docId).eq("child_id", child.id).maybeSingle();
  const item = ((doc?.qa ?? []) as unknown as QaItem[])[Number(index)];
  if (!item) throw new PracticeError("That question isn't in this practice.");

  let result: { verdict: Verdict; feedback: string; missing: string[] } | null = null;
  const quick = quickVerdict(answer, item.a);
  if (quick === "correct") result = { verdict: "correct", feedback: "That's exactly right!", missing: [] };
  else if (quick === "wrong") result = { verdict: "wrong", feedback: "I didn't hear an answer. Here's what your notes say.", missing: [] };
  for (let attemptNo = 0; attemptNo < 2 && !result; attemptNo++) {
    const res = await streamChat({ system: buildJudgePrompt({ grade: child.grade_id, childName: child.display_name || child.first_name }), messages: [{ role: "user", content: judgeTurn(item.q, item.a, answer) }], maxTokens: 800, temperature: 0.2 });
    result = parseVerdict(res.text);
  }
  if (!result) throw new PracticeError("I couldn't check that just now. Try again!");

  // Only the last try at each question counts in the round.
  if (final || result.verdict === "correct") {
    const answers = [...((attempt.answers ?? []) as unknown as { key: string }[]).filter((a) => a.key !== key), { key, q: item.q, expected: item.a, answer: answer.slice(0, 1000), verdict: result.verdict, feedback: result.feedback }];
    const counted = answers as { verdict: Verdict }[];
    await admin
      .from("practice_attempts")
      .update({ answers: answers as unknown as Json, asked: counted.length, correct: counted.filter((a) => a.verdict === "correct").length, partly: counted.filter((a) => a.verdict === "partly").length })
      .eq("id", attempt.id);
  }
  return { ...result, expected: item.a };
}
