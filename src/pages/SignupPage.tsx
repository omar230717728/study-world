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

export default function SignupPage() {
  const navigate = useNavigate();
  const { preferences } = usePreferences();
  const t = useT(preferences.language);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const [oauthBusy, setOauthBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const passwordRules = [
    { label: t("authPasswordRuleLength"), met: password.length >= 8 },
    { label: t("authPasswordRuleUppercase"), met: /\p{Lu}/u.test(password) },
    { label: t("authPasswordRuleLowercase"), met: /\p{Ll}/u.test(password) },
    { label: t("authPasswordRuleNumber"), met: /\p{N}/u.test(password) },
    { label: t("authPasswordRuleSymbol"), met: /[^\p{L}\p{N}]/u.test(password) },
  ];
  const passwordMeetsPolicy = passwordRules.every(rule => rule.met);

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
    setSuccess("");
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
    if (!passwordMeetsPolicy) {
      setError(t("authPasswordWeak"));
      return;
    }
    if (password !== confirm) {
      setError(t("authPasswordMismatch"));
      return;
    }
    setLoading(true);
    setError("");
    setSuccess("");
    try {
      const { data, error: signUpError } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback`,
        },
      });
      if (signUpError) throw new Error(mapAuthError(signUpError.message));

      // Require email confirmation before entering the world.
      if (data.session && data.user && !isEmailConfirmed(data.user)) {
        await supabase.auth.signOut();
        setSuccess(t("authConfirmEmailSent"));
        return;
      }
      if (!data.session) {
        setSuccess(t("authConfirmEmailSent"));
        return;
      }
      if (data.user && isEmailConfirmed(data.user) && data.session) {
        navigate("/character", { replace: true });
        return;
      }
      setSuccess(t("authConfirmEmailSent"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("authGenericError"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="sw-auth-screen">
      <section className="sw-auth-card" aria-labelledby="sw-signup-title">
        <Link className="sw-auth-back" to="/">
          <ArrowLeft size={18} aria-hidden="true" /> {t("authBackWelcome")}
        </Link>
        <p style={{ display: "flex", alignItems: "center", gap: 8, margin: "0 0 8px", fontWeight: 1000 }}>
          <BookOpen size={20} aria-hidden="true" /> {t("appName")}
        </p>
        <h1 id="sw-signup-title">{t("authSignUpTitle")}</h1>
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
          <label htmlFor="sw-signup-email">
            {t("authEmail")}
            <input
              id="sw-signup-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </label>
          <label htmlFor="sw-signup-password">
            {t("authPassword")}
            <input
              id="sw-signup-password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => { setPassword(e.target.value); setError(""); }}
              required
              minLength={8}
            />
          </label>
          <div className="sw-auth-password-guidance">
            <p className="sw-auth-hint">{t("authPasswordHint")}</p>
            <ul className="sw-auth-password-rules" aria-label={t("authPasswordRequirements")}>
              {passwordRules.map(rule => (
                <li key={rule.label} className={password.length === 0 ? "is-pending" : rule.met ? "is-met" : "is-unmet"}>
                  <span aria-hidden="true">{rule.met ? "✓" : "○"}</span>{rule.label}
                </li>
              ))}
            </ul>
            {password.length > 0 && (
              <p className={`sw-auth-password-status${passwordMeetsPolicy ? " is-strong" : " is-weak"}`} role="status" aria-live="polite">
                {passwordMeetsPolicy ? t("authPasswordStrong") : t("authPasswordWeak")}
              </p>
            )}
          </div>
          <label htmlFor="sw-signup-confirm">
            {t("authConfirmPassword")}
            <input
              id="sw-signup-confirm"
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              required
              minLength={8}
            />
          </label>
          <p className="sw-auth-hint">{t("authSignupConfirmHint")}</p>
          {error && <p className="sw-auth-error" role="alert">{error}</p>}
          {success && <p className="sw-auth-success" role="status">{success}</p>}
          <button className="sw-auth-submit" type="submit" disabled={loading || oauthBusy || Boolean(success)}>
            {loading ? t("authWorking") : t("authSignUpCta")}
          </button>
        </form>
        <div className="sw-auth-links">
          <span>
            {t("authHaveAccount")} <Link to="/login">{t("signIn")}</Link>
          </span>
          <Link to="/">{t("authGuestInstead")}</Link>
        </div>
      </section>
    </main>
  );
}
