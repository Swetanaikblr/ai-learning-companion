/** Human-readable names for pipeline stages (shared by server and client components). */
export const STAGE_LABELS: Record<string, string> = {
  queued: "Queued",
  upload: "Uploaded",
  extract: "Extracting text",
  ocr: "Running OCR",
  structure: "Finding chapters",
  chunk: "Chunking",
  embed: "Embedding",
  store: "Saving",
  done: "Done",
};

export function stageLabel(stage: string) {
  return STAGE_LABELS[stage] ?? stage;
}
