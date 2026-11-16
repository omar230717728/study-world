
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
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
} from "lucide-react";

import { supabase } from "../lib/supabase";
import RoomChat from "../components/RoomChat";

import "../styles/study-room.css";
import "../styles/study-chat.css";

type Profile = {
  nickname: string;
  avatar_id: number;
};

type StudyStatus = "idle" | "studying" | "break";

type RoomMember = {
  user_id: string;
  room_id: number;
  seat_number: number;
  status: StudyStatus;
  profile?: Profile;
};

type NewChatMessage = {
  room_id: number;
  user_id: string;
};

const DEFAULT_TIME = 25 * 60;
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

  // PROFILE & ROOM
  const [profile, setProfile] = useState<Profile | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [roomId, setRoomId] = useState<number | null>(null);

  // MULTIPLAYER SEATS
  const [members, setMembers] = useState<RoomMember[]>([]);
  const [seatBusy, setSeatBusy] = useState(false);

  const mutationPending = useRef(false);
  const refreshSequence = useRef(0);

  const [roomError, setRoomError] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [selectedSeat, setSelectedSeat] = useState<number | null>(null);
  const [showSeatActions, setShowSeatActions] = useState(false);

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
          .select("nickname, avatar_id")
          .eq("id", user.id)
          .maybeSingle();

        if (!active) return;

        if (profileError) throw profileError;

        if (!data) {
          navigate("/character", { replace: true });
          return;
        }

        setProfile(data);
        setUserId(user.id);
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
      const { data, error: roomLookupError } = await supabase
        .from("study_rooms")
        .select("id")
        .order("id", { ascending: true })
        .limit(1);

      if (!active) return;

      if (roomLookupError) {
        setRoomError(roomLookupError.message);
      } else if (!data?.length) {
        setRoomError(
          "No study room found. Create a room in Supabase first."
        );
      } else {
        setRoomId(data[0].id);
      }
    }

    void findRoom();

    return () => {
      active = false;
    };
  }, [userId]);

  // --------------------------------------------------
  // LOAD SEATS & STUDENT PROFILES
  // --------------------------------------------------

  const refreshMembers = useCallback(async () => {
    if (roomId === null) return;

    const requestNumber = ++refreshSequence.current;

    const { data, error: membersError } = await supabase
      .from("study_room_members")
      .select("user_id, room_id, seat_number, status")
      .eq("room_id", roomId);

    if (
      requestNumber !== refreshSequence.current ||
      mutationPending.current
    ) {
      return;
    }

    if (membersError) {
      setRoomError(membersError.message);
      return;
    }

    const rows = (data ?? []) as RoomMember[];
    const ids = rows.map((row) => row.user_id);

    let profilesById = new Map<string, Profile>();

    if (ids.length) {
      const { data: profiles, error: profilesError } = await supabase
        .from("profiles")
        .select("id, nickname, avatar_id")
        .in("id", ids);

      if (profilesError) {
        setRoomError(profilesError.message);
        return;
      }

      profilesById = new Map(
        (profiles ?? []).map((p) => [
          p.id,
          {
            nickname: p.nickname,
            avatar_id: p.avatar_id,
          },
        ])
      );
    }

    if (
      requestNumber !== refreshSequence.current ||
      mutationPending.current
    ) {
      return;
    }

    setMembers(
      rows.map((row) => ({
        ...row,
        profile: profilesById.get(row.user_id),
      }))
    );

    setRoomError("");
  }, [roomId]);

  // --------------------------------------------------
  // REALTIME SEATS
  // IMPORTANT: NO ROOM FILTER HERE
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
        },
        () => {
          void refreshMembers();
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [roomId, refreshMembers]);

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

    setSelectedSeat(mine?.seat_number ?? null);
    setStatus(mine?.status ?? "idle");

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

    mutationPending.current = true;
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
      mutationPending.current = false;
      void refreshMembers();
    }
  }

  // --------------------------------------------------
  // COUNTDOWN TIMER
  // --------------------------------------------------

  useEffect(() => {
    if (!running) return;

    const interval = window.setInterval(() => {
      setSecondsLeft((previous) => {
        if (previous <= 1) {
          setRunning(false);
          return 0;
        }

        return previous - 1;
      });
    }, 1000);

    return () => {
      window.clearInterval(interval);
    };
  }, [running]);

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
      !userId ||
      roomId === null
    ) {
      return;
    }

    const occupant = members.find(
      (member) => member.seat_number === seatNumber
    );

    if (occupant && occupant.user_id !== userId) {
      return;
    }

    if (selectedSeat === seatNumber) {
      setShowSeatActions((previous) => !previous);
      return;
    }

    if (status !== "idle") return;

    const previousSeat = selectedSeat;

    mutationPending.current = true;
    setSeatBusy(true);

    setSelectedSeat(seatNumber);
    setShowSeatActions(false);
    setRoomError("");

    try {
      if (previousSeat !== null) {
        const { error: moveError } = await supabase
          .from("study_room_members")
          .update({
            seat_number: seatNumber,
          })
          .eq("user_id", userId)
          .eq("room_id", roomId);

        if (moveError) throw moveError;
      } else {
        const { error: insertError } = await supabase
          .from("study_room_members")
          .insert({
            user_id: userId,
            room_id: roomId,
            seat_number: seatNumber,
            status: "idle",
          });

        if (insertError) throw insertError;
      }
    } catch (err) {
      setSelectedSeat(previousSeat);

      setRoomError(
        err instanceof Error
          ? err.message
          : "Could not take this seat."
      );
    } finally {
      mutationPending.current = false;
      setSeatBusy(false);
      void refreshMembers();
    }
  }

  // --------------------------------------------------
  // START STUDYING
  // --------------------------------------------------

  function startStudying() {
    if (
      selectedSeat === null ||
      mutationPending.current
    ) {
      return;
    }

    setSecondsLeft(studyDuration);
    setRunning(true);
    setShowSeatActions(false);

    void updateStatus("studying").then((ok) => {
      if (!ok) setRunning(false);
    });
  }

  // --------------------------------------------------
  // TAKE A BREAK
  // --------------------------------------------------

  function takeBreak() {
    if (mutationPending.current) return;

    setSecondsLeft(BREAK_TIME);
    setRunning(true);
    setShowSeatActions(false);

    void updateStatus("break").then((ok) => {
      if (!ok) setRunning(false);
    });
  }

  // --------------------------------------------------
  // RESUME STUDYING
  // --------------------------------------------------

  function resumeStudying() {
    if (mutationPending.current) return;

    setSecondsLeft(studyDuration);
    setRunning(true);
    setShowSeatActions(false);

    void updateStatus("studying").then((ok) => {
      if (!ok) setRunning(false);
    });
  }

  // --------------------------------------------------
  // RESET TIMER
  // --------------------------------------------------

  function resetTimer() {
    setRunning(false);

    setSecondsLeft(
      status === "break"
        ? BREAK_TIME
        : studyDuration
    );
  }

  // --------------------------------------------------
  // LEAVE SEAT
  // --------------------------------------------------

  async function leaveSeat() {
    if (
      !userId ||
      roomId === null ||
      mutationPending.current
    ) {
      return;
    }

    mutationPending.current = true;
    setSeatBusy(true);

    const previousSeat = selectedSeat;
    const previousStatus = status;
    const previousSeconds = secondsLeft;
    const wasRunning = running;

    setRunning(false);
    setStatus("idle");
    setSecondsLeft(studyDuration);
    setSelectedSeat(null);
    setShowSeatActions(false);
    closeChat();

    try {
      const { error: leaveError } = await supabase
        .from("study_room_members")
        .delete()
        .eq("user_id", userId)
        .eq("room_id", roomId);

      if (leaveError) throw leaveError;
    } catch (err) {
      setSelectedSeat(previousSeat);
      setStatus(previousStatus);
      setSecondsLeft(previousSeconds);
      setRunning(wasRunning);

      setRoomError(
        err instanceof Error
          ? err.message
          : "Could not leave seat."
      );
    } finally {
      mutationPending.current = false;
      setSeatBusy(false);
      void refreshMembers();
    }
  }

  // --------------------------------------------------
  // TIMER PLAY / PAUSE
  // --------------------------------------------------

  function handleTimerButton() {
    if (selectedSeat === null) return;

    if (status === "idle") {
      startStudying();
      return;
    }

    if (secondsLeft === 0) {
      if (status === "break") {
        resumeStudying();
      } else {
        setSecondsLeft(studyDuration);
        setRunning(true);
      }

      return;
    }

    setRunning((previous) => !previous);
  }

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
          <p>{error || "Profile not found."}</p>

          <button
            type="button"
            onClick={() => navigate("/home")}
          >
            Back to Home
          </button>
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
        aria-label="Cozy Study Room"
      >
        {/* HEADER */}

        <header className="sr-header">
          <button
            type="button"
            className="sr-back"
            onClick={() => navigate("/home")}
          >
            <ArrowLeft size={18} />
            <span>Study Room</span>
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
                    Set time
                  </span>
                </>
              )}
            </button>

            <button
              type="button"
              className="sr-timer-control"
              disabled={selectedSeat === null}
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
              disabled={selectedSeat === null}
              onClick={resetTimer}
              aria-label="Reset timer"
            >
              <RotateCcw size={17} />
            </button>
          </div>

          {/* ONLINE STUDENTS */}

          <div className="sr-online">
            <Users size={16} />
            <span>{members.length}/3</span>
          </div>
        </header>

        {/* CHAT BUTTON WITH RED NOTIFICATION DOT */}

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
            {showChat ? "Close" : "Chat"}
          </span>

          {!showChat && hasUnreadMessages && (
            <span
              className="sr-chat-notification"
              aria-hidden="true"
            />
          )}
        </button>

        {/* CHAT PANEL */}

        {showChat && roomId !== null && userId && (
          <RoomChat
            roomId={roomId}
            userId={userId}
            myProfile={profile}
            canSend={selectedSeat !== null}
            onClose={closeChat}
          />
        )}

        {/* DESKS */}

        <div className="sr-room">
          <div className="sr-desks">
            {SEATS.map((seatNumber) => {
              const serverOccupant = members.find(
                (member) =>
                  member.seat_number === seatNumber
              );

              // Stable local seat rendering:
              // Never show your avatar at an old seat.

              const occupant =
                selectedSeat === seatNumber &&
                userId &&
                roomId !== null
                  ? {
                      user_id: userId,
                      room_id: roomId,
                      seat_number: seatNumber,
                      status,
                      profile,
                    }
                  : serverOccupant?.user_id === userId
                    ? undefined
                    : serverOccupant;

              const isMine =
                occupant?.user_id === userId;

              const occupantProfile = isMine
                ? profile
                : occupant?.profile;

              const image =
                occupant && occupantProfile
                  ? `/assets/study-room/avatar-${occupantProfile.avatar_id}-sitting.png`
                  : "/assets/study-room/desk-empty.png";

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
                    disabled={
                      (status !== "idle" && !isMine) ||
                      (!!occupant && !isMine) ||
                      (seatBusy && !isMine)
                    }
                    aria-label={
                      isMine
                        ? "Open your seat options"
                        : occupant
                          ? "Seat occupied"
                          : `Take seat ${seatNumber}`
                    }
                    aria-expanded={
                      isMine
                        ? showSeatActions
                        : undefined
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
                                : "☕ Break"}
                            </span>
                          )}
                        </>
                      ) : (
                        "+ Take Seat"
                      )}
                    </span>
                  </button>

                  {/* SEAT ACTIONS */}

                  {isMine && showSeatActions && (
                    <div className="sr-seat-actions">
                      <button
                        type="button"
                        className="sr-leave-action"
                        onClick={leaveSeat}
                      >
                        <LogOut size={15} />
                        Leave Seat
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* STUDY CONTROLS */}

          {!showTimerModal && (
            <div className="sr-bottom-panel">
              {selectedSeat === null ? (
                <p className="sr-hint">
                  ✨ Pick your favorite desk and start studying!
                </p>
              ) : (
                <div className="sr-controls">
                  {status === "idle" && (
                    <button
                      type="button"
                      className="sr-primary"
                      onClick={startStudying}
                    >
                      <Play size={18} />
                      Start Studying
                    </button>
                  )}

                  {status === "studying" && (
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

                        {running
                          ? "Pause"
                          : secondsLeft === 0
                            ? "New Session"
                            : "Continue"}
                      </button>

                      <button
                        type="button"
                        className="sr-secondary"
                        onClick={takeBreak}
                      >
                        <Coffee size={17} />
                        Take a Break
                      </button>
                    </>
                  )}

                  {status === "break" && (
                    <button
                      type="button"
                      className="sr-primary"
                      onClick={resumeStudying}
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
            <div
              className="sr-timer-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="sr-modal-title"
              onClick={(event) =>
                event.stopPropagation()
              }
            >
              <button
                type="button"
                className="sr-modal-close"
                onClick={() =>
                  setShowTimerModal(false)
                }
                aria-label="Close"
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
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
