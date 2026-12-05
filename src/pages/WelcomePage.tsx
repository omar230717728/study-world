import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, BookOpen, ClipboardCheck, Sparkles, UsersRound } from "lucide-react";
import { supabase } from "../lib/supabase";
import { usePreferences } from "../components/PreferencesProvider";
import { PixelStudyScene, StudyWorldLights } from "../components/PixelStudyScene";
import { useT } from "../i18n";
import "../styles/game.css";

export default function WelcomePage() {
  const navigate = useNavigate();
  const { preferences, setPreferences } = usePreferences();
  const t = useT(preferences.language);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const pageRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const page = pageRef.current;
    if (!page || !("IntersectionObserver" in window)) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const items = Array.from(page.querySelectorAll<HTMLElement>("[data-reveal]"));
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        entry.target.classList.toggle("is-visible", entry.isIntersecting);
      });
    }, { threshold: 0.12, rootMargin: "0px 0px -35px 0px" });

    items.forEach((item) => observer.observe(item));
    page.classList.add("welcome-motion-ready");
    return () => {
      observer.disconnect();
      page.classList.remove("welcome-motion-ready");
    };
  }, []);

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
    <main className="welcome-screen" ref={pageRef}>
      <div className="welcome-shell">
        <header className="welcome-nav">
          <Link className="welcome-brand" to="/" aria-label={`${t("appName")} welcome page`}>
            <span className="welcome-brand-icon"><BookOpen size={22} aria-hidden="true" /></span>
            <span>{t("appName")}<small>{t("cozyTagline")}</small></span>
          </Link>
          <nav className="welcome-nav-actions" aria-label={t("welcomeAccountNav")}>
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
          <StudyWorldLights />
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
                {t("newHere")} <Link to="/signup">{t("createAccount")}</Link>
              </p>
              {error && <p className="welcome-error" role="alert">{error}</p>}
            </div>

            <div className="welcome-trust"><span aria-hidden="true">✦</span> {t("trustNote")}</div>
          </div>

          <PixelStudyScene
            characterLabel={t("characterHello")}
            greeting={t("sceneGreeting")}
            note={t("sceneNote")}
            description={t("sceneDescription")}
            title={t("sceneTitle")}
            subtitle={t("sceneSubtitle")}
          />
        </section>

        <section className="welcome-highlights" aria-labelledby="welcome-highlights-title" data-reveal>
          <div className="welcome-section-heading">
            <span>{t("madeFor")}</span>
            <h2 id="welcome-highlights-title">{t("everythingNeed")}</h2>
          </div>
          <div className="welcome-feature-grid">
            {highlights.map(({ icon: Icon, title, description }, index) => (
              <article className="welcome-feature" key={title} data-reveal style={{ "--reveal-delay": `${index * 90}ms` } as CSSProperties}>
                <span className={`welcome-feature-icon feature-${index + 1}`}><Icon size={21} aria-hidden="true" /></span>
                <div><h3>{title}</h3><p>{description}</p></div>
                <span className="welcome-feature-star" aria-hidden="true">✦</span>
              </article>
            ))}
          </div>
        </section>

        <section className="welcome-how" aria-labelledby="welcome-how-title" data-reveal>
          <div className="welcome-section-heading">
            <span>{t("howItWorksEyebrow")}</span>
            <h2 id="welcome-how-title">{t("howItWorksTitle")}</h2>
            <p className="welcome-how-intro">{t("howItWorksIntro")}</p>
          </div>
          <ol className="welcome-how-steps">
            <li data-reveal style={{ "--reveal-delay": "0ms" } as CSSProperties}>
              <strong>{t("howStep1Title")}</strong>
              <span>{t("howStep1Body")}</span>
            </li>
            <li data-reveal style={{ "--reveal-delay": "90ms" } as CSSProperties}>
              <strong>{t("howStep2Title")}</strong>
              <span>{t("howStep2Body")}</span>
            </li>
            <li data-reveal style={{ "--reveal-delay": "180ms" } as CSSProperties}>
              <strong>{t("howStep3Title")}</strong>
              <span>{t("howStep3Body")}</span>
            </li>
          </ol>
        </section>

        <footer className="welcome-footer">
          <span>{t("appName")}</span><span>{t("welcomeFooterTagline")}</span>
        </footer>
      </div>
    </main>
  );
}
