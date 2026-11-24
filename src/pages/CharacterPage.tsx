import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { isEmailConfirmed } from "../lib/authGuards";
import { X } from "lucide-react";
import { usePreferences } from "../components/PreferencesProvider";
import { useT } from "../i18n";
import "../styles/character.css";
import "../styles/character-toast.css";

const avatars = Array.from({ length: 8 }, (_, index) => ({
  id: index + 1,
  image: `/assets/avatars/avatar-${index + 1}.png`,
}));

export default function CharacterPage() {
  const navigate = useNavigate();
  const { preferences } = usePreferences();
  const t = useT(preferences.language);
  const [nickname, setNickname] = useState("");
  const [selectedAvatar, setSelectedAvatar] = useState(1);
  const [loading, setLoading] = useState(false);
  const [checkingProfile, setCheckingProfile] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!error) return;
    const timeout = window.setTimeout(() => setError(""), 4000);
    return () => window.clearTimeout(timeout);
  }, [error]);

  useEffect(() => {
    let active = true;
    async function loadProfile() {
      const { data: { user } } = await supabase.auth.getUser();
      if (!active) return;
      if (!user) {
        navigate("/", { replace: true });
        return;
      }
      if (!isEmailConfirmed(user)) {
        await supabase.auth.signOut();
        navigate("/login", { replace: true });
        return;
      }
      const { data } = await supabase
        .from("profiles")
        .select("nickname, avatar_id")
        .eq("id", user.id)
        .maybeSingle();
      if (!active) return;
      if (data) {
        setNickname(data.nickname);
        setSelectedAvatar(data.avatar_id);
      }
      setCheckingProfile(false);
    }
    void loadProfile();
    return () => { active = false; };
  }, [navigate]);

  function changeAvatar(direction: number) {
    setSelectedAvatar((current) => ((current - 1 + direction + 8) % 8) + 1);
  }

  async function handleConfirm() {
    const cleanName = nickname.trim();
    if (cleanName.length < 2 || cleanName.length > 20) {
      setError(t("characterNicknameError"));
      return;
    }
    if (loading) return;
    setLoading(true);
    setError("");
    try {
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError || !user) throw new Error("Please sign in first.");
      const { error: saveError } = await supabase
        .from("profiles")
        .upsert({ id: user.id, nickname: cleanName, avatar_id: selectedAvatar }, { onConflict: "id" });
      if (saveError) {
        if (saveError.code === "23505") {
          throw new Error(t("characterTaken"));
        }
        throw saveError;
      }
      navigate("/home");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save your character.");
    } finally {
      setLoading(false);
    }
  }

  if (checkingProfile) {
    return <main className="character-screen"><p className="character-loading">✦ {t("characterPreparing")}</p></main>;
  }

  return (
    <main className="character-screen">
      {error && (
        <div className="character-toast" role="alert" aria-live="assertive">
          <span className="character-toast-symbol" aria-hidden="true">✦</span>
          <span className="character-toast-message">{error}</span>
          <button type="button" className="character-toast-close" aria-label="Dismiss message" onClick={() => setError("")}>
            <X size={17} />
          </button>
        </div>
      )}
      <section className="character-game-panel">
        <div className="character-decor decor-left">✦ ✧ ✦</div>
        <div className="character-decor decor-right">★ ✧</div>
        <header className="character-title-banner">
          <span>✦</span><h1>{t("characterTitle")}</h1><span>✦</span>
        </header>
        <div className="character-layout">
          <div className="character-showcase">
            <div className="character-preview-area">
              <button type="button" className="character-arrow" onClick={() => changeAvatar(-1)} aria-label="Previous character">‹</button>
              <div className="character-big-avatar">
                <div className="character-sparkles">✦ ✧</div>
                <img src={`/assets/avatars/avatar-${selectedAvatar}.png`} alt={`Character ${selectedAvatar}`} />
                <div className="character-shadow" />
              </div>
              <button type="button" className="character-arrow" onClick={() => changeAvatar(1)} aria-label="Next character">›</button>
            </div>
            <div className="character-pedestal">
              <span className="character-number">Character {selectedAvatar} / 8</span>
              <button type="button" className="character-confirm" onClick={handleConfirm} disabled={loading}>
                {loading ? t("characterSaving") : `✦ ${t("characterConfirm")} ✦`}
              </button>
            </div>
          </div>
          <div className="character-right">
            <div className="character-selection-board">
              <p className="character-board-title">✦ Pick your favorite ✦</p>
              <div className="character-grid">
                {avatars.map((avatar) => (
                  <button key={avatar.id} type="button"
                    className={selectedAvatar === avatar.id ? "avatar-option selected" : "avatar-option"}
                    onClick={() => setSelectedAvatar(avatar.id)}
                    aria-label={`Select character ${avatar.id}`}
                    aria-pressed={selectedAvatar === avatar.id}>
                    <img src={avatar.image} alt="" />
                  </button>
                ))}
              </div>
            </div>
            <div className="character-name-box">
              <label htmlFor="character-nickname">✎ {t("characterNickname")}</label>
              <input id="character-nickname" type="text" placeholder={t("characterNicknamePh")}
                maxLength={20} value={nickname} autoComplete="nickname"
                onChange={(event) => { setNickname(event.target.value); setError(""); }} />
              <p>Choose a name other students will see.</p>
            </div>
          </div>
        </div>
        <footer className="character-footer">✦ {t("characterSubtitle")} ✦</footer>
      </section>
    </main>
  );
}
