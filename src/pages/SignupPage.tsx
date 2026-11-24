import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, BookOpen } from "lucide-react";
import { supabase } from "../lib/supabase";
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
  const [error, setError] = useState("");

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (loading) return;
    const cleanEmail = email.trim();
    if (!isValidEmail(cleanEmail)) {
      setError(t("authEmailInvalid"));
      return;
    }
    if (password.length < 6) {
      setError(t("authPasswordHint"));
      return;
    }
    if (password !== confirm) {
      setError(t("authPasswordMismatch"));
      return;
    }
    setLoading(true);
    setError("");
    try {
      const { data, error: signUpError } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
      });
      if (signUpError) {
        const message = signUpError.message || "";
        if (/email.*provider|signup.*disabled|not enabled/i.test(message)) {
          throw new Error(t("authEmailDisabled"));
        }
        throw new Error(message || t("authGenericError"));
      }
      if (!data.session && data.user) {
        // Email confirmation still on in some projects
        setError("Check your email to confirm the account, then sign in.");
        return;
      }
      navigate("/character", { replace: true });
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
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={6}
            />
          </label>
          <label htmlFor="sw-signup-confirm">
            {t("authConfirmPassword")}
            <input
              id="sw-signup-confirm"
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              required
              minLength={6}
            />
          </label>
          <p className="sw-auth-hint">{t("authPasswordHint")}</p>
          {error && <p className="sw-auth-error" role="alert">{error}</p>}
          <button className="sw-auth-submit" type="submit" disabled={loading}>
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
