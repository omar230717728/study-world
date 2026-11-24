import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, BookOpen, ClipboardCheck, Sparkles, UsersRound } from "lucide-react";
import { supabase } from "../lib/supabase";
import { usePreferences } from "../components/PreferencesProvider";
import { useT } from "../i18n";
import "../styles/game.css";

export default function WelcomePage() {
  const navigate = useNavigate();
  const { preferences, setPreferences } = usePreferences();
  const t = useT(preferences.language);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const highlights = [
    { icon: BookOpen, title: t("highlightClass"), description: t("highlightClassDesc") },
    { icon: UsersRound, title: t("highlightTogether"), description: t("highlightTogetherDesc") },
    { icon: ClipboardCheck, title: t("highlightProjects"), description: t("highlightProjectsDesc") },
  ];

  async function handleGuestLogin() {
    if (loading) return;
    setLoading(true);
    setError("");
    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      if (!session) {
        const { error: authError } = await supabase.auth.signInAnonymously();
        if (authError) throw authError;
      }
      navigate("/character");
    } catch (err) {
      console.error("Guest login failed:", err);
      setError(err instanceof Error ? err.message : t("guestFailed"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="welcome-screen">
      <div className="welcome-shell">
        <header className="welcome-nav">
          <a className="welcome-brand" href="/" aria-label={`${t("appName")} welcome page`}>
            <span className="welcome-brand-icon"><BookOpen size={22} aria-hidden="true" /></span>
            <span>{t("appName")}<small>{t("cozyTagline")}</small></span>
          </a>
          <nav className="welcome-nav-actions" aria-label="Account">
            <div className="welcome-lang" role="group" aria-label={t("language")}>
              <button
                type="button"
                className={preferences.language === "en" ? "is-active" : undefined}
                aria-pressed={preferences.language === "en"}
                onClick={() => setPreferences({ language: "en" })}
              >
                EN
              </button>
              <button
                type="button"
                className={preferences.language === "tr" ? "is-active" : undefined}
                aria-pressed={preferences.language === "tr"}
                onClick={() => setPreferences({ language: "tr" })}
              >
                TR
              </button>
            </div>
            <button type="button" className="welcome-nav-signin" onClick={() => navigate("/login")}>
              {t("signIn")}
            </button>
          </nav>
        </header>

        <section className="welcome-hero" aria-labelledby="welcome-title">
          <div className="welcome-copy">
            <span className="welcome-eyebrow"><Sparkles size={15} aria-hidden="true" /> {t("welcomeEyebrow")}</span>
            <h1 className="welcome-title" id="welcome-title">
              {t("welcomeTitleBefore")} <span>{t("welcomeTitleAccent")}</span>
            </h1>
            <p className="welcome-description">{t("welcomeDescription")}</p>

            <div className="welcome-actions">
              <button className="welcome-start" type="button" onClick={handleGuestLogin} disabled={loading}>
                {loading ? t("enteringWorld") : <>{t("exploreGuest")} <ArrowRight size={18} aria-hidden="true" /></>}
              </button>
              <p className="welcome-register">
                {t("newHere")} <a href="/signup">{t("createAccount")}</a>
              </p>
              {error && <p className="welcome-error" role="alert">{error}</p>}
            </div>

            <div className="welcome-trust"><span aria-hidden="true">✦</span> {t("trustNote")}</div>
          </div>

          <div className="welcome-scene" aria-label="A cozy pixel-art study room">
            <div className="welcome-scene-glow" />
            <div className="welcome-note welcome-note-top"><Sparkles size={15} aria-hidden="true" /><span>Small steps count</span></div>
            <img className="welcome-character" src="/assets/avatars/avatar-1-large.png" alt="Study World student character" />
            <div className="welcome-scene-card">
              <span className="welcome-scene-icon"><BookOpen size={18} aria-hidden="true" /></span>
              <span><strong>Your next chapter</strong><small>Study, share, and grow together</small></span>
              <span className="welcome-scene-sparkle" aria-hidden="true">✦</span>
            </div>
          </div>
        </section>

        <section className="welcome-highlights" aria-labelledby="welcome-highlights-title">
          <div className="welcome-section-heading">
            <span>{t("madeFor")}</span>
            <h2 id="welcome-highlights-title">{t("everythingNeed")}</h2>
          </div>
          <div className="welcome-feature-grid">
            {highlights.map(({ icon: Icon, title, description }, index) => (
              <article className="welcome-feature" key={title}>
                <span className={`welcome-feature-icon feature-${index + 1}`}><Icon size={21} aria-hidden="true" /></span>
                <div><h3>{title}</h3><p>{description}</p></div>
                <span className="welcome-feature-star" aria-hidden="true">✦</span>
              </article>
            ))}
          </div>
        </section>

        <section className="welcome-how" aria-labelledby="welcome-how-title">
          <div className="welcome-section-heading">
            <span>{t("howItWorksEyebrow")}</span>
            <h2 id="welcome-how-title">{t("howItWorksTitle")}</h2>
            <p className="welcome-how-intro">{t("howItWorksIntro")}</p>
          </div>
          <ol className="welcome-how-steps">
            <li>
              <strong>{t("howStep1Title")}</strong>
              <span>{t("howStep1Body")}</span>
            </li>
            <li>
              <strong>{t("howStep2Title")}</strong>
              <span>{t("howStep2Body")}</span>
            </li>
            <li>
              <strong>{t("howStep3Title")}</strong>
              <span>{t("howStep3Body")}</span>
            </li>
          </ol>
        </section>

        <footer className="welcome-footer">
          <span>{t("appName")}</span><span>Find your focus. Find your people.</span>
        </footer>
      </div>
    </main>
  );
}
