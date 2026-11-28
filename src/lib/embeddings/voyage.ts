import "server-only";
import { VoyageAIClient } from "voyageai";
import { getServerEnv, requireServerEnv } from "@/lib/env/server";

let client: VoyageAIClient | undefined;

function getVoyage(): VoyageAIClient {
  client ??= new VoyageAIClient({ apiKey: requireServerEnv("VOYAGE_API_KEY") });
  return client;
}

/**
 * "document" for content being stored, "query" for a search question.
 * Voyage embeds the two differently, which improves retrieval quality.
 */
export type EmbeddingInputType = "document" | "query";

/**
 * Embed one or more texts with Voyage AI. The output size matches the pgvector
 * column (VOYAGE_EMBEDDING_DIMENSIONS, default 1024); change both together.
 */
export async function embed(texts: string[], inputType: EmbeddingInputType): Promise<number[][]> {
  if (texts.length === 0) return [];
  const env = getServerEnv();
  const response = await getVoyage().embed({
    input: texts,
    model: env.VOYAGE_EMBEDDING_MODEL,
    inputType,
    outputDimension: env.VOYAGE_EMBEDDING_DIMENSIONS,
  });

  const data = [...(response.data ?? [])].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  if (data.length !== texts.length) {
    throw new Error(`Voyage returned ${data.length} embeddings for ${texts.length} inputs`);
  }
  return data.map((item) => item.embedding ?? []);
}

/** pgvector accepts vectors as a "[1,2,3]" literal. */
export function toPgVector(embedding: number[]): string {
  return `[${embedding.join(",")}]`;
}
