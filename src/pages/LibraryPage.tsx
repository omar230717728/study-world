
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import "../styles/library.css";

type Player = {
  id: string;
  nickname: string;
  avatar_id: number;
  xp: number;
  level: number;
};

type OnlinePlayer = {
  id: string;
  nickname: string;
  avatar_id: number;
};

export default function LibraryPage() {
  const navigate = useNavigate();

  const [me, setMe] = useState<Player | null>(null);
  const [onlinePlayers, setOnlinePlayers] = useState<OnlinePlayer[]>([]);
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    let channel: RealtimeChannel | null = null;

    async function joinLibrary() {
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
          .select("id, nickname, avatar_id, xp, level")
          .eq("id", user.id)
          .single();

        if (!active) return;

        if (profileError || !data) {
          navigate("/character", { replace: true });
          return;
        }

        const player = data as Player;
        setMe(player);

        channel = supabase.channel("study-library", {
          config: {
            presence: {
              key: user.id,
            },
          },
        });

        const currentChannel = channel;

        currentChannel
          .on("presence", { event: "sync" }, () => {
            if (!active) return;

            const state = currentChannel.presenceState();
            const players: OnlinePlayer[] = [];

            for (const presences of Object.values(state)) {
              const presence = presences[0] as
                | {
                    user_id?: string;
                    nickname?: string;
                    avatar_id?: number;
                  }
                | undefined;

              if (
                presence &&
                typeof presence.user_id === "string" &&
                typeof presence.nickname === "string" &&
                typeof presence.avatar_id === "number"
              ) {
                players.push({
                  id: presence.user_id,
                  nickname: presence.nickname,
                  avatar_id: presence.avatar_id,
                });
              }
            }

            setOnlinePlayers(players);
          })
          .subscribe(async (status) => {
            if (!active) return;

            if (status === "SUBSCRIBED") {
              setConnected(true);
              setError("");

              try {
                const trackResult = await currentChannel.track({
                  user_id: player.id,
                  nickname: player.nickname,
                  avatar_id: player.avatar_id,
                });

                if (!active) return;

                if (trackResult !== "ok") {
                  setError(
                    "Could not share your presence. Please try again."
                  );
                }
              } catch (trackError) {
                if (!active) return;

                setError(
                  trackError instanceof Error
                    ? trackError.message
                    : "Could not update your online status."
                );
              }
            }

            if (
              status === "CHANNEL_ERROR" ||
              status === "TIMED_OUT"
            ) {
              setConnected(false);
              setError("Live connection unavailable.");
            }

            if (status === "CLOSED" && active) {
              setConnected(false);
            }
          });
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : "Could not load the library."
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void joinLibrary();

    return () => {
      active = false;

      if (channel) {
        void supabase.removeChannel(channel);
      }
    };
  }, [navigate]);

  if (loading) {
    return (
      <main className="study-world-page">
        <p className="library-loading">
          ✦ Entering Study World...
        </p>
      </main>
    );
  }

  if (!me) {
    return (
      <main className="study-world-page">
        <p className="library-loading" role="alert">
          {error || "Unable to load your character."}
        </p>
      </main>
    );
  }

  const others = onlinePlayers.filter(
    (player) => player.id !== me.id
  );

  const visiblePlayers = [me, ...others].slice(0, 12);

  return (
    <main className="study-world-page">
      <div className="game-layout">
        <header className="game-topbar">
          <div className="game-brand">
            <span className="game-brand-icon">📖</span>

            <div>
              <strong>Study World</strong>
              <small>Your cozy study adventure</small>
            </div>
          </div>

          <div className="game-top-stats">
            <span className="game-stat">
              ⭐ Lv. {me.level}
            </span>

            <span className="game-stat">
              🪙 {me.xp} XP
            </span>

            <span className="game-stat online">
              ● {connected ? onlinePlayers.length : "—"} Online
            </span>
          </div>
        </header>

        <section className="game-room">
          <div className="game-room-header">
            <div className="room-name">
              <span>✦ STUDY ROOM ✦</span>
              <h1>Cozy Library</h1>
            </div>

            <button
              className="game-map-button"
              onClick={() => navigate("/map")}
              type="button"
            >
              🗺️ World Map
            </button>
          </div>

          <div className="game-scene">
            <div className="scene-top-ui">
              <span className="scene-room-badge">
                📚 Study Room
              </span>

              <button
                className="scene-timer"
                type="button"
                onClick={() => navigate("/focus")}
              >
                ⏱ 25:00 <span>▶</span>
              </button>

              <span className="scene-online">
                🟢 {onlinePlayers.length} Online
              </span>
            </div>

            <div className="scene-characters">
              {visiblePlayers.map((player) => (
                <div
                  className={
                    player.id === me.id
                      ? "scene-character is-me"
                      : "scene-character"
                  }
                  key={player.id}
                >
                  <img
                    src={`/assets/avatars/avatar-${player.avatar_id}.png`}
                    alt=""
                  />

                  <span>
                    {player.nickname}
                    {player.id === me.id ? " ★" : ""}
                  </span>
                </div>
              ))}
            </div>

            <div className="scene-bottom-ui">
              <button
                type="button"
                onClick={() => navigate("/library")}
              >
                📚 Study Room
              </button>

              <button
                type="button"
                onClick={() => navigate("/profile")}
              >
                🏠 My Room
              </button>

              <button
                type="button"
                onClick={() => navigate("/map")}
              >
                🌍 World Map
              </button>

              <span className="scene-friends">
                👥 {others.length} Friends Here
              </span>
            </div>
          </div>

          <div className="game-room-footer">
            <div>
              <strong>
                ✦ Welcome back, {me.nickname}!
              </strong>

              <p>
                {others.length === 0
                  ? "A quiet library today. Invite a friend to study!"
                  : `You're studying alongside ${others.length} other student${others.length === 1 ? "" : "s"}!`}
              </p>
            </div>

            <button
              className="game-focus-btn"
              type="button"
              onClick={() => navigate("/focus")}
            >
              ✨ Start Studying
            </button>
          </div>
        </section>

        <nav
          className="game-bottom-nav"
          aria-label="Main navigation"
        >
          <button onClick={() => navigate("/library")}>
            📚 <span>Study Room</span>
          </button>

          <button onClick={() => navigate("/map")}>
            🗺️ <span>World Map</span>
          </button>

          <button onClick={() => navigate("/focus")}>
            ⏱️ <span>Focus</span>
          </button>

          <button onClick={() => navigate("/profile")}>
            👤 <span>Profile</span>
          </button>
        </nav>

        {error && (
          <p className="game-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </main>
  );
}
