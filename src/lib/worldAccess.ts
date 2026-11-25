import type { NavigateFunction } from "react-router-dom";
import type { User } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { isEmailConfirmed } from "./authGuards";

/**
 * Require a signed-in, email-confirmed (or guest/Google) user before world pages.
 * Redirects to Welcome or Login when access is denied.
 */
export async function requireWorldUser(
  navigate: NavigateFunction
): Promise<User | null> {
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    navigate("/", { replace: true });
    return null;
  }

  if (!isEmailConfirmed(user)) {
    await supabase.auth.signOut();
    navigate("/login", { replace: true });
    return null;
  }

  return user;
}
