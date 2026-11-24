import type { User } from "@supabase/supabase-js";

/** Anonymous guests may enter without email confirmation. */
export function isAnonymousUser(user: User | null | undefined): boolean {
  return Boolean(user?.is_anonymous);
}

/**
 * Email/password accounts must have a confirmed email before entering the world.
 * OAuth providers (e.g. Google) normally arrive already confirmed.
 */
export function isEmailConfirmed(user: User | null | undefined): boolean {
  if (!user) return false;
  if (user.is_anonymous) return true;
  if (user.email_confirmed_at) return true;
  const providers = (user.app_metadata?.providers as string[] | undefined) ?? [];
  const provider = String(user.app_metadata?.provider ?? "");
  if (provider === "google" || providers.includes("google")) return Boolean(user.email);
  return false;
}

export function authErrorMessage(raw: string, fallback: string): string {
  if (/email not confirmed|confirm your email|not verified/i.test(raw)) {
    return "EMAIL_NOT_CONFIRMED";
  }
  if (/email.*provider|signup.*disabled|not enabled/i.test(raw)) {
    return "EMAIL_DISABLED";
  }
  if (/provider.*not.*enabled|unsupported provider/i.test(raw)) {
    return "GOOGLE_DISABLED";
  }
  return fallback;
}
