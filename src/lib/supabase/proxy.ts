import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { getClientEnv, isSupabaseConfigured } from "@/lib/env/client";
import { CHILD_SESSION_COOKIE, type ChildSessionPayload } from "@/lib/auth/kids-cookies";
import { verifyToken } from "@/lib/auth/signed-token";

/** Parent-only areas: require a Supabase session. */
const PARENT_PREFIXES = ["/dashboard", "/children", "/learn", "/progress", "/tests", "/videos", "/materials", "/apps", "/help", "/settings", "/onboarding"];
/** Platform admin area: requires a session here; admin rights are checked by every page and action. */
const ADMIN_PREFIXES = ["/admin"];
/** Pages for signed-out visitors: signed-in parents go to the dashboard. */
const GUEST_ONLY = ["/login", "/signup", "/forgot-password"];
/** Child-only areas: require a valid Kids-mode session cookie. */
const CHILD_PREFIXES = ["/kids/home", "/kids/tutor", "/kids/watch", "/kids/move", "/kids/study", "/kids/quiz", "/kids/tests", "/kids/draw", "/kids/practice", "/kids/game"];

const matches = (path: string, prefixes: string[]) =>
  prefixes.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));

/**
 * Runs on every request: refreshes the Supabase session cookie and performs
 * optimistic route protection. Pages and actions re-check authorization, and
 * RLS enforces it in the database.
 */
export async function updateSession(request: NextRequest) {
  const path = request.nextUrl.pathname;
  let response = NextResponse.next({ request });

  if (matches(path, CHILD_PREFIXES)) {
    const secret = process.env.CHILD_SESSION_SECRET;
    const session = secret
      ? await verifyToken<ChildSessionPayload>(request.cookies.get(CHILD_SESSION_COOKIE)?.value, secret)
      : null;
    if (!session) return NextResponse.redirect(new URL("/kids", request.url));
    return response;
  }

  if (!isSupabaseConfigured()) return response;

  const env = getClientEnv();
  const supabase = createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
      },
    },
  });

  // Keep this call directly after createServerClient: it validates and refreshes the session.
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub);

  const redirectTo = (pathname: string, next?: string) => {
    const url = request.nextUrl.clone();
    url.pathname = pathname;
    url.search = "";
    if (next) url.searchParams.set("next", next);
    const redirect = NextResponse.redirect(url);
    for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
    return redirect;
  };

  if (!signedIn && (matches(path, PARENT_PREFIXES) || matches(path, ADMIN_PREFIXES))) return redirectTo("/login", path);
  if (signedIn && matches(path, GUEST_ONLY)) return redirectTo("/dashboard");

  return response;
}
