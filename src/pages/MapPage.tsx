import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Check, Crown, Mail, Medal, RefreshCw, Sparkles, Trophy, UserPlus, Users } from "lucide-react";
import { supabase } from "../lib/supabase";
import { usePreferences } from "../components/PreferencesProvider";
import { AppBreadcrumb } from "../components/AppBreadcrumb";
import { useT } from "../i18n";
import "../styles/map.css";

type Learner = {
  learner_rank: number;
  student_id: string;
  nickname: string;
  avatar_id: number;
  xp: number;
  level: number;
  friendship_id: string | null;
  friendship_status: "self" | "friends" | "pending_sent" | "pending_received" | "none";
};

function rankIcon(rank: number) {
  if (rank === 1) return <Crown size={19} aria-hidden="true" />;
  if (rank <= 3) return <Medal size={18} aria-hidden="true" />;
  return <span>{rank}</span>;
}

export default function MapPage() {
  const navigate = useNavigate();
  const { preferences } = usePreferences();
  const t = useT(preferences.language);
  const [learners, setLearners] = useState<Learner[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyStudentId, setBusyStudentId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const loadLeaderboard = useCallback(async (showSpinner = false) => {
    if (showSpinner) setRefreshing(true);
    setError("");
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      navigate("/", { replace: true });
      return;
    }
    const { data, error: loadError } = await supabase.rpc("get_global_learner_leaderboard");
    if (loadError) {
      setError(loadError.message.includes("get_global_learner_leaderboard")
        ? "The world leaderboard needs its Supabase setup. Apply migration 202611210011, then refresh this page."
        : `The leaderboard could not load: ${loadError.message}`);
    } else {
      setLearners((data ?? []) as Learner[]);
    }
    setLoading(false);
    setRefreshing(false);
  }, [navigate]);

  useEffect(() => { void loadLeaderboard(); }, [loadLeaderboard]);

  async function handleFriendAction(learner: Learner) {
    if (busyStudentId) return;
    setBusyStudentId(learner.student_id);
    setError("");
    const result = await supabase.rpc("send_friend_request", { p_addressee_id: learner.student_id });

    if (result.error) {
      setError(result.error.message);
    } else {
      setLearners(current => current.map(item => item.student_id === learner.student_id
        ? { ...item, friendship_status: "pending_sent" }
        : item));
    }
    setBusyStudentId(null);
  }

  const topTen = learners.filter(learner => learner.learner_rank <= 10);
  const myPlace = learners.find(learner => learner.friendship_status === "self" && learner.learner_rank > 10);

  return (
    <main className="sw-map-screen">
      <section className="sw-map-board" aria-labelledby="sw-map-title">
        <AppBreadcrumb items={[{ label: t("crumbHome"), to: "/home" }, { label: t("crumbMap") }]} />
        <header className="sw-map-header">
          <button className="sw-map-back" type="button" onClick={() => navigate("/home")}><ArrowLeft size={17} /> {t("backHome")}</button>
          <div className="sw-map-intro">
            <span className="sw-map-eyebrow"><Sparkles size={14} aria-hidden="true" /> {t("mapEyebrow")}</span>
            <h1 id="sw-map-title">{t("mapLeaderboardTitle")}</h1>
            <p>{t("mapIntro")}</p>
          </div>
          <button className="sw-map-refresh" type="button" onClick={() => void loadLeaderboard(true)} disabled={loading || refreshing} aria-label="Refresh leaderboard">
            <RefreshCw size={18} className={refreshing ? "is-spinning" : ""} />
          </button>
        </header>

        <div className="sw-map-banner">
          <span className="sw-map-banner-icon"><Trophy size={23} aria-hidden="true" /></span>
          <span><strong>{t("mapTopTen")}</strong><small>{t("mapTopTenSub")}</small></span>
          <span className="sw-map-banner-count"><Users size={15} aria-hidden="true" /> {t("mapGlobal")}</span>
        </div>

        {error && <p className="sw-map-error" role="alert">{error}</p>}
        {loading ? <div className="sw-map-loading" role="status">✦ {t("mapLoading")}</div>
          : topTen.length === 0 ? <div className="sw-map-empty"><Trophy size={30} /><strong>{t("mapEmptyTitle")}</strong><span>{t("mapEmptyBody")}</span></div>
            : <ol className="sw-map-list" aria-label="Top ten learners">
              {topTen.map(learner => (
                <li className={`sw-map-learner rank-${Math.min(learner.learner_rank, 3)}${learner.friendship_status === "self" ? " is-you" : ""}`} key={learner.student_id}>
                  <span className="sw-map-rank" aria-label={`Rank ${learner.learner_rank}`}>{rankIcon(learner.learner_rank)}</span>
                  <img className="sw-map-avatar" src={`/assets/avatars/portrait-${learner.avatar_id}.png`} alt="" />
                  <span className="sw-map-learner-info"><strong>{learner.nickname}{learner.friendship_status === "self" ? <small className="sw-map-you">YOU</small> : null}</strong><small>Level {learner.level}</small></span>
                  <span className="sw-map-xp"><strong>{learner.xp.toLocaleString()}</strong><small>XP</small></span>
                  {learner.friendship_status === "self" ? <span className="sw-map-state is-you-state">Your place</span>
                    : learner.friendship_status === "friends" ? <span className="sw-map-state is-friend"><Check size={14} /> Friends</span>
                      : learner.friendship_status === "pending_sent" ? <span className="sw-map-state is-pending">Pending</span>
                      : learner.friendship_status === "pending_received" ? <button className="sw-map-add is-accept" type="button" onClick={() => navigate("/home")}><Mail size={15} /> Review request</button>
                        : <button className="sw-map-add" type="button" onClick={() => void handleFriendAction(learner)} disabled={busyStudentId === learner.student_id}>
                          {busyStudentId === learner.student_id ? "Please wait…" : <><UserPlus size={15} /> Add friend</>}
                        </button>}
                </li>
              ))}
            </ol>}

        {myPlace && <aside className="sw-map-my-place" aria-label="Your leaderboard rank">
          <span className="sw-map-my-place-label">YOUR PLACE</span>
          <span className="sw-map-my-place-rank">#{myPlace.learner_rank}</span>
          <img src={`/assets/avatars/portrait-${myPlace.avatar_id}.png`} alt="" />
          <span className="sw-map-learner-info"><strong>{myPlace.nickname}</strong><small>Level {myPlace.level}</small></span>
          <span className="sw-map-xp"><strong>{myPlace.xp.toLocaleString()}</strong><small>XP</small></span>
        </aside>}

        <footer className="sw-map-footer">Keep learning at your pace. Every bit of progress counts. <span>✦</span></footer>
      </section>
    </main>
  );
}
