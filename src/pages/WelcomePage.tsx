import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, BookOpen, ClipboardCheck, Sparkles, UsersRound } from "lucide-react";
import { supabase } from "../lib/supabase";
import "../styles/game.css";

const highlights = [
  {
    icon: BookOpen,
    title: "Class rooms",
    description: "Keep class PDFs, shared summaries, and quizzes together.",
  },
  {
    icon: UsersRound,
    title: "Study together",
    description: "Invite friends, focus side by side, and take breaks when you need.",
  },
  {
    icon: ClipboardCheck,
    title: "Team projects",
    description: "Turn group assignments into clear tasks and shared progress.",
  },
];

export default function WelcomePage() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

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
      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong. Please try again.",
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="welcome-screen">
      <div className="welcome-shell">
        <header className="welcome-nav">
          <a className="welcome-brand" href="/" aria-label="Study World welcome page">
            <span className="welcome-brand-icon"><BookOpen size={22} aria-hidden="true" /></span>
            <span>Study World<small>Your cozy study space</small></span>
          </a>
          <nav className="welcome-nav-actions" aria-label="Account">
            <span className="welcome-nav-note">A little progress, together</span>
            <button type="button" className="welcome-nav-signin" onClick={() => navigate("/login")}>Sign In</button>
          </nav>
        </header>

        <section className="welcome-hero" aria-labelledby="welcome-title">
          <div className="welcome-copy">
            <span className="welcome-eyebrow"><Sparkles size={15} aria-hidden="true" /> YOUR COZY STUDY WORLD</span>
            <h1 className="welcome-title" id="welcome-title">Make room for <span>better study days.</span></h1>
            <p className="welcome-description">
              Bring your class materials, friends, and team projects into one welcoming place. Focus at your own pace and celebrate each step forward.
            </p>

            <div className="welcome-actions">
              <button className="welcome-start" type="button" onClick={handleGuestLogin} disabled={loading}>
                {loading ? "Entering Study World…" : <>Explore as a guest <ArrowRight size={18} aria-hidden="true" /></>}
              </button>
              <p className="welcome-register">New here? <a href="/signup">Create an account</a></p>
              {error && <p className="welcome-error" role="alert">{error}</p>}
            </div>

            <div className="welcome-trust"><span aria-hidden="true">✦</span> Start exploring at your own pace</div>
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
            <span>MADE FOR THE WAY YOU LEARN</span>
            <h2 id="welcome-highlights-title">Everything you need to move forward</h2>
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

        <footer className="welcome-footer">
          <span>Study World</span><span>Find your focus. Find your people.</span>
        </footer>
      </div>
    </main>
  );
}
