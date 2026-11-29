import { z } from "zod";

export const passwordSchema = z
  .string()
  .min(8, "Use at least 8 characters")
  .max(72, "Use at most 72 characters")
  .regex(/[A-Za-z]/, "Include at least one letter")
  .regex(/[0-9]/, "Include at least one number");

export const signUpSchema = z
  .object({
    fullName: z.string().trim().min(2, "Enter your name").max(80),
    email: z.email("Enter a valid email address").trim().toLowerCase(),
    password: passwordSchema,
    confirmPassword: z.string(),
    familyName: z.string().trim().min(2, "Enter a family name").max(120),
    acceptTerms: z.literal("on", { error: "Please accept the terms to continue" }),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match",
  });

export const signInSchema = z.object({
  email: z.email("Enter a valid email address").trim().toLowerCase(),
  password: z.string().min(1, "Enter your password"),
});

export const forgotPasswordSchema = z.object({
  email: z.email("Enter a valid email address").trim().toLowerCase(),
});

export const resetPasswordSchema = z
  .object({ password: passwordSchema, confirmPassword: z.string() })
  .refine((data) => data.password === data.confirmPassword, { path: ["confirmPassword"], message: "Passwords do not match" });

export const familySchema = z.object({
  familyName: z.string().trim().min(2, "Enter a family name").max(120),
});

/** Only allow same-site relative redirects after login. */
export function safeNextPath(next: unknown, fallback = "/dashboard"): string {
  if (typeof next !== "string" || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) {
    return fallback;
  }
  return next;
}

export type FieldErrors = Partial<Record<string, string[]>>;

export interface FormState {
  error?: string;
  message?: string;
  fieldErrors?: FieldErrors;
  values?: Record<string, string>;
}
