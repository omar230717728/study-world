
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "../lib/supabase";
import "../styles/game.css";

export default function WelcomePage() {
  const navigate = useNavigate();

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleGuestLogin() {
    if (loading) return;

    setLoading(true);
    setError("");

    try {
      // Check if the user already has a session
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError) {
        throw sessionError;
      }

      // Create an anonymous user only if needed
      if (!session) {
        const { error: authError } =
          await supabase.auth.signInAnonymously();

        if (authError) {
          throw authError;
        }
      }

      // Continue to character selection
      navigate("/character");
    } catch (err) {
      console.error("Guest login failed:", err);

      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong. Please try again."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="welcome-screen">
      <section className="welcome-content">
        {/* Decorative corners */}
        <span className="welcome-corner top-left">✦</span>
        <span className="welcome-corner top-right">✦</span>
        <span className="welcome-corner bottom-left">✦</span>
        <span className="welcome-corner bottom-right">✦</span>

        {/* Title */}
        <div className="welcome-heading">
          <span className="welcome-eyebrow">
            ✦ WELCOME TO ✦
          </span>

          <h1 className="welcome-title">
            Study <span>World</span>
          </h1>

          <p className="welcome-description">
            Your cozy place to focus, connect &amp; grow.
          </p>
        </div>

        {/* Login options */}
        <div className="welcome-actions">
          <button
            className="welcome-start"
            type="button"
            onClick={handleGuestLogin}
            disabled={loading}
          >
            {loading
              ? "Entering Study World..."
              : "✦ Continue as Guest ✦"}
          </button>

          <button
            className="welcome-secondary"
            type="button"
            onClick={() => navigate("/login")}
          >
            Sign In
          </button>

          <p className="welcome-register">
            New here?{" "}
            <a href="/signup">Create an Account</a>
          </p>

          {error && (
            <p className="welcome-error" role="alert">
              {error}
            </p>
          )}
        </div>

        <div className="welcome-decoration">
          ✦ ✿ ✦
        </div>
      </section>
    </main>
  );
}
