import "server-only";
import { getServerEnv } from "@/lib/env/server";
import { embed } from "@/lib/embeddings/voyage";
import { createClaudeOcr } from "./ocr-claude";
import { processContentVersion, type PipelineResult } from "./pipeline";
import { createSupabaseContentRepository, createSupabaseContentStorage } from "./supabase-repository";
import type { Embedder } from "./types";

/** Which optional integrations the pipeline can use right now (no secret values). */
export function getIngestionCapabilities() {
  const env = getServerEnv();
  return {
    ocr: Boolean(env.ANTHROPIC_API_KEY),
    embeddings: Boolean(env.VOYAGE_API_KEY),
    embeddingModel: env.VOYAGE_EMBEDDING_MODEL,
  };
}

function createVoyageEmbedder(): Embedder {
  const env = getServerEnv();
  return {
    model: env.VOYAGE_EMBEDDING_MODEL,
    dimensions: env.VOYAGE_EMBEDDING_DIMENSIONS,
    embedDocuments: (texts) => embed(texts, "document"),
  };
}

/** Runs the ingestion pipeline for one uploaded version with the production integrations. */
export async function runContentIngestion(versionId: string): Promise<PipelineResult> {
  const capabilities = getIngestionCapabilities();
  return processContentVersion(versionId, {
    repo: createSupabaseContentRepository(),
    storage: createSupabaseContentStorage(),
    ocr: capabilities.ocr ? createClaudeOcr() : null,
    embedder: capabilities.embeddings ? createVoyageEmbedder() : null,
  });
}
