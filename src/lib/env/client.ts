import { z } from "zod";

/**
 * Public (browser-safe) environment variables.
 *
 * Only `NEXT_PUBLIC_*` values may live here. Next.js inlines them at build time,
 * so each one must be referenced literally (`process.env.NEXT_PUBLIC_X`), never
 * through a dynamic key.
 */
const clientSchema = z.object({
  NEXT_PUBLIC_SITE_URL: z.url().default("http://localhost:3000"),
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
});

export type ClientEnv = z.infer<typeof clientSchema>;

const rawClientEnv = {
  NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL || undefined,
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL || undefined,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || undefined,
};

let cached: ClientEnv | undefined;

/** Validated public env. Throws a readable error naming the missing variables. */
export function getClientEnv(): ClientEnv {
  if (cached) return cached;
  const parsed = clientSchema.safeParse(rawClientEnv);
  if (!parsed.success) {
    throw new Error(`Invalid public environment variables:\n${z.prettifyError(parsed.error)}`);
  }
  cached = parsed.data;
  return cached;
}

/** True when Supabase public settings are present (lets the app run before Supabase is set up). */
export function isSupabaseConfigured(): boolean {
  return clientSchema.safeParse(rawClientEnv).success;
}
