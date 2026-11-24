import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, BookOpen } from "lucide-react";
import { supabase } from "../lib/supabase";
import { authErrorMessage, isEmailConfirmed } from "../lib/authGuards";
import { usePreferences } from "../components/PreferencesProvider";
import { useT } from "../i18n";
import "../styles/auth.css";

function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export default function LoginPage() {
  const navigate = useNavigate();
  const { preferences } = usePreferences();
  const t = useT(preferences.language);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [oauthBusy, setOauthBusy] = useState(false);
  const [error, setError] = useState("");

  function mapAuthError(raw: string) {
    const code = authErrorMessage(raw, "GENERIC");
    if (code === "EMAIL_NOT_CONFIRMED") return t("authEmailNotConfirmed");
    if (code === "EMAIL_DISABLED") return t("authEmailDisabled");
    if (code === "GOOGLE_DISABLED") return t("authGoogleDisabled");
    return raw || t("authGenericError");
  }

  async function handleGoogle() {
    if (oauthBusy || loading) return;
    setOauthBusy(true);
    setError("");
    try {
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
        },
      });
      if (oauthError) throw new Error(mapAuthError(oauthError.message));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("authGenericError"));
      setOauthBusy(false);
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (loading || oauthBusy) return;
    const cleanEmail = email.trim();
    if (!isValidEmail(cleanEmail)) {
      setError(t("authEmailInvalid"));
      return;
    }
    if (password.length < 6) {
      setError(t("authPasswordHint"));
      return;
    }
    setLoading(true);
    setError("");
    try {
      const { data, error: signInError } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });
      if (signInError) throw new Error(mapAuthError(signInError.message));
      const user = data.user;
      if (!user) throw new Error(t("authGenericError"));
      if (!isEmailConfirmed(user)) {
        await supabase.auth.signOut();
        throw new Error(t("authEmailNotConfirmed"));
      }
      const { data: profile } = await supabase
        .from("profiles")
        .select("id")
        .eq("id", user.id)
        .maybeSingle();
      navigate(profile ? "/home" : "/character", { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : t("authGenericError"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="sw-auth-screen">
      <section className="sw-auth-card" aria-labelledby="sw-login-title">
        <Link className="sw-auth-back" to="/">
          <ArrowLeft size={18} aria-hidden="true" /> {t("authBackWelcome")}
        </Link>
        <p style={{ display: "flex", alignItems: "center", gap: 8, margin: "0 0 8px", fontWeight: 1000 }}>
          <BookOpen size={20} aria-hidden="true" /> {t("appName")}
        </p>
        <h1 id="sw-login-title">{t("authSignInTitle")}</h1>
        <p>{t("cozyTagline")}</p>
        <button
          type="button"
          className="sw-auth-google"
          onClick={() => void handleGoogle()}
          disabled={loading || oauthBusy}
        >
          {oauthBusy ? t("authWorking") : t("authGoogleCta")}
        </button>
        <p className="sw-auth-divider" role="separator">{t("authOrEmail")}</p>
        <form className="sw-auth-form" onSubmit={handleSubmit} noValidate>
          <label htmlFor="sw-login-email">
            {t("authEmail")}
            <input
              id="sw-login-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </label>
          <label htmlFor="sw-login-password">
            {t("authPassword")}
            <input
              id="sw-login-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={6}
            />
          </label>
          <p className="sw-auth-hint">{t("authPasswordHint")}</p>
          {error && <p className="sw-auth-error" role="alert">{error}</p>}
          <button className="sw-auth-submit" type="submit" disabled={loading || oauthBusy}>
            {loading ? t("authWorking") : t("authSignInCta")}
          </button>
        </form>
        <div className="sw-auth-links">
          <span>
            {t("authNoAccount")} <Link to="/signup">{t("createAccount")}</Link>
          </span>
          <Link to="/">{t("authGuestInstead")}</Link>
        </div>
      </section>
    </main>
  );
}
