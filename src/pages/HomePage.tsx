
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell, Settings, Coins } from "lucide-react";
import { supabase } from "../lib/supabase";
import "../styles/home.css";

type Profile = {
  nickname: string;
  avatar_id: number;
  level: number | null;
  xp: number | null;
};

const menuItems = [
  {
    label: "Study Room",
    image: "study-room-button.png",
    route: "/library",
    position: "study",
  },
  {
    label: "World Map",
    image: "world-map-button.png",
    route: "/map",
    position: "map",
  },
  {
    label: "Start Focus",
    image: "start-focus-button.png",
    route: "/focus",
    position: "focus",
  },
];

export default function HomePage() {
  const navigate = useNavigate();

  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    async function loadProfile() {
      try {
        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser();

        if (!active) return;

        if (authError || !user) {
          navigate("/", { replace: true });
          return;
        }

        const { data, error: profileError } = await supabase
          .from("profiles")
          .select("nickname, avatar_id, level, xp")
          .eq("id", user.id)
          .maybeSingle();

        if (!active) return;

        if (profileError) throw profileError;

        if (!data) {
          navigate("/character", { replace: true });
          return;
        }

        setProfile(data);
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : "Unable to load your profile."
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadProfile();

    return () => {
      active = false;
    };
  }, [navigate]);

  if (loading) {
    return (
      <main className="sw-home-screen">
        <p className="sw-status">
          ✦ Entering Study World...
        </p>
      </main>
    );
  }

  if (error || !profile) {
    return (
      <main className="sw-home-screen">
        <div className="sw-error">
          <p>{error || "Profile not found."}</p>
          <button
            type="button"
            onClick={() => navigate("/")}
          >
            Back to Welcome
          </button>
        </div>
      </main>
    );
  }

  const level = profile.level ?? 1;
  const xp = profile.xp ?? 0;
  const xpGoal = 500;
  const safeXp = Math.max(0, Math.min(xp, xpGoal));
  const progress = (safeXp / xpGoal) * 100;

  const avatar =
    `/assets/avatars/avatar-${profile.avatar_id}.png`;

  const largeAvatar =
    `/assets/avatars/avatar-${profile.avatar_id}-large.png`;

  const portrait =
    `/assets/avatars/portrait-${profile.avatar_id}.png`;

  return (
    <main className="sw-home-screen">
      <section
        className="sw-scene"
        aria-label="Study World home"
      >
        {/* TOP BAR */}
        <header className="sw-hud">
          <button
            type="button"
            className="sw-player"
            onClick={() => navigate("/profile")}
            aria-label="Open profile"
          >
            <span className="sw-player-ring">
              <span className="sw-player-portrait">
                <img
                  src={portrait}
                  alt=""
                  className="sw-portrait-image"
                />
              </span>
            </span>

            <span className="sw-player-stats">
              <span className="sw-player-name">
                {profile.nickname}
              </span>

              <span className="sw-player-progress">
                <span className="sw-level">
                  Lv. {level}
                </span>

                <span
                  className="sw-xp-track"
                  role="progressbar"
                  aria-label="Experience points"
                  aria-valuemin={0}
                  aria-valuemax={xpGoal}
                  aria-valuenow={safeXp}
                >
                  <span
                    className="sw-xp-fill"
                    style={{ width: `${progress}%` }}
                  />
                </span>

                <span className="sw-xp-count">
                  {xp}/{xpGoal}
                </span>
              </span>
            </span>
          </button>

          <div className="sw-actions">
            <div
              className="sw-coin-counter"
              title="Coins coming soon"
            >
              <Coins aria-hidden="true" />
              <span>0</span>
            </div>

            <button
              type="button"
              className="sw-icon-button"
              aria-label="Notifications coming soon"
              title="Notifications coming soon"
              disabled
            >
              <Bell aria-hidden="true" />
            </button>

            <button
              type="button"
              className="sw-icon-button"
              aria-label="Open profile settings"
              onClick={() => navigate("/profile")}
            >
              <Settings aria-hidden="true" />
            </button>
          </div>
        </header>

        {/* MAIN CHARACTER */}
        <div className="sw-character">
          <img
            src={largeAvatar}
            alt={`${profile.nickname}'s character`}
            onError={(event) => {
              event.currentTarget.onerror = null;
              event.currentTarget.src = avatar;
            }}
          />
        </div>

        {/* GAME MENU */}
        <nav className="sw-menu" aria-label="Main menu">
          {menuItems.map((item) => (
            <button
              key={item.position}
              type="button"
              className={`sw-game-button sw-${item.position}`}
              onClick={() => navigate(item.route)}
            >
              <img
                src={`/assets/ui/${item.image}`}
                alt=""
              />
              <span>{item.label}</span>
            </button>
          ))}
        </nav>
      </section>
    </main>
  );
}
