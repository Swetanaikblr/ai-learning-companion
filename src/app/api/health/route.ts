import { connection, NextResponse } from "next/server";
import { isSupabaseConfigured } from "@/lib/env/client";
import { getIntegrationStatus } from "@/lib/env/server";

/**
 * Liveness check for uptime monitors and deploy verification.
 * Reports which integrations have credentials; never returns secret values.
 */
export async function GET() {
  await connection(); // evaluate at request time, not at build time
  return NextResponse.json({
    status: "ok",
    timestamp: new Date().toISOString(),
    integrations: { supabase: isSupabaseConfigured(), ...getIntegrationStatus() },
  });
}
