import { getTest } from "@/features/tests/server";
import { renderAnswerKey, renderQuestionPaper } from "@/features/tests/pdf";
import { requireParent } from "@/lib/auth/parent";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The question paper (?kind=paper) or answer key (?kind=key) as a PDF, for the child's parent only. */
export async function GET(request: Request, { params }: { params: Promise<{ testId: string }> }) {
  const { testId } = await params;
  const url = new URL(request.url);
  const childId = url.searchParams.get("child") ?? "";
  const kind = url.searchParams.get("kind") === "key" ? "key" : "paper";
  if (!UUID.test(testId) || !UUID.test(childId)) return new Response("Not found", { status: 404 });
  const ctx = await requireParent();
  const current = await getTest(ctx, childId, testId);
  if (!current || !current.questions.length) return new Response("Not found", { status: 404 });
  const bytes = kind === "key" ? await renderAnswerKey(current.meta, current.questions) : await renderQuestionPaper(current.meta, current.questions);
  const name = `${current.meta.childName}-${current.meta.subject}-${kind === "key" ? "answer-key" : "question-paper"}.pdf`.replace(/[^\w.-]+/g, "-");
  return new Response(Buffer.from(bytes), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "private, no-store" },
  });
}
