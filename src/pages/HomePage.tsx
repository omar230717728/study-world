import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Bell, Settings, Coins, Coffee, CheckCheck, X, Users, UserPlus, Search, Check, Heart, Mail, Swords } from "lucide-react";
import { supabase } from "../lib/supabase";
import { isEmailConfirmed } from "../lib/authGuards";
import { UndoToast, type UndoToastState } from "../components/UndoToast";
import { ModalFocusRoot } from "../components/ModalFocusRoot";
import { usePreferences } from "../components/PreferencesProvider";
import { StudyWorldLights } from "../components/PixelStudyScene";
import { useT } from "../i18n";
import "../styles/home.css";
import "../styles/home-notifications.css";
import "../styles/home-friends.css";
import "../styles/home-study-together.css";

type Profile = { nickname: string; avatar_id: number };
type StudentRewards = { coins: number; xp: number; level: number };
type StudentNotification = {
  id: string;
  user_id: string;
  type: string;
  message: string;
  is_read: boolean;
  created_at: string;
};

type FriendRow = {
  id: string;
  other_user_id: string;
  nickname: string;
  avatar_id: number;
  requester_id: string;
  addressee_id: string;
  status: "pending" | "accepted" | "rejected";
  created_at: string;
};
type SearchStudent = { student_id: string; nickname: string; avatar_id: number };
type FriendTab = "friends" | "requests" | "search";

const menuItemDefs = [
  { labelKey: "homeMenuRooms" as const, hintKey: "homeMenuRoomsHint" as const, image: "study-room-button.png", darkImage: "study-room-button-dark.png", route: "/rooms", position: "study" },
  { labelKey: "homeMenuProjects" as const, hintKey: "homeMenuProjectsHint" as const, image: "study-room-button.png", darkImage: "study-room-button-dark.png", route: "/projects", position: "project" },
  { labelKey: "homeMenuTogether" as const, hintKey: "homeMenuTogetherHint" as const, image: "study-room-button.png", darkImage: "study-room-button-dark.png", route: "/challenges", position: "together" },
  { labelKey: "homeMenuMap" as const, hintKey: "homeMenuMapHint" as const, image: "world-map-button.png", darkImage: "world-map-button-dark.png", route: "/map", position: "map" },
];

export default function HomePage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { preferences } = usePreferences();
  const t = useT(preferences.language);
  const [showShortcutHelp, setShowShortcutHelp] = useState(false);
  const [undoToast, setUndoToast] = useState<UndoToastState>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [rewards, setRewards] = useState<StudentRewards>({ coins: 0, xp: 0, level: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notifications, setNotifications] = useState<StudentNotification[]>([]);
  const [showNotifications, setShowNotifications] = useState(false);
  const [notificationError, setNotificationError] = useState("");
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [markingRead, setMarkingRead] = useState(false);
  const [inviteActionId, setInviteActionId] = useState<string | null>(null);
  const notificationsRef = useRef<HTMLDivElement | null>(null);
  const friendsRef = useRef<HTMLDivElement | null>(null);
  const [showFriends, setShowFriends] = useState(false);
  const [friendTab, setFriendTab] = useState<FriendTab>("friends");
  const [friendRows, setFriendRows] = useState<FriendRow[]>([]);
  const [friendsLoading, setFriendsLoading] = useState(false);
  const [friendsError, setFriendsError] = useState("");
  const [friendsNotice, setFriendsNotice] = useState("");
  const [friendBusy, setFriendBusy] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [searchResults, setSearchResults] = useState<SearchStudent[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [showStudyTogether, setShowStudyTogether] = useState(false);
  const [selectedStudyFriends, setSelectedStudyFriends] = useState<string[]>([]);
  const [togetherBusy, setTogetherBusy] = useState(false);
  const [togetherError, setTogetherError] = useState("");
  const [pendingTogetherAction, setPendingTogetherAction] = useState<{ kind: "create"; friends: string[] } | { kind: "join"; roomId: number } | null>(null);

  useEffect(() => {
    let active = true;
    async function loadProfile() {
      try {
        const { data: { user }, error: authError } = await supabase.auth.getUser();
        if (!active) return;
        if (authError || !user) { navigate("/", { replace: true }); return; }
        if (!isEmailConfirmed(user)) {
          await supabase.auth.signOut();
          navigate("/login", { replace: true });
          return;
        }
        setUserId(user.id);
        const { data, error: profileError } = await supabase
          .from("profiles").select("nickname, avatar_id").eq("id", user.id).maybeSingle();
        if (!active) return;
        if (profileError) throw profileError;
        if (!data) { navigate("/character", { replace: true }); return; }
        setProfile(data);
        const { data: rewardsData, error: rewardsError } = await supabase
          .from("student_rewards").select("coins, xp, level").eq("user_id", user.id).maybeSingle();
        if (!active) return;
        if (rewardsError) throw rewardsError;
        if (rewardsData) setRewards({ coins: rewardsData.coins, xp: rewardsData.xp, level: rewardsData.level });
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Unable to load your profile.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadProfile();
    return () => { active = false; };
  }, [navigate]);

  const loadNotifications = useCallback(async (showSpinner = false) => {
    if (!userId) return;
    if (showSpinner) setNotificationsLoading(true);
    const { data, error: fetchError } = await supabase
      .from("student_notifications")
      .select("id, user_id, type, message, is_read, created_at")
      .eq("user_id", userId)
      .eq("is_read", false)
      .order("created_at", { ascending: false })
      .limit(50);
    if (fetchError) setNotificationError(fetchError.message);
    else { setNotifications((data ?? []) as StudentNotification[]); setNotificationError(""); }
    if (showSpinner) setNotificationsLoading(false);
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    void loadNotifications(true);
    const channel = supabase.channel(`home-notifications-${userId}`)
      .on("postgres_changes", {
        event: "*", schema: "public", table: "student_notifications", filter: `user_id=eq.${userId}`,
      }, () => { void loadNotifications(); })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [userId, loadNotifications]);

  const loadFriends = useCallback(async () => {
    if (!userId) return;
    setFriendsLoading(true);
    const { data, error: fetchError } = await supabase.rpc("get_my_friendships");
    if (fetchError) setFriendsError(fetchError.message);
    else { setFriendRows((data ?? []) as FriendRow[]); setFriendsError(""); }
    setFriendsLoading(false);
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    void loadFriends();
    // Refresh after a new request/acceptance notification arrives.
    const channel = supabase.channel(`home-friends-refresh-${userId}`)
      .on("postgres_changes", {
        event: "INSERT", schema: "public", table: "student_notifications", filter: `user_id=eq.${userId}`,
      }, () => { void loadFriends(); })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [userId, loadFriends]);

  useEffect(() => {
    const panel = searchParams.get("panel");
    if (panel === "friends" || panel === "requests") {
      setShowNotifications(false);
      setShowFriends(true);
      setFriendTab(panel === "requests" ? "requests" : "friends");
      const next = new URLSearchParams(searchParams);
      next.delete("panel");
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    if (!showFriends) return;
    void loadFriends();
    function onPointerDown(event: PointerEvent) {
      if (friendsRef.current && !friendsRef.current.contains(event.target as Node)) setShowFriends(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setShowFriends(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [showFriends, loadFriends]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const typing = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);
      if (typing) return;
      if (event.key === "?" || (event.shiftKey && event.key === "/")) {
        event.preventDefault();
        setShowShortcutHelp(true);
      }
      if (event.key === "Escape") setShowShortcutHelp(false);
      if (event.altKey && !event.shiftKey && !event.ctrlKey && !event.metaKey) {
        if (event.key === "1") { event.preventDefault(); navigate("/rooms"); }
        if (event.key === "2") { event.preventDefault(); navigate("/projects"); }
        if (event.key === "3") { event.preventDefault(); navigate("/map"); }
        if (event.key === "4") { event.preventDefault(); navigate("/progress"); }
        if (event.key === "5") { event.preventDefault(); navigate("/settings"); }
        if (event.key === "f" || event.key === "F") {
          event.preventDefault();
          setShowNotifications(false);
          setShowFriends(true);
        }
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [navigate]);

  useEffect(() => {
    if (!showFriends || friendTab !== "search" || searchTerm.trim().length < 2) {
      setSearchResults([]);
      setSearchLoading(false);
      return;
    }
    let cancelled = false;
    const timeout = window.setTimeout(async () => {
      setSearchLoading(true);
      const { data, error: searchError } = await supabase.rpc("find_students_by_nickname", { p_query: searchTerm.trim() });
      if (cancelled) return;
      if (searchError) setFriendsError(searchError.message);
      else { setSearchResults((data ?? []) as SearchStudent[]); setFriendsError(""); }
      setSearchLoading(false);
    }, 350);
    return () => { cancelled = true; window.clearTimeout(timeout); };
  }, [showFriends, friendTab, searchTerm]);

  async function sendFriendRequest(studentId: string) {
    setFriendBusy(studentId); setFriendsError(""); setFriendsNotice("");
    const { error: sendError } = await supabase.rpc("send_friend_request", { p_addressee_id: studentId });
    if (sendError) setFriendsError(sendError.message);
    else { setFriendsNotice("Friend request sent! 💌"); await loadFriends(); }
    setFriendBusy(null);
  }

  async function respondFriendRequest(requestId: string, accept: boolean) {
    setFriendBusy(requestId); setFriendsError(""); setFriendsNotice("");
    const { error: responseError } = await supabase.rpc("respond_to_friend_request", {
      p_request_id: requestId, p_accept: accept,
    });
    if (responseError) setFriendsError(responseError.message);
    else { setFriendsNotice(accept ? "You're friends now! 💗" : "Request declined."); await loadFriends(); }
    setFriendBusy(null);
  }

  // Never leave an occupied room without explicit confirmation.
  async function requestTogetherAction(action: { kind: "create"; friends: string[] } | { kind: "join"; roomId: number }) {
    if (!userId || togetherBusy) return;
    setTogetherError("");
    setTogetherBusy(true);
    try {
      const [{ data: membership, error: memberError }, { data: activeSession, error: sessionError }] = await Promise.all([
        supabase.from("study_room_members").select("room_id").eq("user_id", userId).maybeSingle(),
        supabase.from("study_sessions").select("id").eq("user_id", userId).is("ended_at", null).maybeSingle(),
      ]);
      if (memberError) throw new Error(`Could not check room membership: ${memberError.message}`);
      if (sessionError) throw new Error(`Could not check your active study timer: ${sessionError.message}`);
      if (membership || activeSession) {
        setPendingTogetherAction(action);
        setShowStudyTogether(false);
        setShowNotifications(false);
      } else {
        await executeTogetherAction(action, false);
      }
    } catch (err) {
      const message = err instanceof Error
        ? err.message
        : typeof err === "object" && err !== null && "message" in err && typeof err.message === "string"
          ? err.message
          : "Could not check your current room. Please try again.";
      console.error("Study Together room check failed:", err);
      setTogetherError(message);
    } finally {
      setTogetherBusy(false);
    }
  }

  async function executeTogetherAction(action: { kind: "create"; friends: string[] } | { kind: "join"; roomId: number }, leaveCurrent: boolean) {
    if (!userId) return;
    setTogetherBusy(true);
    setTogetherError("");
    try {
      // Check capacity before leaving an existing room. The server still
      // performs the final authoritative check when joining.
      if (action.kind === "join") {
        const { count, error: capacityError } = await supabase
          .from("study_room_members")
          .select("user_id", { count: "exact", head: true })
          .eq("room_id", action.roomId);
        if (capacityError) throw capacityError;
        if (count !== null && count >= 3) {
          throw new Error("🥺 This room is full! All 3 seats are taken. Please try again later.");
        }
      }

      if (leaveCurrent) {
        const { data: session, error: sessionError } = await supabase.from("study_sessions")
          .select("id").eq("user_id", userId).is("ended_at", null).maybeSingle();
        if (sessionError) throw sessionError;
      if (session) {
          const { error: stopError } = await supabase.rpc("finish_study_session_for_progress", {
            p_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
          });
          if (stopError) throw stopError;
        }
        const { error: leaveError } = await supabase.rpc("leave_study_room");
        if (leaveError) throw leaveError;
      }
      let nextRoomId: number;
      if (action.kind === "create") {
        const { data, error } = await supabase.rpc("create_private_study_room", { p_friend_ids: action.friends });
        if (error) throw error;
        nextRoomId = Number(data);
      } else {
        const { error } = await supabase.rpc("join_private_study_room", { p_room_id: action.roomId });
        if (error) throw new Error(/room is full/i.test(error.message) ? "🥺 This room is full! All 3 seats are taken. Please try again later." : error.message);
        nextRoomId = action.roomId;
      }
      if (!Number.isSafeInteger(nextRoomId) || nextRoomId < 1) throw new Error("Invalid room ID returned.");
      setPendingTogetherAction(null);
      setShowStudyTogether(false);
      setShowNotifications(false);
      navigate(`/library?roomId=${nextRoomId}`);
    } catch (err) {
      setTogetherError(err instanceof Error ? err.message : "Could not open private room.");
      setPendingTogetherAction(null);
      setShowStudyTogether(true);
    } finally {
      setTogetherBusy(false);
    }
  }

  function toggleStudyFriend(friendId: string) {
    setSelectedStudyFriends(current => current.includes(friendId)
      ? current.filter(id => id !== friendId)
      : current.length < 2 ? [...current, friendId] : current);
  }

  function getInvitedRoomId(message: string): number | null {
    const match = message.match(/\(Room #(\d+)\)/);
    if (!match) return null;
    const id = Number(match[1]);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  }

  function getStudySpaceInviteId(message: string): string | null {
    return message.match(/\[class-room-invite:([0-9a-f-]{36})\]/i)?.[1] ?? null;
  }

  function getProjectRoomInviteId(message: string): string | null {
    return message.match(/\[project-room-invite:([0-9a-f-]{36})\]/i)?.[1] ?? null;
  }

  function getChallengeInviteId(message: string): string | null {
    return message.match(/\[challenge-invite:([0-9a-f-]{36})\]/i)?.[1] ?? null;
  }

  function getNotificationDisplayMessage(message: string) {
    return message
      .replace(/\s*\[class-room-invite:[0-9a-f-]{36}\]/i, "")
      .replace(/\s*\[project-room-invite:[0-9a-f-]{36}\]/i, "")
      .replace(/\s*\[challenge-invite:[0-9a-f-]{36}\]/i, "")
      .replace(/\s*\(Room #\d+\)/i, "")
      .trim();
  }

  async function respondToStudySpaceInvite(notification: StudentNotification, inviteId: string, accept: boolean) {
    if (inviteActionId) return;
    setInviteActionId(inviteId);
    setNotificationError("");
    const { data, error: inviteError } = accept
      ? await supabase.rpc("accept_study_space_invite", { p_invite_id: inviteId })
      : await supabase.rpc("decline_study_space_invite", { p_invite_id: inviteId });
    if (inviteError) {
      setNotificationError(inviteError.message);
      setShowNotifications(true);
      setInviteActionId(null);
      return;
    }
    const relatedNotificationIds = notifications
      .filter(item => getStudySpaceInviteId(item.message) === inviteId)
      .map(item => item.id);
    await markRead(relatedNotificationIds.length ? relatedNotificationIds : [notification.id]);
    if (accept) {
      const roomId = Number(data);
      if (!Number.isSafeInteger(roomId) || roomId < 1) {
        setNotificationError("The invitation was accepted, but its room could not be opened. Refresh your rooms.");
        setShowNotifications(true);
        setInviteActionId(null);
        return;
      }
      navigate(`/rooms/${roomId}`);
    }
    setInviteActionId(null);
  }

  async function respondToProjectRoomInvite(notification: StudentNotification, inviteId: string, accept: boolean) {
    if (inviteActionId) return;
    setInviteActionId(inviteId);
    setNotificationError("");
    const { data: projectId, error: inviteError } = await supabase.rpc("respond_to_project_room_invite", {
      p_invite_id: inviteId, p_accept: accept,
    });
    if (inviteError) {
      setNotificationError(inviteError.message);
      setShowNotifications(true);
      setInviteActionId(null);
      return;
    }
    const relatedIds = notifications.filter(item => getProjectRoomInviteId(item.message) === inviteId).map(item => item.id);
    await markRead(relatedIds.length ? relatedIds : [notification.id]);
    if (accept && typeof projectId === "string") navigate(`/projects/${projectId}`);
    setInviteActionId(null);
  }

  async function respondToChallengeInvite(notification: StudentNotification, challengeId: string, accept: boolean) {
    if (inviteActionId) return;
    setInviteActionId(challengeId); setNotificationError("");
    const { error: inviteError } = await supabase.rpc("respond_to_study_challenge_invite", {
      p_challenge_id: challengeId, p_accept: accept,
    });
    if (inviteError) {
      setNotificationError(inviteError.message); setShowNotifications(true); setInviteActionId(null); return;
    }
    const relatedIds = notifications.filter(item => getChallengeInviteId(item.message) === challengeId).map(item => item.id);
    await markRead(relatedIds.length ? relatedIds : [notification.id]);
    if (accept) navigate(`/challenges/${challengeId}`);
    setInviteActionId(null);
  }

  function openFriends(tab: FriendTab = "friends") {
    setFriendTab(tab); setShowNotifications(false); setShowFriends(true);
    setFriendsError(""); setFriendsNotice("");
  }

  useEffect(() => {
    if (!showNotifications) return;
    function onPointerDown(event: PointerEvent) {
      if (notificationsRef.current && !notificationsRef.current.contains(event.target as Node)) {
        setShowNotifications(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setShowNotifications(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [showNotifications]);

  async function markRead(ids: string[]) {
    if (!userId || !ids.length || markingRead) return;
    setMarkingRead(true);
    const previous = notifications.filter(n => ids.includes(n.id));
    const { error: updateError } = await supabase.from("student_notifications")
      .update({ is_read: true }).eq("user_id", userId).in("id", ids);
    if (updateError) setNotificationError(updateError.message);
    else {
      setNotifications(current => current.filter(n => !ids.includes(n.id)));
      setNotificationError("");
      setUndoToast({
        message: t("homeMarkReadUndo"),
        undoLabel: t("undo"),
        onUndo: () => {
          void (async () => {
            await supabase.from("student_notifications").update({ is_read: false }).eq("user_id", userId).in("id", ids);
            setNotifications(current => {
              const restored = previous.filter(item => !current.some(existing => existing.id === item.id));
              return [...restored, ...current].sort((a, b) => b.created_at.localeCompare(a.created_at));
            });
          })();
        },
      });
    }
    setMarkingRead(false);
  }

  if (loading) return <main className="sw-home-screen"><p className="sw-status">✦ {t("homeEntering")}</p></main>;
  if (error || !profile) return (
    <main className="sw-home-screen"><div className="sw-error">
      <p>{error || t("homeProfileMissing")}</p>
      <button type="button" onClick={() => navigate("/")}>{t("homeBackWelcome")}</button>
    </div></main>
  );

  const level = rewards.level;
  const xpGoal = 100;
  const xp = rewards.xp % xpGoal;
  const safeXp = Math.max(0, Math.min(xp, xpGoal));
  const progress = (safeXp / xpGoal) * 100;
  const avatar = `/assets/avatars/avatar-${profile.avatar_id}.png`;
  const largeAvatar = `/assets/avatars/avatar-${profile.avatar_id}-large.png`;
  const portrait = `/assets/avatars/portrait-${profile.avatar_id}.png`;
  const unreadCount = notifications.filter(n => !n.is_read).length;
  const incomingRequests = friendRows.filter(f => f.status === "pending" && f.addressee_id === userId);
  const acceptedFriends = friendRows.filter(f => f.status === "accepted");

  return (
    <main className="sw-home-screen">
      <UndoToast toast={undoToast} onDismiss={() => setUndoToast(null)} />
      {showShortcutHelp && (
        <div className="sw-shortcut-help-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setShowShortcutHelp(false); }}>
          <ModalFocusRoot
            active
            className="sw-shortcut-help"
            aria-labelledby="sw-shortcut-help-title"
            onEscape={() => setShowShortcutHelp(false)}
          >
            <h2 id="sw-shortcut-help-title">{t("shortcutHelpTitle")}</h2>
            <p>{t("shortcutHelpBody")}</p>
            <ul>
              <li><kbd>?</kbd> {t("shortcutHelpTitle")}</li>
              <li><kbd>Esc</kbd> {t("close")}</li>
              <li><kbd>Alt</kbd>+<kbd>1</kbd> {t("shortcutOpenRooms")}</li>
              <li><kbd>Alt</kbd>+<kbd>2</kbd> {t("shortcutOpenProjects")}</li>
              <li><kbd>Alt</kbd>+<kbd>3</kbd> {t("shortcutOpenMap")}</li>
              <li><kbd>Alt</kbd>+<kbd>4</kbd> {t("shortcutOpenProgress")}</li>
              <li><kbd>Alt</kbd>+<kbd>5</kbd> {t("shortcutOpenSettings")}</li>
              <li><kbd>Alt</kbd>+<kbd>F</kbd> {t("friendsPanel")}</li>
            </ul>
            <button type="button" onClick={() => setShowShortcutHelp(false)}>{t("close")}</button>
          </ModalFocusRoot>
        </div>
      )}
      <section className="sw-scene" aria-label="Study World home">
        <StudyWorldLights variant="home" />
        <header className="sw-hud">
          <button type="button" className="sw-player" onClick={() => navigate("/progress")} aria-label="Open learning progress">
            <span className="sw-player-ring"><span className="sw-player-portrait">
              <img src={portrait} alt="" className="sw-portrait-image" />
            </span></span>
            <span className="sw-player-stats">
              <span className="sw-player-name">{profile.nickname}</span>
              <span className="sw-player-progress">
                <span className="sw-level">Lv. {level}</span>
                <span className="sw-xp-track" role="progressbar" aria-label="Experience points"
                  aria-valuemin={0} aria-valuemax={xpGoal} aria-valuenow={safeXp}>
                  <span className="sw-xp-fill" style={{ width: `${progress}%` }} />
                </span>
                <span className="sw-xp-count">{xp}/{xpGoal}</span>
              </span>
            </span>
          </button>
          <div className="sw-actions">
            <div className="sw-coin-counter" title="Your Coins"><Coins aria-hidden="true" /><span>{rewards.coins}</span></div>
            <div className="sw-notifications-anchor" ref={notificationsRef}>
              <button type="button" className="sw-icon-button sw-notifications-trigger"
                aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ""}`}
                aria-expanded={showNotifications} aria-controls="sw-notifications-panel"
                onClick={() => { setShowFriends(false); setShowNotifications(open => !open); }}>
                <Bell aria-hidden="true" />
                {unreadCount > 0 && <span className="sw-notification-badge">{unreadCount > 99 ? "99+" : unreadCount}</span>}
              </button>
              {showNotifications && (
                <div id="sw-notifications-panel" className="sw-notifications-panel" role="region" aria-label="Notifications">
                  <div className="sw-notifications-heading">
                    <h2>✦ Notifications ✦</h2>
                    <button type="button" className="sw-notifications-close" onClick={() => setShowNotifications(false)} aria-label="Close notifications"><X size={18} /></button>
                  </div>
                  {unreadCount > 0 && (
                    <button type="button" className="sw-notifications-mark-all" disabled={markingRead}
                      onClick={() => void markRead(notifications.filter(n => !n.is_read).map(n => n.id))}>
                      <CheckCheck size={15} /> Mark all as read
                    </button>
                  )}
                  {notificationError && <p className="sw-notifications-error" role="alert">{notificationError}</p>}
                  <div className="sw-notifications-list">
                    {notificationsLoading ? <p className="sw-notifications-empty">Loading notifications...</p> :
                      notifications.length === 0 ? <p className="sw-notifications-empty">No notifications yet. ☕</p> :
                      notifications.map(notification => {
                        const classRoomInviteId = notification.type === "study_invite"
                          ? getStudySpaceInviteId(notification.message) : null;
                        const projectInviteId = notification.type === "project_invite"
                          ? getProjectRoomInviteId(notification.message) : null;
                        const challengeInviteId = notification.type === "challenge_invite"
                          ? getChallengeInviteId(notification.message) : null;
                        const title = notification.type === "coffee" ? "Coffee Gift ☕"
                          : notification.type === "friend_request" ? "Friend Request 💌"
                            : notification.type === "friend_accepted" ? "New Friend 💗"
                              : notification.type === "study_invite"
                                ? classRoomInviteId ? "Room invitation 📚" : "Study Together invitation 💜"
                                : notification.type === "project_invite" ? "Project Room invitation 📋"
                                : notification.type === "challenge_invite" ? "Challenge invitation ⚔️"
                                : "Notification";
                        const content = (
                          <>
                            <span className="sw-notification-symbol">{notification.type.startsWith("friend_")
                              ? <Users size={22} aria-hidden="true" /> : notification.type === "challenge_invite" ? <Swords size={22} aria-hidden="true" /> : notification.type === "study_invite" || notification.type === "project_invite" ? <Mail size={22} aria-hidden="true" /> : <Coffee size={22} aria-hidden="true" />}</span>
                            <span className="sw-notification-copy">
                              <strong>{title}</strong>
                              <span>{getNotificationDisplayMessage(notification.message)}</span>
                              <small>{new Date(notification.created_at).toLocaleString()}</small>
                            </span>
                            <span className="sw-notification-dot" aria-label="Unread" />
                          </>
                        );
                        return (
                          <div key={notification.id}
                            className={`sw-notification-item sw-notification-unread${classRoomInviteId || projectInviteId || challengeInviteId ? " sw-notification-has-actions" : ""}`}>
                            {classRoomInviteId || projectInviteId || challengeInviteId ? (
                              <div className="sw-notification-main">{content}</div>
                            ) : (
                              <button type="button" className="sw-notification-main"
                                onClick={() => {
                                  void markRead([notification.id]);
                                  if (notification.type === "study_invite") {
                                    const invitedRoomId = getInvitedRoomId(notification.message);
                                    if (invitedRoomId) void requestTogetherAction({ kind: "join", roomId: invitedRoomId });
                                  } else if (notification.type === "friend_request") openFriends("requests");
                                  else if (notification.type === "friend_accepted") openFriends("friends");
                                }}>
                                {content}
                              </button>
                            )}
                            {(classRoomInviteId || projectInviteId || challengeInviteId) && (
                              <div className="sw-notification-actions">
                                <button type="button" className="sw-notification-accept"
                                  aria-label="Accept room invitation" title="Accept invitation"
                                  disabled={inviteActionId === (classRoomInviteId ?? projectInviteId ?? challengeInviteId) || markingRead}
                                  onClick={() => classRoomInviteId
                                    ? void respondToStudySpaceInvite(notification, classRoomInviteId, true)
                                    : projectInviteId ? void respondToProjectRoomInvite(notification, projectInviteId, true)
                                      : challengeInviteId && void respondToChallengeInvite(notification, challengeInviteId, true)}>
                                  <Check size={16} aria-hidden="true" /><span>Accept</span>
                                </button>
                                <button type="button" className="sw-notification-decline"
                                  aria-label="Decline room invitation" title="Decline invitation"
                                  disabled={inviteActionId === (classRoomInviteId ?? projectInviteId ?? challengeInviteId) || markingRead}
                                  onClick={() => classRoomInviteId
                                    ? void respondToStudySpaceInvite(notification, classRoomInviteId, false)
                                    : projectInviteId ? void respondToProjectRoomInvite(notification, projectInviteId, false)
                                      : challengeInviteId && void respondToChallengeInvite(notification, challengeInviteId, false)}>
                                  <X size={16} aria-hidden="true" /><span>Decline</span>
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                  </div>
                </div>
              )}
            </div>
            <div className="sw-friends-anchor" ref={friendsRef}>
              <button type="button" className="sw-icon-button sw-friends-trigger"
                aria-label={`Friends${incomingRequests.length ? `, ${incomingRequests.length} pending requests` : ""}`}
                aria-expanded={showFriends} aria-controls="sw-friends-panel"
                onClick={() => { if (showFriends) setShowFriends(false); else openFriends(); }}>
                <Users aria-hidden="true" />
                {incomingRequests.length > 0 && <span className="sw-friends-badge">{incomingRequests.length > 9 ? "9+" : incomingRequests.length}</span>}
              </button>
              {showFriends && (
                <div id="sw-friends-panel" className="sw-friends-panel" role="region" aria-label="Friends">
                  <div className="sw-friends-heading">
                    <h2>✦ Friends ✦</h2>
                    <button type="button" className="sw-friends-close" aria-label="Close friends" onClick={() => setShowFriends(false)}><X size={18}/></button>
                  </div>
                  <div className="sw-friends-tabs" role="tablist" aria-label="Friends sections">
                    <button type="button" role="tab" aria-selected={friendTab === "friends"} className={friendTab === "friends" ? "active" : ""} onClick={() => setFriendTab("friends")}><Heart size={14}/> Friends</button>
                    <button type="button" role="tab" aria-selected={friendTab === "requests"} className={friendTab === "requests" ? "active" : ""} onClick={() => setFriendTab("requests")}><Mail size={14}/> Requests {incomingRequests.length > 0 ? `(${incomingRequests.length})` : ""}</button>
                    <button type="button" role="tab" aria-selected={friendTab === "search"} className={friendTab === "search" ? "active" : ""} onClick={() => setFriendTab("search")}><Search size={14}/> Search</button>
                  </div>
                  {friendsError && <p className="sw-friends-error" role="alert">{friendsError}</p>}
                  {friendsNotice && <p className="sw-friends-success" role="status">{friendsNotice}</p>}
                  <div className="sw-friends-list">
                    {friendTab === "search" ? (
                      <>
                        <label className="sw-friends-search-label" htmlFor="sw-friend-search">Search by nickname</label>
                        <input id="sw-friend-search" className="sw-friends-search" type="search" value={searchTerm}
                          onChange={e => { setSearchTerm(e.target.value); setFriendsNotice(""); }} placeholder="Type at least 2 letters..." autoComplete="off" />
                        {searchTerm.trim().length < 2 ? null
                        : searchLoading ? <p className="sw-friends-empty">Searching...</p>
                        : searchResults.length === 0 ? <p className="sw-friends-empty">No students found.</p>
                        : searchResults.map(student => {
                          const existing = friendRows.find(f => f.other_user_id === student.student_id && f.status !== "rejected");
                          return <div className="sw-friend-item" key={student.student_id}>
                            <img src={`/assets/avatars/portrait-${student.avatar_id}.png`} alt="" />
                            <strong>{student.nickname}</strong>
                            {existing?.status === "accepted" ? <span className="sw-friend-state">Friends 💗</span>
                            : existing?.status === "pending" && existing.addressee_id === userId ?
                              <button type="button" className="sw-friend-small-button" onClick={() => setFriendTab("requests")}>Respond</button>
                            : existing?.status === "pending" ? <span className="sw-friend-state">Pending</span>
                            : <button type="button" className="sw-friend-small-button" disabled={friendBusy !== null}
                              onClick={() => void sendFriendRequest(student.student_id)}><UserPlus size={14}/> Add</button>}
                          </div>;
                        })}
                      </>
                    ) : friendsLoading ? <p className="sw-friends-empty">Loading friends...</p>
                    : friendTab === "friends" ? (
                      acceptedFriends.length === 0 ? <p className="sw-friends-empty">No friends yet. Search for a study buddy! 💗</p>
                      : acceptedFriends.map(friend => <div className="sw-friend-item" key={friend.id}>
                        <img src={`/assets/avatars/portrait-${friend.avatar_id}.png`} alt="" />
                        <strong>{friend.nickname}</strong><span className="sw-friend-state">Friend 💗</span>
                      </div>)
                    ) : (
                      incomingRequests.length === 0 ? <p className="sw-friends-empty">No incoming requests 💌</p>
                      : incomingRequests.map(friend => <div className="sw-friend-item" key={friend.id}>
                        <img src={`/assets/avatars/portrait-${friend.avatar_id}.png`} alt="" />
                        <strong>{friend.nickname}</strong>
                        <div className="sw-friend-response">
                          <button type="button" title="Accept" aria-label={`Accept ${friend.nickname}`} disabled={friendBusy !== null}
                            onClick={() => void respondFriendRequest(friend.id, true)}><Check size={16}/></button>
                          <button type="button" title="Reject" aria-label={`Reject ${friend.nickname}`} disabled={friendBusy !== null}
                            onClick={() => void respondFriendRequest(friend.id, false)}><X size={16}/></button>
                        </div>
                      </div>)
                    )}
                  </div>
                  <button type="button" className="sw-friends-refresh" onClick={() => void loadFriends()}>Refresh friends</button>
                </div>
              )}
            </div>
            <button type="button" className="sw-icon-button" aria-label="Open settings"
              onClick={() => navigate("/settings")}><Settings aria-hidden="true" /></button>
          </div>
        </header>
        <div className="sw-character"><img src={largeAvatar} alt={`${profile.nickname}'s character`}
          onError={event => { event.currentTarget.onerror = null; event.currentTarget.src = avatar; }} /></div>
        <div className="sw-home-speech" aria-hidden="true">{t("homeSceneGreeting")}</div>
        <nav className="sw-menu" aria-label="Main menu">
          {menuItemDefs.map(item => {
            const label = t(item.labelKey);
            return (
              <button
                key={item.position}
                type="button"
                className={`sw-game-button sw-${item.position}`}
                title={t(item.hintKey)}
                aria-label={`${label}. ${t(item.hintKey)}`}
                onClick={() => {
                  if (item.route) navigate(item.route);
                }}
              >
                <img src={`/assets/ui/${preferences.theme === "dark" ? item.darkImage : item.image}`} alt="" />
                <span className="sw-game-button-label">
                  {item.position === "project"
                    ? <span className="sw-project-label-lines">{label.split(/\s+/).filter(Boolean).map((word, index) => <span key={`${word}-${index}`}>{word}</span>)}</span>
                    : label}
                </span>
              </button>
            );
          })}
        </nav>
        {pendingTogetherAction && (
          <div className="sw-together-overlay" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !togetherBusy) setPendingTogetherAction(null); }}>
            <ModalFocusRoot
              active
              className="sw-together-dialog sw-together-confirm"
              role="alertdialog"
              aria-labelledby="sw-together-confirm-title"
              onEscape={() => { if (!togetherBusy) setPendingTogetherAction(null); }}
            >
              <div className="sw-together-header"><h2 id="sw-together-confirm-title">✦ Switch Study Room? ✦</h2></div>
              <p className="sw-together-intro">You are already in a study room. Your study time and earned rewards will be saved before you leave. Continue?</p>
              {togetherError && <p role="alert" className="sw-together-hint">{togetherError}</p>}
              <div className="sw-together-confirm-actions">
                <button type="button" className="sw-together-secondary" disabled={togetherBusy}
                  onClick={() => setPendingTogetherAction(null)}>Stay Here</button>
                <button type="button" className="sw-together-primary" disabled={togetherBusy}
                  onClick={() => void executeTogetherAction(pendingTogetherAction, true)}>
                  {togetherBusy ? "Saving..." : "Save & Switch"}
                </button>
              </div>
            </ModalFocusRoot>
          </div>
        )}
        {showStudyTogether && (
          <div className="sw-together-overlay" onMouseDown={event => { if (event.target === event.currentTarget) setShowStudyTogether(false); }}>
            <ModalFocusRoot
              active
              className="sw-together-dialog"
              aria-labelledby="sw-together-title"
              onEscape={() => { if (!togetherBusy) setShowStudyTogether(false); }}
            >
              <div className="sw-together-header">
                <h2 id="sw-together-title">✦ Study Together ✦</h2>
                <button type="button" className="sw-together-close" aria-label="Close" onClick={() => setShowStudyTogether(false)}><X size={20}/></button>
              </div>
              <p className="sw-together-intro">Choose up to two friends to study with! 💗</p>
              {friendsLoading ? <p className="sw-together-empty">Loading friends...</p> :
                acceptedFriends.length === 0 ? (
                  <div className="sw-together-empty">
                    <p>You don't have any friends yet.</p>
                    <button type="button" className="sw-together-secondary" onClick={() => { setShowStudyTogether(false); openFriends("search"); }}>Find Friends</button>
                  </div>
                ) : (
                  <div className="sw-together-list">
                    {acceptedFriends.map(friend => (
                      <button type="button" key={friend.id}
                        className={`sw-together-friend ${selectedStudyFriends.includes(friend.other_user_id) ? "selected" : ""}`}
                        aria-pressed={selectedStudyFriends.includes(friend.other_user_id)}
                        onClick={() => toggleStudyFriend(friend.other_user_id)}>
                        <img src={`/assets/avatars/portrait-${friend.avatar_id}.png`} alt="" />
                        <span>{friend.nickname}</span>
                        {selectedStudyFriends.includes(friend.other_user_id) && <Check size={19} aria-hidden="true" />}
                      </button>
                    ))}
                  </div>
                )}
              {togetherError && <p className="sw-together-hint" role="alert" style={{ color: "#a02b52" }}>{togetherError}</p>}
              <p className="sw-together-hint">{selectedStudyFriends.length}/2 friends selected · Only invited friends can join.</p>
              <div className="sw-together-actions">
                <button type="button" className="sw-together-primary" disabled={selectedStudyFriends.length === 0 || togetherBusy}
                  onClick={() => void requestTogetherAction({ kind: "create", friends: selectedStudyFriends })}>
                  {togetherBusy ? "Creating room..." : "Create Private Room & Invite"}
                </button>
                <button
                  type="button"
                  className="sw-together-secondary"
                  disabled={togetherBusy}
                  title={t("publicStudyTimerHint")}
                  onClick={() => {
                    setShowStudyTogether(false);
                    navigate("/library");
                  }}
                >
                  {t("publicStudyTimer")}
                </button>
              </div>
            </ModalFocusRoot>
          </div>
        )}
      </section>
    </main>
  );
}
