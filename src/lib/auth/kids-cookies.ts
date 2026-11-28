/** Cookie names and lifetimes shared by Kids-mode code and the proxy. */
export const KIDS_DEVICE_COOKIE = "alc_kids_device";
export const CHILD_SESSION_COOKIE = "alc_child_session";

export const KIDS_DEVICE_MAX_AGE = 60 * 60 * 24 * 90; // 90 days (matches DB expiry)
export const CHILD_SESSION_MAX_AGE = 60 * 60 * 4; // 4 hours

export interface ChildSessionPayload {
  childId: string;
  familyId: string;
  deviceId: string;
  exp: number;
}

export const kidsCookieOptions = (maxAge: number) => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge,
});
