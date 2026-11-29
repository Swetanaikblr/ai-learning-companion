import { NextResponse, type NextRequest } from "next/server";
import { safeNextPath } from "@/features/auth/schema";
import { createClient } from "@/lib/supabase/server";

/** Email-confirmation / magic-link landing: exchanges the code for a session. */
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const next = safeNextPath(request.nextUrl.searchParams.get("next"), "/onboarding");

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(next, request.url));
  }
  // An expired password-reset link goes back to asking for a new one.
  if (next === "/reset-password") return NextResponse.redirect(new URL("/forgot-password?error=expired", request.url));
  return NextResponse.redirect(new URL("/login?error=link_expired", request.url));
}
