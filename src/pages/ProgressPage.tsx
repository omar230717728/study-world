import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, BookOpenCheck, CalendarDays, Clock3, Crown, Flame, RefreshCw, Sparkles, Users } from "lucide-react";
import { supabase } from "../lib/supabase";
import "../styles/progress.css";

type FriendProgress = { rank: number; nickname: string; avatar_id: number; level: number; xp: number };
type DayProgress = { date: string; focused_seconds: number };
type ProgressData = {
  xp: number;
  level: number;
  streak_days: number;
  total_focused_seconds: number;
  quizzes_completed: number;
  week: DayProgress[];
  friends: FriendProgress[];
};

function formatDuration(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours === 0) return `${minutes} min`;
  return minutes ? `${hours} hr ${minutes} min` : `${hours} hr`;
}

export default function ProgressPage() {
  const navigate = useNavigate();
  const [nickname, setNickname] = useState("");
  const [avatarId, setAvatarId] = useState(1);
  const [progress, setProgress] = useState<ProgressData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

  const loadProgress = useCallback(async () => {
    setLoading(true);
    setError("");
    const [{ data: authData, error: authError }, { data, error: progressError }] = await Promise.all([
      supabase.auth.getUser(),
      supabase.rpc("get_my_progress_dashboard", { p_timezone: timezone }),
    ]);
    if (authError || !authData.user) {
      navigate("/", { replace: true });
      return;
    }
    if (progressError) {
      setError(progressError.message);
      setLoading(false);
      return;
    }
    const { data: profile, error: profileError } = await supabase
      .from("profiles").select("nickname, avatar_id").eq("id", authData.user.id).maybeSingle();
    if (profileError) setError(profileError.message);
    else if (profile) { setNickname(profile.nickname); setAvatarId(profile.avatar_id); }
    setProgress(data as ProgressData);
    setLoading(false);
  }, [navigate]);

  useEffect(() => { void loadProgress(); }, [loadProgress]);

  const xpInLevel = progress ? progress.xp % 100 : 0;
  const week = progress?.week ?? [];
  const maxWeekSeconds = Math.max(1, ...week.map(day => day.focused_seconds));

  return (
    <main className="sw-progress-screen">
      <section className="sw-progress-frame" aria-label="Your learning progress">
        <header className="sw-progress-header">
          <button className="sw-progress-back" type="button" onClick={() => navigate("/home")}><ArrowLeft size={19} /> Home</button>
          <div className="sw-progress-title"><span>✦ YOUR JOURNEY ✦</span><h1>Learning Progress</h1><p>A little progress, every time you visit.</p></div>
          <button className="sw-progress-refresh" type="button" onClick={() => void loadProgress()} disabled={loading} aria-label="Refresh progress"><RefreshCw size={18} /></button>
        </header>

        {error && <p className="sw-progress-error" role="alert">{error}</p>}
        {loading ? <p className="sw-progress-loading">✦ Gathering your progress...</p> : progress && (
          <>
            <section className="sw-progress-player">
              <img src={`/assets/avatars/portrait-${avatarId}.png`} alt="" />
              <div className="sw-progress-player-copy"><strong>{nickname}</strong><span>Level {progress.level} · {progress.xp} total XP</span></div>
              <div className="sw-progress-xp" aria-label={`${xpInLevel} of 100 XP to next level`}>
                <span><i style={{ width: `${xpInLevel}%` }} /></span><small>{xpInLevel} / 100 XP to Level {progress.level + 1}</small>
              </div>
            </section>

            <section className="sw-progress-stats" aria-label="Progress summary">
              <article><span className="sw-progress-stat-icon streak"><Flame /></span><small>Study streak</small><strong>{progress.streak_days} {progress.streak_days === 1 ? "day" : "days"}</strong><p>Every visit counts</p></article>
              <article><span className="sw-progress-stat-icon time"><Clock3 /></span><small>Focused study time</small><strong>{formatDuration(progress.total_focused_seconds)}</strong><p>Time from finished sessions</p></article>
              <article><span className="sw-progress-stat-icon quiz"><BookOpenCheck /></span><small>Quizzes completed</small><strong>{progress.quizzes_completed}</strong><p>Retakes count once per quiz</p></article>
            </section>

            <section className="sw-progress-lower">
              <article className="sw-progress-week">
                <div className="sw-progress-section-heading"><div><h2><CalendarDays size={20} /> This Week</h2><p>Your focused study time by day</p></div><span><Sparkles size={15} /> Keep going</span></div>
                <div className="sw-progress-chart" aria-label="Focused study time for the last seven days">
                  {week.map(day => {
                    const height = day.focused_seconds ? Math.max(8, day.focused_seconds / maxWeekSeconds * 100) : 3;
                    return <div className="sw-progress-bar-column" key={day.date} title={`${new Date(`${day.date}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "long" })}: ${formatDuration(day.focused_seconds)}`}>
                      <div className="sw-progress-bar-track"><i style={{ height: `${height}%` }} /></div>
                      <small>{new Date(`${day.date}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "short", timeZone: "UTC" })}</small>
                    </div>;
                  })}
                </div>
                <p className="sw-progress-week-total"><Clock3 size={16} /> {formatDuration(week.reduce((sum, day) => sum + day.focused_seconds, 0))} focused this week</p>
              </article>

              <article className="sw-progress-friends">
                <div className="sw-progress-section-heading"><div><h2><Users size={20} /> Friends</h2><p>Your accepted friends, ranked by XP</p></div><Crown size={20} /></div>
                {progress.friends.length === 0 ? <div className="sw-progress-friends-empty"><Users size={25} /><strong>Your friend board is waiting</strong><span>Add friends from the home screen to see them here.</span></div> :
                  <ol>{progress.friends.map(friend => <li key={`${friend.rank}-${friend.nickname}`}>
                    <b className="sw-progress-rank">{friend.rank}</b>
                    <img src={`/assets/avatars/portrait-${friend.avatar_id}.png`} alt="" />
                    <span className="sw-progress-friend-name">{friend.nickname}</span>
                    <span className="sw-progress-friend-level">Lv. {friend.level}</span>
                    <strong>{friend.xp} XP</strong>
                  </li>)}</ol>}
              </article>
            </section>
          </>
        )}
      </section>
    </main>
  );
}
