import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { isEmailConfirmed } from "../lib/authGuards";
import { usePreferences } from "../components/PreferencesProvider";
import { useT } from "../i18n";
import "../styles/auth.css";

export default function AuthCallbackPage() {
  const navigate = useNavigate();
  const { preferences } = usePreferences();
  const t = useT(preferences.language);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const { data, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) throw sessionError;
        const user = data.session?.user;
        if (!user) {
          setError(t("authGenericError"));
          return;
        }
        if (!isEmailConfirmed(user)) {
          await supabase.auth.signOut();
          if (active) setError(t("authEmailNotConfirmed"));
          return;
        }
        const { data: profile } = await supabase
          .from("profiles")
          .select("id")
          .eq("id", user.id)
          .maybeSingle();
        if (!active) return;
        navigate(profile ? "/home" : "/character", { replace: true });
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : t("authGenericError"));
      }
    })();
    return () => {
      active = false;
    };
  }, [navigate, t]);

  return (
    <main className="sw-auth-screen">
      <section className="sw-auth-card" aria-labelledby="sw-auth-callback-title">
        <h1 id="sw-auth-callback-title">
          {error ? t("authCallbackErrorTitle") : t("authWorking")}
        </h1>
        {!error && <p>{t("authCallbackHint")}</p>}
        {error && (
          <>
            <p className="sw-auth-error" role="alert">{error}</p>
            <div className="sw-auth-links">
              <Link to="/login">{t("signIn")}</Link>
              <Link to="/">{t("authBackWelcome")}</Link>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
