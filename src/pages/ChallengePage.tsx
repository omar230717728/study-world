import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Check, Clock3, FileText, Flame, LockKeyhole, Plus, ShieldCheck, Swords, Users, X } from "lucide-react";
import { supabase } from "../lib/supabase";
import { usePreferences } from "../components/PreferencesProvider";
import { ModalFocusRoot } from "../components/ModalFocusRoot";
import "../styles/challenges.css";

type Challenge = {
  id: string; created_by: string; topic: string; source_name: string; difficulty: "easy" | "medium" | "hard";
  question_count: number; duration_seconds: number; status: string; current_round: number;
  current_contestants: string[]; invite_expires_at: string | null; started_at: string | null;
  deadline_at: string | null; winner_id: string | null; source_deleted: boolean;
  preparation_started_at: string | null; created_at: string;
};
type Friend = { other_user_id: string; nickname: string; avatar_id: number; status: string };
type Member = { user_id: string; nickname: string; avatar_id: number; status: string; final_score: number | null; xp_awarded: number | null; is_winner: boolean };
type Question = { question_index: number; question: string; options: string[] };
type ReviewQuestion = Question & { round_number: number; correct_index: number; explanation: string; selected_index: number | null };
const AI_BASE = import.meta.env.VITE_AI_API_URL || `${window.location.protocol}//${window.location.hostname}:5001`;
function challengeAiRequestError(error: unknown, action: string) {
  if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
    return `${action} is taking longer than expected. Wait a moment, then try again. Your challenge will return to the lobby if exam preparation fails.`;
  }
  if (error instanceof TypeError) {
    return `The AI server connection was lost while ${action.toLowerCase()}. Check that the server is running, then try again. This does not necessarily mean the Gemini key is invalid.`;
  }
  return error instanceof Error ? error.message : `${action} failed. Please try again.`;
}

export default function ChallengePage() {
  const navigate = useNavigate();
  const { challengeId } = useParams();
  const { preferences } = usePreferences();
  const dark = preferences.theme === "dark";
  const [userId, setUserId] = useState<string | null>(null);
  const [challenges, setChallenges] = useState<Challenge[]>([]);
  const [selected, setSelected] = useState<Challenge | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [friends, setFriends] = useState<Friend[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [review, setReview] = useState<ReviewQuestion[]>([]);
  const [answers, setAnswers] = useState<(number | null)[]>([]);
  const [formOpen, setFormOpen] = useState(false);
  const [topic, setTopic] = useState("");
  const [difficulty, setDifficulty] = useState<Challenge["difficulty"]>("medium");
  const [questionCount, setQuestionCount] = useState(5);
  const [duration, setDuration] = useState(300);
  const [file, setFile] = useState<File | null>(null);
  const [geminiKey, setGeminiKey] = useState("");
  const [inviteIds, setInviteIds] = useState<string[]>([]);
  const [remaining, setRemaining] = useState(0);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [questionIndex, setQuestionIndex] = useState(0);
  const [confirmAction, setConfirmAction] = useState<"leave" | "cancel" | "submit" | null>(null);
  const autoSubmittedRound = useRef("");
  const answersLoadedFor = useRef("");
  const answerSaveQueue = useRef<Promise<void>>(Promise.resolve());
  const cleanupRequested = useRef(new Set<string>());
  const recoveryAttempted = useRef(new Set<string>());
  const actionLock = useRef(false);
  const ownMember = members.find(member => member.user_id === userId);

  const loadChallenge = useCallback(async () => {
    if (!challengeId) {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { navigate("/", { replace: true }); return; }
      setUserId(user.id);
      const { data: memberships, error: memberError } = await supabase.from("study_challenge_members")
        .select("challenge_id").eq("user_id", user.id).order("invited_at", { ascending: false }).limit(100);
      if (memberError) { setError(memberError.message); setLoading(false); return; }
      const ids = [...new Set((memberships ?? []).map(row => row.challenge_id))];
      if (!ids.length) setChallenges([]);
      else {
        const { data, error: challengeError } = await supabase.from("study_challenges")
          .select("id, created_by, topic, source_name, difficulty, question_count, duration_seconds, status, current_round, current_contestants, invite_expires_at, started_at, deadline_at, winner_id, source_deleted, preparation_started_at, created_at")
          .in("id", ids).order("created_at", { ascending: false });
        if (challengeError) setError(challengeError.message); else setChallenges((data ?? []) as Challenge[]);
      }
      const { data: friendshipData, error: friendshipError } = await supabase.rpc("get_my_friendships");
      if (friendshipError) setError(friendshipError.message);
      else setFriends(((friendshipData ?? []) as Friend[]).filter(friend => friend.status === "accepted"));
      setLoading(false);
      return;
    }
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { navigate("/", { replace: true }); return; }
    setUserId(user.id);
    const { data: challenge, error: challengeError } = await supabase.from("study_challenges")
      .select("id, created_by, topic, source_name, difficulty, question_count, duration_seconds, status, current_round, current_contestants, invite_expires_at, started_at, deadline_at, winner_id, source_deleted, preparation_started_at, created_at")
      .eq("id", challengeId).maybeSingle();
    if (challengeError || !challenge) { setError(challengeError?.message || "This challenge is unavailable to your account."); setLoading(false); return; }
    let item = challenge as Challenge;
    const preparingTooLong = ["preparing", "preparing_tie"].includes(item.status)
      && Date.now() - new Date(item.preparation_started_at ?? item.created_at).getTime() >= 6 * 60_000;
    if (preparingTooLong && item.created_by === user.id && !recoveryAttempted.current.has(item.id)) {
      recoveryAttempted.current.add(item.id);
      const { data: recoveryResult, error: recoveryError } = await supabase.rpc("recover_study_challenge_preparation", { p_challenge_id: item.id });
      if (recoveryError) setError(`Could not recover this stuck preparation. Apply the latest challenge recovery migration, then refresh: ${recoveryError.message}`);
      else if (recoveryResult === "recovered") {
        setNotice("The exam server did not finish preparing. Your friends are back in the lobby; you can safely start again.");
        const { data: refreshed } = await supabase.from("study_challenges")
          .select("id, created_by, topic, source_name, difficulty, question_count, duration_seconds, status, current_round, current_contestants, invite_expires_at, started_at, deadline_at, winner_id, source_deleted, preparation_started_at, created_at")
          .eq("id", item.id).maybeSingle();
        if (refreshed) item = refreshed as Challenge;
      }
    }
    setSelected(item);
    const { data: roster, error: rosterError } = await supabase.rpc("get_study_challenge_roster", { p_challenge_id: challengeId });
    if (!rosterError) setMembers((roster ?? []) as Member[]);
    if (["active", "tie_pending", "preparing_tie", "finished"].includes(item.status)) {
      const { data: questionData } = await supabase.from("study_challenge_questions").select("question_index, question, options")
        .eq("challenge_id", challengeId).eq("round_number", item.current_round).order("question_index");
      setQuestions((questionData ?? []) as Question[]);
    }
    if (item.status === "active" && item.current_round && item.current_contestants?.includes(user.id)) {
      const answerKey = `${item.id}:${item.current_round}`;
      if (answersLoadedFor.current !== answerKey) {
        answersLoadedFor.current = answerKey;
        const { data: attempt } = await supabase.from("study_challenge_attempts").select("answers, submitted_at")
          .eq("challenge_id", challengeId).eq("user_id", user.id).eq("round_number", item.current_round).maybeSingle();
        if (attempt?.answers) setAnswers(attempt.answers as (number | null)[]);
        else setAnswers(Array(item.question_count).fill(null));
      }
    }
    if (item.status === "finished") {
      const { data: reviewData } = await supabase.rpc("get_study_challenge_review", { p_challenge_id: challengeId });
      setReview((reviewData ?? []) as ReviewQuestion[]);
    }
    if (["finished", "cancelled", "expired"].includes(item.status) && !item.source_deleted && !cleanupRequested.current.has(item.id)) {
      cleanupRequested.current.add(item.id);
      void (async () => {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) return;
        try {
          const response = await fetch(`${AI_BASE}/api/challenges/${item.id}/cleanup`, { method: "POST", headers: { Authorization: `Bearer ${session.access_token}` } });
          if (response.ok) setSelected(current => current?.id === item.id ? { ...current, source_deleted: true } : current);
          else setNotice("Your result is saved. Temporary files will be removed when the AI server retries cleanup.");
        } catch {
          setNotice("Your result is saved. Temporary files will be removed when the AI server is available again.");
        }
      })();
    }
    setLoading(false);
  }, [challengeId, navigate]);

  useEffect(() => {
    setLoading(true); setError(""); setNotice(""); setSelected(null); setMembers([]); setQuestions([]); setAnswers([]);
    void loadChallenge();
  }, [loadChallenge]);
  useEffect(() => {
    if (!challengeId || !selected || !["inviting", "preparing", "active", "tie_pending", "preparing_tie"].includes(selected.status)) return;
    const timer = window.setInterval(() => void loadChallenge(), 3000);
    return () => window.clearInterval(timer);
  }, [challengeId, selected?.status, loadChallenge]);
  useEffect(() => {
    if (!selected?.deadline_at || selected.status !== "active") return;
    const update = () => setRemaining(Math.max(0, Math.ceil((new Date(selected.deadline_at!).getTime() - Date.now()) / 1000)));
    update(); const timer = window.setInterval(update, 1000); return () => window.clearInterval(timer);
  }, [selected?.deadline_at, selected?.status]);
  useEffect(() => { setQuestionIndex(0); }, [selected?.id, selected?.current_round]);
  useEffect(() => {
    if (!selected || selected.status !== "active" || remaining !== 0 || ownMember?.status !== "playing"
      || !selected.deadline_at || Date.now() < new Date(selected.deadline_at).getTime()) return;
    const key = `${selected.id}:${selected.current_round}`;
    if (autoSubmittedRound.current === key) return;
    autoSubmittedRound.current = key;
    void answerSaveQueue.current.catch(() => {}).then(() => supabase.rpc("submit_study_challenge_round", { p_challenge_id: selected.id, p_answers: null }))
      .then(({ error: submitError }) => { if (submitError) setError(submitError.message); else void loadChallenge(); });
  }, [selected, remaining, ownMember?.status, loadChallenge]);

  const contestants = useMemo(() => selected?.current_contestants ?? [], [selected?.current_contestants]);
  const visibleChallenges = useMemo(() => challenges.filter(challenge => !["cancelled", "expired"].includes(challenge.status)), [challenges]);
  const isContestant = !!userId && contestants.includes(userId);
  const waitingToStart = !!selected?.started_at && Date.now() < new Date(selected.started_at).getTime();
  const displayedTime = waitingToStart && selected ? selected.duration_seconds : remaining;
  const formatTime = (seconds: number) => `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  const toggleFriend = (id: string) => setInviteIds(current => current.includes(id) ? current.filter(item => item !== id) : current.length < 4 ? [...current, id] : current);

  async function checkAiServer() {
    try {
      const response = await fetch(`${AI_BASE}/health`, { signal: AbortSignal.timeout(5000) });
      if (response.ok) return;
      const result = await response.json().catch(() => ({}));
      if (result.error) throw new Error(result.error);
    } catch (cause) {
      if (cause instanceof Error && !["TypeError", "AbortError", "TimeoutError"].includes(cause.name)) throw cause;
    }
    throw new Error(`Could not reach the AI server at ${AI_BASE}. Start it with “npm run dev:ai” and check VITE_AI_API_URL. If the app is hosted, add its exact website address to AI_ALLOWED_ORIGINS on the AI server. The challenge is still in its lobby.`);
  }

  async function createChallenge(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(""); setNotice("");
    if (!file || !file.name.toLowerCase().endsWith(".pdf") || (file.type && file.type !== "application/pdf") || file.size > 20 * 1024 * 1024) { setError("Choose a PDF under 20 MB."); return; }
    if (!inviteIds.length) { setError("Choose at least one friend to challenge."); return; }
    if (actionLock.current) return;
    actionLock.current = true;
    setBusy(true);
    let createdId: string | null = null;
    try {
      const { data: id, error: createError } = await supabase.rpc("create_study_challenge_draft", {
        p_topic: topic, p_source_name: file.name, p_difficulty: difficulty, p_question_count: questionCount, p_duration_seconds: duration,
      });
      if (createError) throw createError;
      createdId = id as string;
      const { error: uploadError } = await supabase.storage.from("study-challenge-sources").upload(`${createdId}/source.pdf`, file, { contentType: "application/pdf", upsert: false });
      if (uploadError) throw new Error(`PDF upload failed: ${uploadError.message}`);
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Your sign-in session expired. Please sign in again.");
      const keyResponse = await fetch(`${AI_BASE}/api/challenges/${createdId}/ai-key`, {
        method: "PUT", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ apiKey: geminiKey }),
      });
      const keyResult = await keyResponse.json().catch(() => ({}));
      if (!keyResponse.ok) throw new Error(keyResult.error || "Gemini key could not be validated.");
      const { error: inviteError } = await supabase.rpc("send_study_challenge_invites", { p_challenge_id: createdId, p_invited_user_ids: inviteIds });
      if (inviteError) throw inviteError;
      navigate(`/challenges/${createdId}`);
    } catch (cause) {
      if (createdId) await supabase.rpc("cancel_study_challenge", { p_challenge_id: createdId });
      setError(cause instanceof Error ? cause.message : "Could not create this challenge.");
    } finally { actionLock.current = false; setBusy(false); }
  }

  async function doRpc(name: string, args: Record<string, unknown> = {}) {
    setBusy(true); setError(""); setNotice("");
    const { data, error: rpcError } = await supabase.rpc(name, args);
    if (rpcError) setError(rpcError.message);
    else { setNotice("Saved."); await loadChallenge(); }
    setBusy(false); return rpcError ? null : data;
  }

  async function startExam() {
    if (!selected || actionLock.current) return;
    actionLock.current = true;
    setBusy(true); setError(""); setNotice("Checking the AI server…");
    try {
      await checkAiServer();
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Please sign in again.");
      setNotice("Preparing the same exam for everyone…");
      const response = await fetch(`${AI_BASE}/api/challenges/${selected.id}/start`, { method: "POST", headers: { Authorization: `Bearer ${session.access_token}` }, signal: AbortSignal.timeout(180_000) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "The exam could not be prepared.");
      setNotice("Exam ready. The shared countdown starts in a few seconds."); await loadChallenge();
    } catch (cause) { setError(challengeAiRequestError(cause, "preparing the exam")); setNotice(""); await loadChallenge(); }
    finally { actionLock.current = false; setBusy(false); }
  }

  async function saveAnswer(index: number, answer: number) {
    if (!selected) return;
    const next = [...answers]; next[index] = answer; setAnswers(next);
    const challenge = selected;
    answerSaveQueue.current = answerSaveQueue.current.catch(() => {}).then(async () => {
      const { error: saveError } = await supabase.rpc("save_study_challenge_answers", { p_challenge_id: challenge.id, p_round_number: challenge.current_round, p_answers: next });
      if (saveError) setError(`Answer could not sync: ${saveError.message}`);
    });
    await answerSaveQueue.current;
  }

  async function submitExam() {
    if (!selected || busy) return;
    setBusy(true);
    const { data, error: submitError } = await supabase.rpc("submit_study_challenge_round", { p_challenge_id: selected.id, p_answers: answers });
    if (submitError) setError(submitError.message); else { setNotice(typeof data === "string" && data === "waiting" ? "Your answers are locked. Waiting for the other players…" : "Round submitted."); await loadChallenge(); }
    setBusy(false);
  }

  async function voteTie(agree: boolean) {
    if (!selected || actionLock.current) return;
    actionLock.current = true;
    try {
      const result = await doRpc("vote_study_challenge_tie", { p_challenge_id: selected.id, p_agrees: agree });
      if (result === "all_yes") {
        setBusy(true);
        try {
          await checkAiServer();
          const { data: { session } } = await supabase.auth.getSession();
          if (!session) throw new Error("Please sign in again.");
          const response = await fetch(`${AI_BASE}/api/challenges/${selected.id}/tie-break`, {
            method: "POST", headers: { Authorization: `Bearer ${session.access_token}` },
            signal: AbortSignal.timeout(180_000),
          });
          const payload = await response.json().catch(() => ({}));
          if (!response.ok && response.status !== 409) throw new Error(payload.error || "Tie-break exam could not be prepared.");
          await loadChallenge();
        } catch (cause) { setError(challengeAiRequestError(cause, "preparing the tie-break exam")); }
        finally { setBusy(false); }
      }
    } finally { actionLock.current = false; }
  }

  if (loading) return <main className={`sw-challenge-screen${dark ? " is-dark" : ""}`}><div className="sw-challenge-board">Loading Challenge Room…</div></main>;

  return <main className={`sw-challenge-screen${dark ? " is-dark" : ""}`}>
    <section className="sw-challenge-board">
      <header className="sw-challenge-header">
        <button className="sw-challenge-back" type="button" onClick={() => navigate("/home")}><ArrowLeft size={18}/> Home</button>
        <div className="sw-challenge-title"><span>✦ FRIENDLY COMPETITION ✦</span><h1><Swords aria-hidden="true"/> Challenge Room</h1><p>Study a topic, challenge your friends, and see what you remember.</p></div>
        {!challengeId && <button className="sw-challenge-primary" type="button" onClick={() => { setFormOpen(open => !open); setError(""); }}><Plus size={17}/> Create challenge</button>}
      </header>
      {error && <div role="alert" className="sw-challenge-alert">{error}</div>}{notice && <div className="sw-challenge-notice" role="status">{notice}</div>}

      {!challengeId && <>
        {formOpen && <form className="sw-challenge-form" onSubmit={event => void createChallenge(event)}>
          <div className="sw-challenge-form-heading"><Swords/><div><h2>Set up your challenge</h2><p>Only the generated exam and final review stay with the challenge. Your uploaded PDF is removed after the result.</p></div></div>
          <label>Challenge topic<input value={topic} onChange={event => setTopic(event.target.value)} minLength={2} maxLength={100} required placeholder="e.g. Human input-output channels" /></label>
          <div className="sw-challenge-form-grid">
            <label>Study PDF<input type="file" accept="application/pdf,.pdf" required onChange={event => setFile(event.target.files?.[0] ?? null)} /><small>PDF, up to 20 MB</small></label>
            <label>Gemini API key<input type="password" value={geminiKey} onChange={event => setGeminiKey(event.target.value)} required autoComplete="off" placeholder="Your key is validated and encrypted" /><small><LockKeyhole size={13}/> Encrypted by the AI server; deleted after the challenge.</small></label>
            <label>Difficulty<select value={difficulty} onChange={event => setDifficulty(event.target.value as Challenge["difficulty"])}><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option></select></label>
            <label>Questions<select value={questionCount} onChange={event => setQuestionCount(Number(event.target.value))}><option value={5}>5 questions</option><option value={10}>10 questions</option><option value={15}>15 questions</option></select></label>
            <label>Exam time<select value={duration} onChange={event => setDuration(Number(event.target.value))}><option value={300}>5 minutes</option><option value={600}>10 minutes</option><option value={900}>15 minutes</option></select></label>
          </div>
          <fieldset className="sw-challenge-friends"><legend>Invite friends <span>(choose 1–4)</span></legend>
            {!friends.length ? <p>Add friends first using the people button on Home.</p> : friends.map(friend => <label key={friend.other_user_id} className={inviteIds.includes(friend.other_user_id) ? "is-selected" : ""}>
              <input type="checkbox" checked={inviteIds.includes(friend.other_user_id)} disabled={!inviteIds.includes(friend.other_user_id) && inviteIds.length >= 4} onChange={() => toggleFriend(friend.other_user_id)} />
              <img src={`/assets/avatars/portrait-${friend.avatar_id}.png`} alt=""/><span>{friend.nickname}</span>{inviteIds.includes(friend.other_user_id) && <Check size={16}/>}</label>)}
          </fieldset>
          <div className="sw-challenge-form-actions"><button type="button" className="sw-challenge-secondary" onClick={() => setFormOpen(false)} disabled={busy}>Cancel</button><button className="sw-challenge-primary" disabled={busy || !file || !geminiKey || !topic.trim() || inviteIds.length === 0}>{busy ? "Saving and sending…" : "Create & send invitations"}</button></div>
        </form>}
        <div className="sw-challenge-list-heading"><h2>Your challenges</h2><p>Invitations, upcoming matches, and past results.</p></div>
        {visibleChallenges.length === 0 ? <div className="sw-challenge-empty"><Swords/><h3>No challenges yet</h3><p>Create one and invite friends to take the same timed exam.</p></div> : <div className="sw-challenge-cards">{visibleChallenges.map(challenge => <Link className="sw-challenge-card" key={challenge.id} to={`/challenges/${challenge.id}`}>
          <div className="sw-challenge-card-icon"><Swords/></div><div className="sw-challenge-card-copy"><span className={`sw-challenge-status status-${challenge.status}`}>{challenge.status.replaceAll("_", " ")}</span><h3>{challenge.topic}</h3><p>{challenge.difficulty} · {challenge.question_count} questions · {Math.round(challenge.duration_seconds / 60)} min</p></div><ArrowLeft className="sw-challenge-card-arrow" size={18}/>
        </Link>)}</div>}
      </>}

      {challengeId && selected && <>
        <div className="sw-challenge-detail-top"><div><span className={`sw-challenge-status status-${selected.status}`}>{selected.status.replaceAll("_", " ")}</span><h2>{selected.topic}</h2><p><FileText size={15}/> {selected.source_name} <span>·</span> {selected.difficulty} <span>·</span> {selected.question_count} questions</p></div><div className="sw-challenge-participant-count"><Users/>{members.filter(member => !["declined", "withdrawn"].includes(member.status)).length}/5</div></div>

        {selected.status === "inviting" || selected.status === "preparing" ? <div className="sw-challenge-lobby">
          <div className="sw-challenge-lobby-intro"><Users/><div><h3>Challenge lobby</h3><p>Everyone who wants to play marks ready. The challenger starts when at least one friend is ready.</p></div></div>
          <div className="sw-challenge-roster">{members.map(member => <div className="sw-challenge-player" key={member.user_id}><img src={`/assets/avatars/portrait-${member.avatar_id}.png`} alt=""/><strong>{member.nickname}{member.user_id === userId ? " (you)" : ""}</strong><span className={`member-${member.status}`}>{member.status === "host" ? "Challenger" : member.status}</span></div>)}</div>
          {ownMember?.status === "invited" && <button className="sw-challenge-primary" disabled={busy} onClick={() => void doRpc("respond_to_study_challenge_invite", { p_challenge_id: selected.id, p_accept: true })}>Accept challenge</button>}
          {ownMember && ["host", "accepted"].includes(ownMember.status) && <button className="sw-challenge-primary" disabled={busy} onClick={() => void doRpc("set_study_challenge_ready", { p_challenge_id: selected.id })}>I’m ready</button>}
          {selected.created_by === userId && <button className="sw-challenge-primary" disabled={busy || members.filter(member => member.status === "ready").length < 2 || selected.status === "preparing"} onClick={() => void startExam()}>{selected.status === "preparing" ? "Preparing exam…" : "Start challenge"}</button>}
          {ownMember && ["host", "invited", "accepted", "ready"].includes(ownMember.status) && selected.status === "inviting" && <button className="sw-challenge-secondary" disabled={busy} onClick={() => setConfirmAction(selected.created_by === userId ? "cancel" : "leave")}>{selected.created_by === userId ? "Cancel challenge" : "Decline / leave"}</button>}
        </div> : null}

        {selected.status === "active" && questions.length > 0 && <section className="sw-challenge-exam">
          <div className={`sw-challenge-clock${displayedTime <= 60 && !waitingToStart ? " is-urgent" : ""}`} aria-live="off" aria-label={`Time remaining ${formatTime(displayedTime)}`}><Clock3/><strong>{formatTime(displayedTime)}</strong>{displayedTime <= 60 && !waitingToStart && <Flame className="sw-challenge-flame" aria-hidden="true"/>}<span>Round {selected.current_round}</span></div>
          {waitingToStart && <p className="sw-challenge-countdown">Get ready — the exam begins in {Math.ceil((new Date(selected.started_at!).getTime() - Date.now()) / 1000)} seconds.</p>}
          {!isContestant || ownMember?.status === "withdrawn" ? <p className="sw-challenge-waiting">You’re observing this round. Only active contestants can answer.</p> : ownMember?.status === "submitted" ? <p className="sw-challenge-waiting">Your answers are locked. Waiting for other players or the timer.</p> : <>
            <div className="sw-challenge-progress"><span>Question {questionIndex + 1} of {questions.length}</span><span>{answers.filter(answer => answer !== null && answer !== undefined).length}/{questions.length} answered</span></div>
            <article className="sw-challenge-question"><h3>{questions[questionIndex]?.question}</h3><div>{questions[questionIndex]?.options.map((option, optionIndex) => <button type="button" key={optionIndex} disabled={busy || ownMember?.status === "submitted" || (selected.started_at !== null && Date.now() < new Date(selected.started_at).getTime())} className={`sw-challenge-option${answers[questionIndex] === optionIndex ? " is-chosen" : ""}`} onClick={() => void saveAnswer(questionIndex, optionIndex)}><span>{String.fromCharCode(65 + optionIndex)}</span>{option}</button>)}</div></article>
            <div className="sw-challenge-exam-actions"><button className="sw-challenge-secondary" disabled={busy || questionIndex === 0} onClick={() => setQuestionIndex(index => Math.max(0, index - 1))}>Previous</button><button className="sw-challenge-secondary" disabled={busy || questionIndex >= questions.length - 1} onClick={() => setQuestionIndex(index => Math.min(questions.length - 1, index + 1))}>Next</button><button className="sw-challenge-primary" disabled={busy || (selected.started_at !== null && Date.now() < new Date(selected.started_at).getTime())} onClick={() => setConfirmAction("submit")}>Submit answers</button></div>
          </>}
          {ownMember && ownMember.status !== "withdrawn" && <button className="sw-challenge-leave" onClick={() => setConfirmAction("leave")}>Leave challenge</button>}
        </section>}

        {selected.status === "tie_pending" && isContestant && <section className="sw-challenge-tie"><Swords/><h3>The top score is tied</h3><p>Only the tied players vote. If everyone agrees, a fresh set of questions begins. Up to two extra rounds.</p><div><button className="sw-challenge-primary" disabled={busy} onClick={() => void voteTie(true)}>Continue tie-break</button><button className="sw-challenge-secondary" disabled={busy} onClick={() => void voteTie(false)}>Decline · finish as a draw</button></div></section>}
        {selected.status === "tie_pending" && !isContestant && <div className="sw-challenge-waiting"><p>The tied players are deciding whether to continue.</p></div>}
        {selected.status === "preparing_tie" && <div className="sw-challenge-waiting"><p>Preparing a fresh tie-break exam…</p></div>}
        {selected.status === "finished" && <section className="sw-challenge-results"><div className="sw-challenge-results-title"><ShieldCheck/><div><span>CHALLENGE COMPLETE</span><h3>{selected.winner_id ? `${members.find(member => member.user_id === selected.winner_id)?.nickname ?? "A player"} wins!` : "It’s a draw"}</h3><p>XP is awarded once. The AI server removes the temporary PDF and key after the result.</p></div></div>
          <div className="sw-challenge-roster">{members.filter(member => !["declined", "withdrawn"].includes(member.status)).map(member => <div className="sw-challenge-player" key={member.user_id}><img src={`/assets/avatars/portrait-${member.avatar_id}.png`} alt=""/><strong>{member.nickname}{member.is_winner ? " · Winner" : ""}</strong><span>{member.final_score ?? 0} correct · +{member.xp_awarded ?? 0} XP</span></div>)}</div>
          <h3>Answer review</h3>{review.map(item => <article className="sw-challenge-review" key={`${item.round_number}-${item.question_index}`}><span>Round {item.round_number} · Question {item.question_index + 1}</span><h4>{item.question}</h4><p className="review-your">Your answer: {item.selected_index == null ? "No answer" : item.options[item.selected_index]}</p><p className="review-correct">Correct answer: {item.options[item.correct_index]}</p><p>{item.explanation}</p></article>)}
        </section>}
        {selected.status === "cancelled" && <div className="sw-challenge-empty"><X/><h3>Challenge cancelled</h3><p>The AI server will remove its temporary PDF and key.</p><Link to="/challenges">Back to challenges</Link></div>}
        {selected.status === "expired" && <div className="sw-challenge-empty"><Clock3/><h3>Invitation expired</h3><p>This challenge was not started before its invitation expired.</p><Link to="/challenges">Back to challenges</Link></div>}
        {confirmAction && <div className="sw-challenge-confirm-backdrop" role="presentation"><ModalFocusRoot active className="sw-challenge-confirm" role="alertdialog" aria-labelledby="sw-challenge-confirm-title" onEscape={() => setConfirmAction(null)}><h3 id="sw-challenge-confirm-title">{confirmAction === "cancel" ? "Cancel this challenge?" : confirmAction === "submit" ? "Submit your answers?" : "Leave this challenge?"}</h3><p>{confirmAction === "cancel" ? "Invitations will no longer work. The uploaded PDF and encrypted key will be deleted by the AI server cleanup." : confirmAction === "submit" ? `${answers.filter(answer => answer === null || answer === undefined).length} unanswered questions will count as incorrect. Once submitted, you cannot change your answers.` : "Your answers will not earn XP. Other players can continue, and the last remaining player wins."}</p><div><button className="sw-challenge-secondary" onClick={() => setConfirmAction(null)}>Go back</button><button className="sw-challenge-primary" disabled={busy} onClick={() => { const action = confirmAction; setConfirmAction(null); if (action === "submit") void submitExam(); else void doRpc(action === "cancel" ? "cancel_study_challenge" : "leave_study_challenge", { p_challenge_id: selected.id }); }}>{confirmAction === "cancel" ? "Cancel challenge" : confirmAction === "submit" ? "Submit answers" : "Leave challenge"}</button></div></ModalFocusRoot></div>}
      </>}
      {challengeId && !selected && error && <div className="sw-challenge-empty"><Swords/><h3>Challenge unavailable</h3><p>This invite may have expired, or you may not have access.</p><Link to="/challenges">Back to challenges</Link></div>}
      <footer className="sw-challenge-footnote"><LockKeyhole size={14}/> The challenge exam uses a private answer key; answers appear only after the final result.</footer>
    </section>
  </main>;
}
