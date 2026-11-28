import "server-only";
import { z } from "zod";

/**
 * Server-only secrets. Importing this module from a Client Component fails the
 * build (via `server-only`), so these values can never reach the browser bundle.
 *
 * Validation is lazy: each integration checks only the keys it needs when it is
 * first used, so the app can boot (and build on CI) before every service is set up.
 */
const serverSchema = z.object({
  SUPABASE_SECRET_KEY: z.string().min(1).optional(),
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  ANTHROPIC_MODEL: z.string().min(1).default("claude-opus-5-5"),
  VOYAGE_API_KEY: z.string().min(1).optional(),
  VOYAGE_EMBEDDING_MODEL: z.string().min(1).default("voyage-4"),
  VOYAGE_EMBEDDING_DIMENSIONS: z.coerce.number().int().positive().default(1024),
  // Signs Kids-mode session cookies. 32+ random characters; rotate to sign every child out.
  CHILD_SESSION_SECRET: z.string().min(32, "CHILD_SESSION_SECRET must be at least 32 characters").optional(),
});

export type ServerEnv = z.infer<typeof serverSchema>;

let cached: ServerEnv | undefined;

export function getServerEnv(): ServerEnv {
  if (cached) return cached;
  const parsed = serverSchema.safeParse({
    SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY || undefined,
    ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY || undefined,
    ANTHROPIC_MODEL: process.env.ANTHROPIC_MODEL || undefined,
    VOYAGE_API_KEY: process.env.VOYAGE_API_KEY || undefined,
    VOYAGE_EMBEDDING_MODEL: process.env.VOYAGE_EMBEDDING_MODEL || undefined,
    VOYAGE_EMBEDDING_DIMENSIONS: process.env.VOYAGE_EMBEDDING_DIMENSIONS || undefined,
    CHILD_SESSION_SECRET: process.env.CHILD_SESSION_SECRET || undefined,
  });
  if (!parsed.success) {
    throw new Error(`Invalid server environment variables:\n${z.prettifyError(parsed.error)}`);
  }
  cached = parsed.data;
  return cached;
}

/** Returns the value of a required secret or throws a clear setup error. */
export function requireServerEnv<K extends keyof ServerEnv>(key: K): NonNullable<ServerEnv[K]> {
  const value = getServerEnv()[key];
  if (value === undefined || value === null || value === "") {
    throw new Error(`Missing required environment variable ${String(key)}. Add it to .env.local (see .env.example).`);
  }
  return value as NonNullable<ServerEnv[K]>;
}

/** Which integrations have credentials, without exposing any values. */
export function getIntegrationStatus() {
  const env = getServerEnv();
  return {
    anthropic: Boolean(env.ANTHROPIC_API_KEY),
    voyage: Boolean(env.VOYAGE_API_KEY),
    supabaseAdmin: Boolean(env.SUPABASE_SECRET_KEY),
  };
}
