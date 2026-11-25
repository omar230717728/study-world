
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  Play,
  Pause,
  RotateCcw,
  Coffee,
  Users,
  LogOut,
  Clock3,
  Pencil,
  X,
  Check,
  Sparkles,
  MessageCircle,
  UserPlus,
} from "lucide-react";

import { supabase } from "../lib/supabase";
import { requireWorldUser } from "../lib/worldAccess";
import { loadPreferences } from "../lib/preferences";
import RoomChat from "../components/RoomChat";
import RoomVoice from "../components/RoomVoice";
import { FocusModeBanner } from "../components/FocusModeBanner";
import { AppBreadcrumb } from "../components/AppBreadcrumb";
import { ModalFocusRoot } from "../components/ModalFocusRoot";
import { usePreferences } from "../components/PreferencesProvider";
import { playStudyRewardSound } from "../lib/studySounds";
import { useT } from "../i18n";

import "../styles/study-room.css";
import "../styles/study-chat.css";
import "../styles/study-coffee-toast.css";
import "../styles/study-room-invites.css";

type Profile = {
  nickname: string;
  avatar_id: number;
};

type StudyStatus = "idle" | "studying" | "paused" | "break";

type RoomMember = {
  user_id: string;
  room_id: number;
  seat_number: number | null;
  status: StudyStatus;
  profile?: Profile;
};

type InviteFriend = {
  id: string;
  other_user_id: string;
  nickname: string;
  avatar_id: number;
  status: "pending" | "accepted" | "rejected";
};

type RoomInvite = { invited_user_id: string; status: string };

type NewChatMessage = {
  room_id: number;
  user_id: string;
};

const DEFAULT_TIME = Math.max(1, loadPreferences().defaultTimerMinutes || 25) * 60;
const BREAK_TIME = 5 * 60;
const SEATS = [1, 2, 3];

function formatTime(totalSeconds: number) {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");

  if (hours > 0) {
    return `${String(hours).padStart(2, "0")}:${mm}:${ss}`;
  }

  return `${mm}:${ss}`;
}

export default function StudyRoomPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { preferences } = usePreferences();
  const t = useT(preferences.language);
  const requestedRoomId = searchParams.get("roomId");
  const isPrivateLink = requestedRoomId !== null;
  const [isPrivateRoom, setIsPrivateRoom] = useState(false);
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteFriends, setInviteFriends] = useState<InviteFriend[]>([]);
  const [roomInvites, setRoomInvites] = useState<RoomInvite[]>([]);
  const [inviteLoading, setInviteLoading] = useState(false);
  const [inviteBusy, setInviteBusy] = useState<string | null>(null);
  const [inviteError, setInviteError] = useState("");
  const [inviteNotice, setInviteNotice] = useState("");

  // PROFILE & ROOM
  const [profile, setProfile] = useState<Profile | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [roomId, setRoomId] = useState<number | null>(null);

  // MULTIPLAYER SEATS
  const [members, setMembers] = useState<RoomMember[]>([]);
  const [seatBusy, setSeatBusy] = useState(false);
  const [leavingRoom, setLeavingRoom] = useState(false);

  const mutationPending = useRef(false);
  const mutationStartedAt = useRef(0);
  const refreshSequence = useRef(0);
  const pendingMemberRefresh = useRef(false);
  // Keep the chosen seat stable until the server confirms the move.
  const pendingSeatConfirmation = useRef<number | null>(null);
  const refreshMembersRef = useRef<() => Promise<void>>(async () => {});

  function finishMemberMutation() {
    mutationPending.current = false;
    mutationStartedAt.current = 0;
    if (pendingMemberRefresh.current) {
      pendingMemberRefresh.current = false;
    }
    void refreshMembersRef.current();
  }

  function beginMemberMutation() {
    mutationPending.current = true;
    mutationStartedAt.current = Date.now();
  }

  function clearSeatLocks() {
    mutationPending.current = false;
    mutationStartedAt.current = 0;
    pendingSeatConfirmation.current = null;
    rewardPending.current = false;
    setSeatBusy(false);
    setRewardBusy(false);
  }

  const [roomError, setRoomError] = useState("");
  const [stuckPrivateRoomId, setStuckPrivateRoomId] = useState<number | null>(null);
  const [joinRetryBusy, setJoinRetryBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [roomLookupKey, setRoomLookupKey] = useState(0);

  const [selectedSeat, setSelectedSeat] = useState<number | null>(null);
  const [showSeatActions, setShowSeatActions] = useState(false);
  const [coffeeRecipient, setCoffeeRecipient] = useState<{ id: string; nickname: string } | null>(null);
  const [coffeeBusy, setCoffeeBusy] = useState(false);
  const [coffeeError, setCoffeeError] = useState("");
  const [coffeeToast, setCoffeeToast] = useState<{
    id: string;
    kind: "sent" | "received";
    title: string;
    message: string;
  } | null>(null);

  // CHAT & NOTIFICATIONS
  const [showChat, setShowChat] = useState(false);
  const [hasUnreadMessages, setHasUnreadMessages] = useState(false);

  // Keep the current chat state available to Realtime callbacks.
  const showChatRef = useRef(false);

  // TIMER
  const [status, setStatus] = useState<StudyStatus>("idle");
  const [studyDuration, setStudyDuration] = useState(DEFAULT_TIME);
  const [secondsLeft, setSecondsLeft] = useState(DEFAULT_TIME);
  const [running, setRunning] = useState(false);
  const [rewardBusy, setRewardBusy] = useState(false);
  const rewardPending = useRef(false);
  const sessionActive = useRef(false);
  const heartbeatPending = useRef(false);
  const [rewardSummary, setRewardSummary] = useState<{
    coins: number;
    xp: number;
    seconds: number;
  } | null>(null);
  const finishingRef = useRef(false);
  const countdownDeadline = useRef<number | null>(null);

  // CUSTOM TIMER MODAL
  const [showTimerModal, setShowTimerModal] = useState(false);
  const [inputHours, setInputHours] = useState("0");
  const [inputMinutes, setInputMinutes] = useState("25");

  // --------------------------------------------------
  // LOAD PROFILE
  // --------------------------------------------------

  useEffect(() => {
    let active = true;

    async function loadProfile() {
      try {
        const allowed = await requireWorldUser(navigate);
        if (!active || !allowed) return;

        const { data, error: profileError } = await supabase
          .from("profiles")
          .select("nickname, avatar_id")
          .eq("id", allowed.id)
          .maybeSingle();

        if (!active) return;

        if (profileError) throw profileError;

        if (!data) {
          navigate("/character", { replace: true });
          return;
        }

        setProfile(data);
        setUserId(allowed.id);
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

  // --------------------------------------------------
  // FIND STUDY ROOM
  // --------------------------------------------------

  useEffect(() => {
    if (!userId) return;

    let active = true;

    async function findRoom() {
      setRoomId(null);
      setRoomError("");
      setStuckPrivateRoomId(null);
      setMembers([]);
      setSelectedSeat(null);
      setIsPrivateRoom(false);

      // Private invitations/host navigation always contain an explicit room ID.
      if (isPrivateLink) {
        const id = Number(requestedRoomId);
        if (!/^\d+$/.test(requestedRoomId ?? "") || !Number.isSafeInteger(id) || id < 1) {
          if (active) setRoomError("Invalid private room link.");
          return;
        }
        const { data: room, error: lookupError } = await supabase
          .from("study_rooms")
          .select("id, is_private, ended_at")
          .eq("id", id)
          .maybeSingle();
        if (!active) return;
        if (lookupError) { setRoomError(lookupError.message); return; }
        if (!room || !room.is_private || room.ended_at) {
          setRoomError("This private room is unavailable or has ended.");
          return;
        }
        // Host and accepted invitees are joined by the private-room RPCs.
        const { data: seat, error: seatError } = await supabase
          .from("study_room_members")
          .select("seat_number")
          .eq("room_id", id)
          .eq("user_id", userId)
          .maybeSingle();
        if (!active) return;
        if (seatError) { setRoomError(seatError.message); return; }
        if (!seat) {
          setRoomError("You are not a member of this room. Join through your invitation first.");
          return;
        }
        setIsPrivateRoom(true);
        setRoomId(id);
        return;
      }

      // Let the database atomically choose an available public room and seat.
      // This also handles simultaneous joins without double-booking a seat.
      const { data: allocation, error: joinError } = await supabase.rpc(
        "join_study_room"
      );
      if (!active) return;
      if (joinError) {
        setRoomError(joinError.message);
        return;
      }

      const assigned = Array.isArray(allocation) ? allocation[0] : allocation;
      const assignedRoomId = Number(assigned?.room_id);
      const assignedSeat = Number(assigned?.seat_number);
      if (!Number.isSafeInteger(assignedRoomId) || assignedRoomId < 1 ||
          !SEATS.includes(assignedSeat)) {
        setRoomError("Could not find an available study seat. Please try again.");
        return;
      }

      // join_study_room returns an existing membership even when it belongs to
      // a private room. Do not accidentally show that room as a public room.
      const { data: assignedRoom, error: roomCheckError } = await supabase
        .from("study_rooms")
        .select("is_private, ended_at")
        .eq("id", assignedRoomId)
        .maybeSingle();
      if (!active) return;
      if (roomCheckError) {
        setRoomError(roomCheckError.message);
        return;
      }
      if (!assignedRoom || assignedRoom.ended_at) {
        setRoomError("This study room is no longer available. Please try again.");
        return;
      }
      if (assignedRoom.is_private) {
        setStuckPrivateRoomId(assignedRoomId);
        setRoomError(
          "You're already in a private Study Together room. Open it, or leave it before joining a public room."
        );
        return;
      }

      setRoomId(assignedRoomId);
      // Membership is already reserved on the server. The seats refresh below
      // will load the actual seat and sync selectedSeat safely.

    }

    void findRoom();

    return () => {
      active = false;
    };
  }, [userId, requestedRoomId, isPrivateLink, roomLookupKey]);

  // --------------------------------------------------
  // LOAD SEATS & STUDENT PROFILES
  // --------------------------------------------------

  const refreshMembers = useCallback(async () => {
    if (roomId === null) return;

    // Never drop peer updates while a local seat mutation is in flight —
    // queue another refresh instead (avatars used to stay empty/"not together").
    if (mutationPending.current) {
      pendingMemberRefresh.current = true;
      return;
    }

    const requestNumber = ++refreshSequence.current;

    const { data, error: membersError } = await supabase.rpc(
      "get_study_room_members",
      { p_room_id: roomId }
    );

    if (requestNumber !== refreshSequence.current) {
      return;
    }

    if (membersError) {
      setRoomError(membersError.message);
      return;
    }

    type MemberRow = {
      user_id: string;
      room_id: number;
      seat_number: number | null;
      status: StudyStatus;
      nickname: string;
      avatar_id: number;
    };

    const rows = (data ?? []) as MemberRow[];

    setMembers(
      rows.map((row) => ({
        user_id: row.user_id,
        room_id: row.room_id,
        seat_number: row.seat_number,
        status: row.status,
        profile: {
          nickname: row.nickname,
          avatar_id: row.avatar_id,
        },
      }))
    );

    setRoomError("");
  }, [roomId]);

  refreshMembersRef.current = refreshMembers;

  // --------------------------------------------------
  // REALTIME SEATS
  // --------------------------------------------------

  useEffect(() => {
    if (roomId === null) return;

    void refreshMembers();

    const channel = supabase
      .channel(`study-room-members-${roomId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "study_room_members",
          filter: `room_id=eq.${roomId}`,
        },
        () => {
          void refreshMembers();
        }
      )
      .subscribe();

    // Polling backup so friends still appear if realtime drops after tab switches.
    const poll = window.setInterval(() => {
      void refreshMembers();
    }, 3000);

    // Watchdog: never leave sit/move permanently locked after a hung request/tab thrash.
    const watchdog = window.setInterval(() => {
      if (
        mutationStartedAt.current > 0 &&
        Date.now() - mutationStartedAt.current > 10_000
      ) {
        clearSeatLocks();
        void refreshMembers();
      }
    }, 4000);

    return () => {
      window.clearInterval(poll);
      window.clearInterval(watchdog);
      void supabase.removeChannel(channel);
    };
  }, [roomId, refreshMembers]);

  // --------------------------------------------------
  // ROOM PRESENCE — independent from the study timer.
  // Protect against a network request hanging forever and stopping heartbeats.
  // --------------------------------------------------

  const hasRoomMembership = Boolean(
    userId && roomId !== null && (
      selectedSeat !== null || members.some((member) => member.user_id === userId)
    )
  );

  useEffect(() => {
    if (!userId || roomId === null || !hasRoomMembership) return;

    let disposed = false;
    let pending = false;
    let activeController: AbortController | null = null;
    let requestTimeout: number | null = null;

    const sendPresence = async () => {
      if (disposed || pending || !navigator.onLine) return;
      pending = true;
      const controller = new AbortController();
      activeController = controller;
      requestTimeout = window.setTimeout(() => controller.abort(), 10_000);

      try {
        const { data, error: presenceError } = await supabase
          .rpc("study_room_presence_heartbeat", { p_room_id: roomId })
          .abortSignal(controller.signal);
        if (presenceError) throw presenceError;
        if (data === false && !disposed) {
          // Only the server can confirm that a seat was actually removed.
          void refreshMembers();
        }
      } catch (err) {
        if (!disposed) console.warn("Room presence heartbeat failed:", err);
      } finally {
        if (requestTimeout !== null) window.clearTimeout(requestTimeout);
        requestTimeout = null;
        if (activeController === controller) activeController = null;
        pending = false;
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void sendPresence();
    };
    const onOnline = () => { void sendPresence(); };

    void sendPresence();
    const interval = window.setInterval(() => { void sendPresence(); }, 15_000);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("online", onOnline);

    return () => {
      disposed = true;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("online", onOnline);
      if (requestTimeout !== null) window.clearTimeout(requestTimeout);
      activeController?.abort();
    };
  }, [userId, roomId, hasRoomMembership, refreshMembers]);

  // PRIVATE ROOM INVITATIONS — server validates room access and friendship.
  const loadRoomInvites = useCallback(async () => {
    if (!roomId || !isPrivateRoom) return;
    setInviteLoading(true);
    setInviteError("");
    const [friendsResult, invitesResult] = await Promise.all([
      supabase.rpc("get_my_friendships"),
      supabase.from("study_room_invitations")
        .select("invited_user_id, status").eq("room_id", roomId),
    ]);
    if (friendsResult.error || invitesResult.error) {
      setInviteError(friendsResult.error?.message ?? invitesResult.error?.message ?? "Could not load friends.");
    } else {
      setInviteFriends(((friendsResult.data ?? []) as InviteFriend[])
        .filter(friend => friend.status === "accepted" && friend.other_user_id !== userId));
      setRoomInvites((invitesResult.data ?? []) as RoomInvite[]);
    }
    setInviteLoading(false);
  }, [roomId, isPrivateRoom, userId]);

  function openInviteModal() {
    setInviteNotice("");
    setInviteError("");
    setShowInviteModal(true);
    void loadRoomInvites();
  }

  async function inviteFriend(friendId: string) {
    if (!roomId || inviteBusy) return;
    setInviteBusy(friendId);
    setInviteError("");
    setInviteNotice("");
    const { error: sendError } = await supabase.rpc("invite_friend_to_private_study_room", {
      p_room_id: roomId,
      p_friend_id: friendId,
    });
    if (sendError) {
      setInviteError(sendError.message);
    } else {
      setInviteNotice("Invitation sent! 💌");
      await loadRoomInvites();
    }
    setInviteBusy(null);
  }

  // --------------------------------------------------
  // CHAT NOTIFICATIONS
  // --------------------------------------------------

  useEffect(() => {
    showChatRef.current = showChat;
  }, [showChat]);

  useEffect(() => {
    if (roomId === null || !userId) return;

    setHasUnreadMessages(false);

    const channel = supabase
      .channel(`study-room-chat-notifications-${roomId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "study_room_messages",
          filter: `room_id=eq.${roomId}`,
        },
        (payload) => {
          const newMessage = payload.new as NewChatMessage;

          // Only messages from the current room.
          if (newMessage.room_id !== roomId) return;

          // Do not notify for your own messages.
          if (newMessage.user_id === userId) return;

          // Do not notify while the chat is open.
          if (showChatRef.current) return;

          setHasUnreadMessages(true);
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [roomId, userId]);

  function toggleChat() {
    const next = !showChat;

    showChatRef.current = next;
    setShowChat(next);

    if (next) {
      setHasUnreadMessages(false);
    }
  }

  function closeChat() {
    showChatRef.current = false;
    setShowChat(false);
  }

  // Listen for incoming coffee gifts while this page is open.
  useEffect(() => {
    if (!userId) return;

    const channel = supabase
      .channel(`coffee-gifts-${userId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "student_notifications",
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          const notification = payload.new as {
            id: string;
            user_id: string;
            type: string;
            message: string;
          };
          if (notification.user_id !== userId || notification.type !== "coffee") return;
          setCoffeeToast({
            id: notification.id,
            kind: "received",
            title: "You received a coffee! ☕",
            message: notification.message,
          });
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [userId]);

  // Dismiss the toast automatically after 5 seconds.
  useEffect(() => {
    if (!coffeeToast) return;
    const timeout = window.setTimeout(() => setCoffeeToast(null), 5000);
    return () => window.clearTimeout(timeout);
  }, [coffeeToast]);

  // --------------------------------------------------
  // SYNC OWN SEAT
  // --------------------------------------------------

  useEffect(() => {
    if (
      !userId ||
      roomId === null ||
      mutationPending.current ||
      seatBusy
    ) {
      return;
    }

    const mine = members.find(
      (member) => member.user_id === userId
    );
    const serverSeat =
      mine?.seat_number == null ? null : Number(mine.seat_number);

    // Ignore stale member snapshots while a seat write is still confirming.
    if (pendingSeatConfirmation.current !== null) {
      if (serverSeat !== pendingSeatConfirmation.current) return;
      pendingSeatConfirmation.current = null;
    }

    setSelectedSeat(Number.isInteger(serverSeat) ? serverSeat : null);
    // Avoid overwriting the locally pending state while a reward RPC runs.
    if (!rewardPending.current) setStatus(mine?.status ?? "idle");

    if (!mine) {
      setRunning(false);
      setShowSeatActions(false);
    }
  }, [members, userId, roomId, seatBusy]);

  // --------------------------------------------------
  // UPDATE STUDY STATUS
  // --------------------------------------------------

  async function updateStatus(nextStatus: StudyStatus) {
    if (
      !userId ||
      roomId === null ||
      selectedSeat === null ||
      mutationPending.current
    ) {
      return false;
    }

    const previousStatus = status;

    beginMemberMutation();
    setStatus(nextStatus);
    setRoomError("");

    try {
      const { error: updateError } = await supabase
        .from("study_room_members")
        .update({ status: nextStatus })
        .eq("user_id", userId)
        .eq("room_id", roomId);

      if (updateError) throw updateError;

      return true;
    } catch (err) {
      setStatus(previousStatus);

      setRoomError(
        err instanceof Error
          ? err.message
          : "Could not update status."
      );

      return false;
    } finally {
      finishMemberMutation();
    }
  }

  // --------------------------------------------------
  // COUNTDOWN TIMER — wall clock based to avoid interval drift.
  // --------------------------------------------------

  useEffect(() => {
    if (!running) {
      countdownDeadline.current = null;
      return;
    }
    countdownDeadline.current = Date.now() + secondsLeft * 1000;
    const interval = window.setInterval(() => {
      if (countdownDeadline.current === null) return;
      const remaining = Math.max(0, Math.ceil((countdownDeadline.current - Date.now()) / 1000));
      setSecondsLeft(remaining);
      if (remaining === 0) setRunning(false);
    }, 250);
    return () => window.clearInterval(interval);
  // Recalculate deadline only when running changes; resetting while running
  // explicitly stops the timer first.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  // --------------------------------------------------
  // --------------------------------------------------
  // SERVER STUDY SESSIONS & HEARTBEAT
  // --------------------------------------------------

  function rewardErrorMessage(err: unknown) {
    return err instanceof Error ? err.message : "Could not sync study time.";
  }

  async function callStudyRpc(name: string, args?: { p_room_id?: number; p_timezone?: string }) {
    const { data, error: rpcError } = await supabase.rpc(name, args);
    if (rpcError) throw rpcError;
    return data;
  }

  // A stale session may remain after closing a tab. Recover it on return.
  useEffect(() => {
    if (!userId || roomId === null) return;
    let cancelled = false;

    async function restoreSession() {
      try {
        const { data, error: lookupError } = await supabase
          .from("study_sessions")
          .select("id, room_id")
          .eq("user_id", userId)
          .is("ended_at", null)
          .maybeSingle();
        if (lookupError) throw lookupError;
        if (cancelled) return;
        if (data && data.room_id !== roomId) {
          setRoomError("You have an active session in another room. Finish it before studying here.");
          sessionActive.current = false;
          return;
        }
        sessionActive.current = Boolean(data);
        if (data) await callStudyRpc("recover_study_session");
      } catch (err) {
        if (!cancelled) setRoomError(rewardErrorMessage(err));
      }
    }

    void restoreSession();
    return () => { cancelled = true; };
  }, [userId, roomId]);

  // Keep sending heartbeats only while the study timer is running.
  useEffect(() => {
    if (!running || status !== "studying" || !sessionActive.current) return;
    let disposed = false;

    const heartbeat = async () => {
      if (heartbeatPending.current || rewardPending.current) return;
      heartbeatPending.current = true;
      try {
        const accepted = await callStudyRpc("study_heartbeat");
        if (!disposed && accepted !== true) {
          setRunning(false);
          void updateStatus("paused");
          setRoomError("Study connection expired. Press Continue to resume.");
        }
      } catch (err) {
        if (!disposed) {
          setRunning(false);
          void updateStatus("paused");
          setRoomError(rewardErrorMessage(err));
        }
      } finally {
        heartbeatPending.current = false;
      }
    };

    const interval = window.setInterval(() => { void heartbeat(); }, 15000);
    return () => { disposed = true; window.clearInterval(interval); };
  }, [running, status]);

  function parseReward(result: unknown) {
    const row = Array.isArray(result) ? result[0] : result;
    const value = (row && typeof row === "object")
      ? row as Record<string, unknown> : {};
    return {
      coins: Number(value.earned_coins ?? 0),
      xp: Number(value.earned_xp ?? 0),
      seconds: Number(value.studied_seconds ?? 0),
    };
  }

  async function finishSession(showPopup = true) {
    if (finishingRef.current || rewardPending.current) return;
    finishingRef.current = true;
    rewardPending.current = true;
    setRewardBusy(true);
    setRunning(false);
    setRoomError("");
    try {
      let summary = { coins: 0, xp: 0, seconds: 0 };
      if (sessionActive.current) {
        const result = await callStudyRpc("finish_study_session_for_progress", {
          p_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
        });
        sessionActive.current = false;
        summary = parseReward(result);
      }
      const updated = await updateStatus("idle");
      if (!updated) throw new Error("Session saved, but could not update your seat status.");
      setSecondsLeft(studyDuration);
      setShowSeatActions(false);
      if (showPopup) {
        playStudyRewardSound();
        setRewardSummary(summary);
      }
    } catch (err) {
      setRoomError(rewardErrorMessage(err));
    } finally {
      rewardPending.current = false;
      finishingRef.current = false;
      setRewardBusy(false);
    }
  }

  // A completed study countdown must FINISH the session, not merely pause it.
  useEffect(() => {
    if (secondsLeft === 0 && !running && status === "studying" && sessionActive.current) {
      void finishSession();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [secondsLeft, running, status]);

  async function runRewardAction(action: () => Promise<void>) {
    if (rewardPending.current || mutationPending.current) return;
    rewardPending.current = true;
    setRewardBusy(true);
    setRoomError("");
    try {
      await action();
    } catch (err) {
      setRunning(false);
      setRoomError(rewardErrorMessage(err));
    } finally {
      rewardPending.current = false;
      setRewardBusy(false);
    }
  }

  // --------------------------------------------------
  // CUSTOM STUDY TIME
  // --------------------------------------------------

  function openTimerModal() {
    if (status !== "idle") return;

    setInputHours(
      String(Math.floor(studyDuration / 3600))
    );

    setInputMinutes(
      String(Math.floor((studyDuration % 3600) / 60))
    );

    setShowTimerModal(true);
  }

  function saveTimer() {
    const hours = Number(inputHours);
    const minutes = Number(inputMinutes);

    if (
      !/^\d+$/.test(inputHours) ||
      !/^\d+$/.test(inputMinutes) ||
      !Number.isSafeInteger(hours) ||
      !Number.isSafeInteger(minutes) ||
      hours > 99 ||
      minutes > 59 ||
      (hours === 0 && minutes === 0)
    ) {
      return;
    }

    const totalSeconds =
      hours * 3600 + minutes * 60;

    setStudyDuration(totalSeconds);
    setSecondsLeft(totalSeconds);
    setRunning(false);
    setShowTimerModal(false);
  }

  // --------------------------------------------------
  // CHOOSE SEAT
  // KEEP THE STABLE MULTIPLAYER BEHAVIOR
  // --------------------------------------------------

  async function chooseSeat(seatNumber: number) {
    if (
      mutationPending.current ||
      seatBusy ||
      rewardBusy ||
      !userId ||
      roomId === null
    ) {
      return;
    }

    const occupant = members.find(
      (member) => Number(member.seat_number) === seatNumber
    );

    if (occupant && occupant.user_id !== userId) {
      if (selectedSeat !== null) {
        setCoffeeRecipient({
          id: occupant.user_id,
          nickname: occupant.profile?.nickname ?? "Student",
        });
        setCoffeeToast(null);
        setCoffeeError("");
      } else {
        setRoomError("Take a seat before sending coffee.");
      }
      return;
    }

    if (selectedSeat === seatNumber) {
      setShowSeatActions((previous) => !previous);
      return;
    }

    const previousSeat = selectedSeat;
    const previousStatus = status;

    pendingSeatConfirmation.current = seatNumber;
    beginMemberMutation();
    setSeatBusy(true);
    setSelectedSeat(seatNumber);
    setShowSeatActions(false);
    setRoomError("");
    setStatus("idle");
    setRunning(false);

    try {
      // Finish an active study segment before moving so progress is not lost.
      // Bound the wait so a hung RPC cannot permanently freeze desk clicks.
      if (sessionActive.current) {
        await Promise.race([
          callStudyRpc("finish_study_session_for_progress", {
            p_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
          }),
          new Promise((_, reject) => {
            window.setTimeout(() => reject(new Error("Saving study time timed out. Try the desk again.")), 8000);
          }),
        ]);
        sessionActive.current = false;
      }

      const { data: taken, error: takeError } = await supabase.rpc(
        "take_study_room_seat",
        {
          p_room_id: roomId,
          p_seat_number: seatNumber,
        }
      );
      if (takeError) throw takeError;

      const row = Array.isArray(taken) ? taken[0] : taken;
      const confirmedSeat = Number(row?.seat_number);
      if (!SEATS.includes(confirmedSeat)) {
        throw new Error("Could not confirm that desk. Please try again.");
      }

      // Trust the RPC write — don't leave confirmation locks that block later sits.
      pendingSeatConfirmation.current = null;
      setSelectedSeat(confirmedSeat);
      setStatus("idle");
    } catch (err) {
      pendingSeatConfirmation.current = null;
      setSelectedSeat(previousSeat);
      setStatus(previousStatus);

      setRoomError(
        err instanceof Error
          ? err.message
          : "Could not take this seat."
      );
    } finally {
      setSeatBusy(false);
      finishMemberMutation();
    }
  }

  // --------------------------------------------------
  // SEND COFFEE — the database handles the coin deduction.
  // --------------------------------------------------

  async function sendCoffee() {
    if (!coffeeRecipient || coffeeBusy || !userId || selectedSeat === null) return;
    const recipient = coffeeRecipient;
    setCoffeeBusy(true);
    setRoomError("");
    setCoffeeToast(null);
    setCoffeeError("");
    try {
      const { error: giftError } = await supabase.rpc("send_coffee_gift", {
        p_receiver_id: recipient.id,
      });
      if (giftError) throw giftError;
      setCoffeeRecipient(null);
      setCoffeeToast({
        id: crypto.randomUUID(),
        kind: "sent",
        title: "Coffee sent successfully!",
        message: `You sent a coffee to ${recipient.nickname} for 2 Coins ☕`,
      });
    } catch (err) {
      console.error("Coffee gift error:", err);
      const message = err && typeof err === "object" && "message" in err
        ? String(err.message)
        : "Could not send coffee.";
      setCoffeeError(message);
    } finally {
      setCoffeeBusy(false);
    }
  }

  // --------------------------------------------------
  // START STUDYING
  // --------------------------------------------------

  function startStudying() {
    if (selectedSeat === null || roomId === null) return;
    void runRewardAction(async () => {
      // Reuse a recovered session rather than creating a duplicate.
      if (sessionActive.current) {
        await callStudyRpc("resume_study_session");
      } else {
        await callStudyRpc("start_study_session", { p_room_id: roomId });
        sessionActive.current = true;
      }
      const ok = await updateStatus("studying");
      if (!ok) {
        await callStudyRpc("pause_study_session");
        return;
      }
      setSecondsLeft(studyDuration);
      setRunning(true);
      setShowSeatActions(false);
      setRewardSummary(null);
    });
  }

  // --------------------------------------------------
  // TAKE A BREAK
  // --------------------------------------------------

  function takeBreak() {
    void runRewardAction(async () => {
      if (sessionActive.current) await callStudyRpc("pause_study_session");
      const ok = await updateStatus("break");
      if (!ok) return;
      setRunning(true);
      setSecondsLeft(BREAK_TIME);
      setShowSeatActions(false);
    });
  }

  // --------------------------------------------------
  // RESUME STUDYING
  // --------------------------------------------------

  function resumeStudying() {
    if (roomId === null) return;
    void runRewardAction(async () => {
      if (sessionActive.current) {
        await callStudyRpc("resume_study_session");
      } else {
        await callStudyRpc("start_study_session", { p_room_id: roomId });
        sessionActive.current = true;
      }
      const ok = await updateStatus("studying");
      if (!ok) {
        await callStudyRpc("pause_study_session");
        return;
      }
      setSecondsLeft(studyDuration);
      setRunning(true);
      setShowSeatActions(false);
    });
  }

  // --------------------------------------------------
  // RESET TIMER
  // --------------------------------------------------

  function resetTimer() {
    void runRewardAction(async () => {
      if (status === "studying" && sessionActive.current) {
        await callStudyRpc("pause_study_session");
        await updateStatus("paused");
      }
      setRunning(false);
      setSecondsLeft(status === "break" ? BREAK_TIME : studyDuration);
    });
  }

  // --------------------------------------------------
  // LEAVE SEAT: SAVE REWARDS BEFORE DELETING MEMBERSHIP
  // --------------------------------------------------

  async function leaveSeat(showRewards = true): Promise<boolean> {
    if (!userId || roomId === null || mutationPending.current) return false;
    if (rewardPending.current) return false;
    rewardPending.current = true;
    setRewardBusy(true);
    beginMemberMutation();
    setSeatBusy(true);
    setRoomError("");

    try {
      if (sessionActive.current) {
        const result = await Promise.race([
          callStudyRpc("finish_study_session_for_progress", {
            p_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
          }),
          new Promise((_, reject) => {
            window.setTimeout(() => reject(new Error("Saving study time timed out. Try leaving the desk again.")), 8000);
          }),
        ]);
        sessionActive.current = false;
        if (showRewards) {
          playStudyRewardSound();
          setRewardSummary(parseReward(result));
        }
      }

      // Stand up but stay in the room so the student can sit again.
      const { error: standError } = await supabase.rpc("stand_from_study_seat");
      if (standError) throw standError;

      const { data: remaining, error: verifyError } = await supabase
        .from("study_room_members")
        .select("user_id, seat_number")
        .eq("user_id", userId)
        .eq("room_id", roomId)
        .maybeSingle();
      if (verifyError) throw verifyError;
      if (!remaining) {
        throw new Error("Could not keep you in the room after standing. Please rejoin.");
      }
      if (remaining.seat_number !== null && remaining.seat_number !== undefined) {
        throw new Error("Your seat is still reserved. Please try again.");
      }

      pendingSeatConfirmation.current = null;
      setRunning(false);
      setStatus("idle");
      setSecondsLeft(studyDuration);
      setSelectedSeat(null);
      setShowSeatActions(false);
      closeChat();
      return true;
    } catch (err) {
      setRoomError(rewardErrorMessage(err));
      return false;
    } finally {
      rewardPending.current = false;
      setRewardBusy(false);
      setSeatBusy(false);
      finishMemberMutation();
    }
  }

  // Back must fully leave the room (not just stand) and save study rewards first.
  async function handleBackToHome() {
    if (leavingRoom || rewardPending.current || mutationPending.current) return;
    setLeavingRoom(true);
    try {
      if (userId && roomId !== null) {
        const { data: membership, error: membershipError } = await supabase
          .from("study_room_members")
          .select("user_id")
          .eq("user_id", userId)
          .eq("room_id", roomId)
          .maybeSingle();
        if (membershipError) throw membershipError;
        if (membership) {
          if (sessionActive.current) {
            await callStudyRpc("finish_study_session_for_progress", {
              p_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
            });
            sessionActive.current = false;
          }
          const { error: leaveError } = await supabase.rpc("leave_study_room");
          if (leaveError) throw leaveError;
          pendingSeatConfirmation.current = null;
          setSelectedSeat(null);
          setStatus("idle");
          setRunning(false);
        }
      }
      navigate("/home");
    } catch (err) {
      setRoomError(rewardErrorMessage(err));
    } finally {
      setLeavingRoom(false);
    }
  }

  // --------------------------------------------------
  // TIMER PLAY / PAUSE
  // --------------------------------------------------

  function handleTimerButton() {
    if (selectedSeat === null || rewardPending.current) return;
    if (status === "idle") { startStudying(); return; }
    if (status === "break") {
      if (running && secondsLeft > 0) setRunning(false);
      else if (secondsLeft === 0) resumeStudying();
      else setRunning(true);
      return;
    }
    if (status === "studying" && running) {
      void runRewardAction(async () => {
        await callStudyRpc("pause_study_session");
        setRunning(false);
        await updateStatus("paused");
      });
      return;
    }
    if (status === "paused" || (status === "studying" && !running)) {
      void runRewardAction(async () => {
        if (sessionActive.current) await callStudyRpc("resume_study_session");
        else if (roomId !== null) {
          await callStudyRpc("start_study_session", { p_room_id: roomId });
          sessionActive.current = true;
        }
        const ok = await updateStatus("studying");
        if (!ok) {
          await callStudyRpc("pause_study_session");
          return;
        }
        if (secondsLeft === 0) setSecondsLeft(studyDuration);
        setRunning(true);
      });
    }
  }

  // --------------------------------------------------
  // --------------------------------------------------
  // TIMER VALIDATION
  // --------------------------------------------------

  const hoursValid =
    /^\d+$/.test(inputHours) &&
    Number.isSafeInteger(Number(inputHours)) &&
    Number(inputHours) <= 99;

  const minutesValid =
    /^\d+$/.test(inputMinutes) &&
    Number.isSafeInteger(Number(inputMinutes)) &&
    Number(inputMinutes) <= 59;

  const validTime =
    hoursValid &&
    minutesValid &&
    (
      Number(inputHours) > 0 ||
      Number(inputMinutes) > 0
    );

  const previewSeconds = validTime
    ? Number(inputHours) * 3600 +
      Number(inputMinutes) * 60
    : 0;

  // --------------------------------------------------
  // LOADING SCREEN
  // --------------------------------------------------

  if (loading) {
    return (
      <main className="sr-page">
        <p className="sr-loading">
          ✦ Entering Study Room...
        </p>
      </main>
    );
  }

  // --------------------------------------------------
  // ERROR SCREEN
  // --------------------------------------------------

  if (error || !profile) {
    return (
      <main className="sr-page">
        <div className="sr-error">
          <p>{error || t("homeProfileMissing")}</p>

          <button
            type="button"
            onClick={() => navigate("/home")}
          >
            {t("backToHome")}
          </button>
        </div>
      </main>
    );
  }

  if (roomId === null && !roomError) {
    return (
      <main className="sr-page">
        <p className="sr-loading">✦ Finding a study seat…</p>
      </main>
    );
  }

  if (roomId === null && roomError) {
    return (
      <main className="sr-page">
        <div className="sr-error" role="alert">
          <p>{roomError}</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, justifyContent: "center" }}>
            {stuckPrivateRoomId !== null && (
              <>
                <button
                  type="button"
                  onClick={() => navigate(`/library?roomId=${stuckPrivateRoomId}`)}
                >
                  Open private room
                </button>
                <button
                  type="button"
                  disabled={joinRetryBusy}
                  onClick={() => {
                    void (async () => {
                      setJoinRetryBusy(true);
                      setRoomError("");
                      try {
                        const { error: leaveError } = await supabase.rpc("leave_study_room");
                        if (leaveError) throw leaveError;
                        setStuckPrivateRoomId(null);
                        setRoomLookupKey((value) => value + 1);
                      } catch (err) {
                        setRoomError(
                          err instanceof Error ? err.message : "Could not leave the private room."
                        );
                      } finally {
                        setJoinRetryBusy(false);
                      }
                    })();
                  }}
                >
                  {joinRetryBusy ? "Leaving…" : "Leave private room"}
                </button>
              </>
            )}
            <button type="button" onClick={() => navigate("/home")}>
              {t("backToHome")}
            </button>
          </div>
        </div>
      </main>
    );
  }

  // --------------------------------------------------
  // MAIN STUDY ROOM
  // --------------------------------------------------

  return (
    <main className="sr-page">
      <section
        className="sr-scene"
        aria-label={isPrivateRoom ? t("studyTogetherLabel") : t("studyRoomPublicLabel")}
      >
        <div className="sr-breadcrumb-wrap">
          <AppBreadcrumb
            items={[
              { label: t("crumbHome"), to: "/home" },
              { label: isPrivateRoom ? t("studyTogetherLabel") : t("studyRoomPublicLabel") },
            ]}
          />
        </div>

        {/* HEADER */}

        <header className="sr-header">
          <button
            type="button"
            className="sr-back"
            onClick={() => void handleBackToHome()}
            disabled={leavingRoom || rewardBusy || seatBusy}
            aria-label={t("backToHome")}
          >
            <ArrowLeft size={18} />
            <span>{leavingRoom ? t("leaving") : t("backToHome")}</span>
          </button>

          {/* TIMER */}

          <div className="sr-timer">
            <Clock3
              size={22}
              className="sr-clock-icon"
            />

            <button
              type="button"
              className="sr-timer-display"
              onClick={openTimerModal}
              disabled={status !== "idle"}
              title={
                status === "idle"
                  ? "Click to set your study time"
                  : "Finish your session to edit the timer"
              }
            >
              <span className="sr-time">
                {formatTime(secondsLeft)}
              </span>

              {status === "idle" && (
                <>
                  <Pencil
                    size={14}
                    className="sr-edit-icon"
                  />

                  <span className="sr-edit-time-hint">
                    {t("setTime")}
                  </span>
                </>
              )}
            </button>

            <button
              type="button"
              className="sr-timer-control"
              disabled={selectedSeat === null || rewardBusy}
              onClick={handleTimerButton}
              aria-label={
                running
                  ? "Pause timer"
                  : "Start timer"
              }
            >
              {running ? (
                <Pause size={18} />
              ) : (
                <Play size={18} />
              )}
            </button>

            <button
              type="button"
              className="sr-reset"
              disabled={selectedSeat === null || rewardBusy}
              onClick={resetTimer}
              aria-label="Reset timer"
            >
              <RotateCcw size={17} />
            </button>
          </div>

          <div className="sr-header-right">
            <div className="sr-online">
              <Users size={16} />
              <span>{members.length}/3</span>
            </div>

            {isPrivateRoom && (
              <button type="button" className="sr-invite-button" onClick={openInviteModal}
                aria-label={t("inviteFriends")}>
                <UserPlus size={17} /> <span>{t("inviteFriends")}</span>
              </button>
            )}

            {roomId !== null && userId && hasRoomMembership && (
              <RoomVoice roomId={roomId} userId={userId} enabled />
            )}

            <button
              type="button"
              className="sr-chat-toggle"
              onClick={toggleChat}
              aria-label={
                showChat
                  ? "Close room chat"
                  : hasUnreadMessages
                    ? "Open room chat, new messages"
                    : "Open room chat"
              }
              aria-expanded={showChat}
            >
              {showChat ? (
                <X size={18} />
              ) : (
                <MessageCircle size={19} />
              )}

              <span>
                {showChat ? t("close") : t("tabChat")}
              </span>

              {!showChat && hasUnreadMessages && (
                <span
                  className="sr-chat-notification"
                  aria-hidden="true"
                />
              )}
            </button>
          </div>
        </header>

        {/* CHAT PANEL */}

        {showChat && roomId !== null && userId && (
          <>
            {!(selectedSeat !== null && status === "studying" && running) && (
              <div className="sr-focus-banner-wrap">
                <FocusModeBanner locked variant="chat" />
              </div>
            )}
            <RoomChat
              roomId={roomId}
              userId={userId}
              myProfile={profile}
              canSend={selectedSeat !== null && status === "studying" && running}
              onClose={closeChat}
            />
          </>
        )}

        {/* DESKS */}

        <div className="sr-room">
          <div className="sr-desks">
            {SEATS.map((seatNumber) => {
              const serverOccupant = members.find(
                (member) => Number(member.seat_number) === seatNumber
              );

              // Prefer the local seat choice so moves/stand feel instant.
              // When standing (selectedSeat null), never keep a ghost avatar.
              const occupant =
                selectedSeat === seatNumber &&
                userId &&
                roomId !== null &&
                profile
                  ? {
                      user_id: userId,
                      room_id: roomId,
                      seat_number: seatNumber,
                      status,
                      profile,
                    }
                  : selectedSeat === null && serverOccupant?.user_id === userId
                    ? undefined
                    : serverOccupant?.user_id === userId &&
                        selectedSeat !== null &&
                        selectedSeat !== seatNumber
                      ? undefined
                      : serverOccupant;

              const isMine = selectedSeat === seatNumber;

              const occupantProfile = isMine
                ? profile
                : occupant?.profile;

              const image =
                occupant && occupantProfile
                  ? `/assets/study-room/avatar-${occupantProfile.avatar_id}-sitting.png`
                  : "/assets/study-room/desk-empty.png?v=3";

              const occupantStatus = isMine
                ? status
                : occupant?.status ?? "idle";

              return (
                <div
                  key={seatNumber}
                  className={`sr-seat ${
                    isMine ? "sr-seat-mine" : ""
                  }`}
                >
                  <button
                    type="button"
                    className="sr-seat-button"
                    onClick={() =>
                      chooseSeat(seatNumber)
                    }
                    disabled={seatBusy || rewardBusy}
                    aria-label={
                      isMine
                        ? "Open your seat options"
                        : occupant
                          ? `Send coffee to ${occupantProfile?.nickname ?? "student"}`
                          : `Take seat ${seatNumber}`
                    }
                    aria-expanded={
                      isMine ? showSeatActions : undefined
                    }
                  >
                    <span className="sr-seat-art">
                      <img
                        src={image}
                        alt=""
                        draggable={false}
                      />
                    </span>

                    <span
                      className={`sr-seat-label ${
                        isMine
                          ? "sr-seat-label-mine"
                          : ""
                      }`}
                    >
                      {occupant ? (
                        <>
                          <span>
                            ✦{" "}
                            {occupantProfile?.nickname ??
                              "Student"}
                          </span>

                          {occupantStatus !== "idle" && (
                            <span
                              className={`sr-inline-status sr-inline-status-${occupantStatus}`}
                            >
                              {occupantStatus === "studying"
                                ? "● Studying"
                                : occupantStatus === "paused"
                                  ? "Ⅱ Paused"
                                  : "☕ Break"}
                            </span>
                          )}
                        </>
                      ) : (
                        `+ ${t("takeSeat")}`
                      )}
                    </span>
                  </button>

                  {/* SEAT ACTIONS */}

                  {isMine && showSeatActions && (
                    <div className="sr-seat-actions">
                      <button
                        type="button"
                        className="sr-leave-action"
                        onClick={() => void leaveSeat()}
                        disabled={rewardBusy}
                      >
                        <LogOut size={15} />
                        {t("leaveSeat")}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* STUDY CONTROLS */}

          {!showTimerModal && !rewardSummary && !coffeeRecipient && (
            <div className="sr-bottom-panel">
              {selectedSeat === null ? (
                <p className="sr-hint">
                  ✨ {t("pickDeskHint")}
                </p>
              ) : (
                <div className="sr-controls">
                  {status === "idle" && (
                    <button
                      type="button"
                      className="sr-primary"
                      onClick={startStudying}
                      disabled={rewardBusy}
                    >
                      <Play size={18} />
                      Start Studying
                    </button>
                  )}

                  {(status === "studying" || status === "paused") && (
                    <>
                      <button
                        type="button"
                        className="sr-primary"
                        onClick={handleTimerButton}
                      >
                        {running ? (
                          <Pause size={17} />
                        ) : (
                          <Play size={17} />
                        )}

                        {running ? "Pause" : "Continue"}
                      </button>

                      <button
                        type="button"
                        className="sr-secondary"
                        onClick={takeBreak}
                        disabled={rewardBusy}
                      >
                        <Coffee size={17} />
                        Take a Break
                      </button>
                      <button
                        type="button"
                        className="sr-secondary"
                        onClick={() => void finishSession()}
                        disabled={rewardBusy}
                      >
                        <Check size={17} />
                        Finish Session
                      </button>
                    </>
                  )}

                  {status === "break" && (
                    <button
                      type="button"
                      className="sr-primary"
                      onClick={resumeStudying}
                      disabled={rewardBusy}
                    >
                      <Play size={17} />
                      Resume Studying
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {coffeeToast && (
          <div
            key={coffeeToast.id}
            className={`sr-coffee-toast sr-coffee-toast--${coffeeToast.kind}`}
            role="status"
            aria-live="polite"
          >
            <span className="sr-coffee-toast-icon" aria-hidden="true">
              {coffeeToast.kind === "sent" ? <Check size={21} /> : <Coffee size={21} />}
            </span>
            <div className="sr-coffee-toast-content">
              <strong>{coffeeToast.title}</strong>
              <span>{coffeeToast.message}</span>
            </div>
            <button
              type="button"
              className="sr-coffee-toast-close"
              onClick={() => setCoffeeToast(null)}
              aria-label="Dismiss notification"
            >
              <X size={17} />
            </button>
          </div>
        )}

        {showInviteModal && isPrivateRoom && (
          <div className="sr-modal-overlay" onClick={() => { if (!inviteBusy) setShowInviteModal(false); }}>
            <ModalFocusRoot
              active
              className="sr-timer-modal sr-invite-modal"
              aria-labelledby="sr-invite-title"
              onEscape={() => { if (!inviteBusy) setShowInviteModal(false); }}
            >
              <button type="button" className="sr-modal-close" aria-label="Close invitations"
                onClick={() => setShowInviteModal(false)} disabled={inviteBusy !== null}>
                <X size={19} />
              </button>
              <div className="sr-modal-heading"><UserPlus size={22} />
                <h2 id="sr-invite-title">Invite Friends 💌</h2>
              </div>
              <p className="sr-modal-description">
                Invite more friends anytime! Invitations do not reserve seats.
                Only 3 students can join at once.
              </p>
              {inviteError && <p className="sr-invite-error" role="alert">{inviteError}</p>}
              {inviteNotice && <p className="sr-invite-success" role="status">{inviteNotice}</p>}
              <div className="sr-invite-list">
                {inviteLoading ? <p>Loading friends...</p> : inviteFriends.length === 0
                  ? <p>No friends yet. Add friends from Home first 💗</p>
                  : inviteFriends.map(friend => {
                    const invitation = roomInvites.find(invite => invite.invited_user_id === friend.other_user_id);
                    const isHere = members.some(member => member.user_id === friend.other_user_id);
                    const alreadyInvited = invitation?.status === "pending" || invitation?.status === "accepted";
                    return <div className="sr-invite-friend" key={friend.other_user_id}>
                      <img src={`/assets/avatars/portrait-${friend.avatar_id}.png`} alt="" />
                      <strong>{friend.nickname}</strong>
                      <button type="button" disabled={inviteBusy !== null || isHere || alreadyInvited}
                        onClick={() => void inviteFriend(friend.other_user_id)}>
                        {isHere ? "In Room" : alreadyInvited ? "Invited ✓" :
                          inviteBusy === friend.other_user_id ? "Sending..." : "Invite"}
                      </button>
                    </div>;
                  })}
              </div>
              <button type="button" className="sr-coffee-cancel" onClick={() => setShowInviteModal(false)}
                disabled={inviteBusy !== null}>Done</button>
            </ModalFocusRoot>
          </div>
        )}

        {coffeeRecipient && (
          <div className="sr-modal-overlay" onClick={() => { if (!coffeeBusy) setCoffeeRecipient(null); }}>
            <ModalFocusRoot
              active
              className="sr-timer-modal"
              aria-labelledby="sr-coffee-title"
              onEscape={() => { if (!coffeeBusy) setCoffeeRecipient(null); }}
            >
              <div className="sr-modal-heading">
                <Coffee size={24} />
                <h2 id="sr-coffee-title">Send a Coffee ☕</h2>
              </div>
              <p className="sr-modal-description">
                Send a coffee to <strong>{coffeeRecipient.nickname}</strong> for 2 Coins?
              </p>
              <p className="sr-coffee-note"><Coffee size={16} aria-hidden="true" /> <span>A little coffee gift to cheer them on! No Coins are added to their balance.</span></p>
              {coffeeError && (
                <p role="alert" className="sr-coffee-error">
                  {coffeeError}
                </p>
              )}
              <button type="button" className="sr-save-timer" onClick={() => void sendCoffee()} disabled={coffeeBusy}>
                <Coffee size={19} /> {coffeeBusy ? "Sending..." : "Send Coffee · 2 Coins"}
              </button>
              <button type="button" className="sr-coffee-cancel" onClick={() => setCoffeeRecipient(null)} disabled={coffeeBusy}>
                {t("cancel")}
              </button>
            </ModalFocusRoot>
          </div>
        )}

        {rewardSummary && (
          <div className="sr-modal-overlay" onClick={() => setRewardSummary(null)}>
            <ModalFocusRoot
              active
              className="sr-timer-modal"
              aria-labelledby="sr-reward-title"
              onEscape={() => setRewardSummary(null)}
            >
              <div className="sr-modal-heading">
                <Sparkles size={24} />
                <h2 id="sr-reward-title">Study Session Completed!</h2>
              </div>
              <p className="sr-modal-description">Great work! Your study progress has been saved.</p>
              <div className="sr-time-preview">
                <span>YOUR REWARDS</span>
                <strong>🪙 +{rewardSummary.coins} Coins</strong>
                <strong>⭐ +{rewardSummary.xp} XP</strong>
                <span>Studied: {formatTime(Math.max(0, Math.floor(rewardSummary.seconds)))}</span>
              </div>
              <button type="button" className="sr-save-timer"
                onClick={() => setRewardSummary(null)}>
                <Check size={19} /> Awesome!
              </button>
            </ModalFocusRoot>
          </div>
        )}

        {/* ROOM ERROR */}

        {roomError && (
          <p
            role="alert"
            style={{
              position: "absolute",
              bottom: 8,
              left: 12,
              zIndex: 80,
              color: "#8c2344",
              background: "#fff0ef",
              padding: "5px 10px",
              borderRadius: 8,
              fontSize: 12,
            }}
          >
            {roomError}
          </p>
        )}

        {/* CUSTOM TIMER MODAL */}

        {showTimerModal && (
          <div
            className="sr-modal-overlay"
            onClick={() =>
              setShowTimerModal(false)
            }
          >
            <ModalFocusRoot
              active
              className="sr-timer-modal"
              aria-labelledby="sr-modal-title"
              onEscape={() => setShowTimerModal(false)}
            >
              <button
                type="button"
                className="sr-modal-close"
                onClick={() =>
                  setShowTimerModal(false)
                }
                aria-label={t("close")}
              >
                <X size={19} />
              </button>

              <div className="sr-modal-heading">
                <Sparkles size={20} />

                <h2 id="sr-modal-title">
                  Set Your Study Time
                </h2>
              </div>

              <p className="sr-modal-description">
                How long would you like to study?
              </p>

              <div className="sr-time-inputs">
                <label className="sr-time-field">
                  <span>HOURS</span>

                  <input
                    type="number"
                    min="0"
                    max="99"
                    step="1"
                    value={inputHours}
                    onChange={(event) =>
                      setInputHours(
                        event.target.value
                      )
                    }
                  />
                </label>

                <span className="sr-time-separator">
                  :
                </span>

                <label className="sr-time-field">
                  <span>MINUTES</span>

                  <input
                    type="number"
                    min="0"
                    max="59"
                    step="1"
                    value={inputMinutes}
                    onChange={(event) =>
                      setInputMinutes(
                        event.target.value
                      )
                    }
                  />
                </label>
              </div>

              <div className="sr-time-preview">
                <span>
                  YOUR STUDY SESSION
                </span>

                <strong>
                  {formatTime(previewSeconds)}
                </strong>
              </div>

              {!validTime && (
                <p className="sr-time-validation">
                  Enter a time greater than zero.
                  Minutes must be between 0 and 59.
                </p>
              )}

              <button
                type="button"
                className="sr-save-timer"
                disabled={!validTime}
                onClick={saveTimer}
              >
                <Check size={19} />
                Set Timer
              </button>
            </ModalFocusRoot>
          </div>
        )}
      </section>
    </main>
  );
}
