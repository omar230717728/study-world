import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties, FormEvent, ReactNode } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, BookOpen, FileText, Sparkles, CircleHelp, Clock3, Pencil, Play, Pause, RotateCcw, Users, UserPlus, X, Check, Upload, Eye, Download, Trash2, MessageCircle, PanelRightOpen, Coffee } from "lucide-react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { requireWorldUser } from "../lib/worldAccess";
import StudySpaceChat from "../components/StudySpaceChat";
import StudySpaceAskDialog from "../components/StudySpaceAskDialog";
import { FocusModeBanner } from "../components/FocusModeBanner";
import { AppBreadcrumb } from "../components/AppBreadcrumb";
import { ModalFocusRoot } from "../components/ModalFocusRoot";
import { usePreferences } from "../components/PreferencesProvider";
import { loadPreferences } from "../lib/preferences";
import { playStudyRewardSound } from "../lib/studySounds";
import { useT } from "../i18n";
import "../styles/rooms.css";
import "../styles/study-space.css";

type Space = { id: number; name: string; owner_id: string | null };
type RoomPerson = { user_id: string; nickname: string; avatar_id: number; seat_number: number | null };
type FocusRewardSummary = { seconds: number; xp: number; coins: number };
const EMPTY_FOCUS_REWARDS: FocusRewardSummary = { seconds: 0, xp: 0, coins: 0 };
const BREAK_SECONDS = 5 * 60;
function aiRequestError(error: unknown, action: string) {
  if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
    return `${action} is taking longer than expected. Wait a moment, then try again.`;
  }
  if (error instanceof TypeError) {
    return `Could not reach the Study World AI server to ${action.toLowerCase()}. Check that it is running, then try again. This does not necessarily mean the Gemini key is invalid.`;
  }
  return error instanceof Error ? error.message : `Could not ${action.toLowerCase()}. Please try again.`;
}
type SpaceResource = {
  id: string;
  space_id: number;
  original_filename: string;
  storage_path: string;
  file_size_bytes: number;
  uploaded_by: string;
  created_at: string;
};
type SpaceSummary = {
  id: string;
  space_id: number;
  resource_id: string | null;
  source_name: string;
  content: string;
  created_by: string;
  created_at: string;
};
type InviteFriend = { student_id: string; nickname: string; avatar_id: number };
type QuizDifficulty = "easy" | "medium" | "hard";
type QuizQuestion = {
  question: string;
  options: string[];
  correct_index: number;
  explanation: string;
  hint: string;
};
type SpaceQuiz = {
  id: string;
  space_id: number;
  resource_id: string | null;
  source_name: string;
  title: string;
  difficulty: QuizDifficulty;
  questions: QuizQuestion[];
  created_by: string;
  created_at: string;
};
type QuizAttempt = {
  quiz_id: string;
  answers: number[];
  score: number;
  question_count: number;
  completed_at: string;
};
type StudyPanelTab = "materials" | "outputs" | "chat" | "members";

const DEFAULT_STUDY_MINUTES = 25;
const MAX_SEATS = 24;
const RESOURCE_BUCKET = "study-space-resources";
const MAX_PDF_BYTES = 20 * 1024 * 1024;
const AI_API_URL = import.meta.env.VITE_AI_API_URL
  || `${window.location.protocol}//${window.location.hostname}:5001`;

function formatTime(seconds: number) {
  const minutes = Math.floor(seconds / 60).toString().padStart(2, "0");
  const remaining = (seconds % 60).toString().padStart(2, "0");
  return `${minutes}:${remaining}`;
}

function formatFileSize(bytes: number) {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDifficulty(difficulty: QuizDifficulty) {
  return difficulty.charAt(0).toUpperCase() + difficulty.slice(1);
}

function roomAiConnectionError(error: unknown, fallback: string) {
  if (error instanceof TypeError && /fetch|network/i.test(error.message)) {
    return "Could not reach the AI server, so the key update could not be confirmed. Check that it is running, then refresh this room.";
  }
  return error instanceof Error ? error.message : fallback;
}

function normalizeSummaryMarkdown(content: string) {
  return content.replace(/\r\n?/g, "\n").split("\n").map(rawLine => {
    let line = rawLine.trimEnd().replace(/\\+$/, "");
    if (line.startsWith("**") && line.endsWith("**")) line = line.slice(2, -2);
    return line
      .replace(/\\([*#_`~])/g, "$1")
      .replace(/&#x20;|&#32;/gi, " ")
      .replace(/&nbsp;/gi, " ");
  }).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function renderSummaryInline(text: string): ReactNode[] {
  return text.split(/(\*\*.+?\*\*|\*[^*]+?\*)/g).filter(Boolean).map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return <strong key={index}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("*") && part.endsWith("*")) {
      return <em key={index}>{part.slice(1, -1)}</em>;
    }
    return part;
  });
}

function renderSummaryMarkdown(content: string) {
  const lines = normalizeSummaryMarkdown(content).split("\n");
  const blocks: ReactNode[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index].trim();
    if (!line) { index += 1; continue; }

    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      const text = renderSummaryInline(heading[2]);
      const key = `heading-${index}`;
      if (heading[1].length === 1) blocks.push(<h1 key={key}>{text}</h1>);
      else if (heading[1].length === 2) blocks.push(<h2 key={key}>{text}</h2>);
      else blocks.push(<h3 key={key}>{text}</h3>);
      index += 1;
      continue;
    }

    if (/^(?:---+|\*\*\*+|___+)$/.test(line)) {
      blocks.push(<hr key={`rule-${index}`} />);
      index += 1;
      continue;
    }

    const unordered = line.match(/^[-*+]\s+(.+)$/);
    const ordered = line.match(/^\d+[.)]\s+(.+)$/);
    if (unordered || ordered) {
      const isOrdered = Boolean(ordered);
      const items: string[] = [];
      while (index < lines.length) {
        const item = lines[index].trim().match(isOrdered ? /^\d+[.)]\s+(.+)$/ : /^[-*+]\s+(.+)$/);
        if (!item) break;
        items.push(item[1]);
        index += 1;
      }
      const listItems = items.map((item, itemIndex) => <li key={itemIndex}>{renderSummaryInline(item)}</li>);
      blocks.push(isOrdered
        ? <ol key={`list-${index}`}>{listItems}</ol>
        : <ul key={`list-${index}`}>{listItems}</ul>);
      continue;
    }

    if (line.startsWith(">")) {
      const quote: string[] = [];
      while (index < lines.length && lines[index].trim().startsWith(">")) {
        quote.push(lines[index].trim().replace(/^>\s?/, ""));
        index += 1;
      }
      blocks.push(<blockquote key={`quote-${index}`}>{renderSummaryInline(quote.join(" "))}</blockquote>);
      continue;
    }

    if (line.startsWith("```")) {
      index += 1;
      const code: string[] = [];
      while (index < lines.length && !lines[index].trim().startsWith("```")) {
        code.push(lines[index]);
        index += 1;
      }
      if (index < lines.length) index += 1;
      blocks.push(<pre key={`code-${index}`}><code>{code.join("\n")}</code></pre>);
      continue;
    }

    const paragraph = [line];
    index += 1;
    while (index < lines.length && lines[index].trim()
      && !/^(#{1,6})\s+/.test(lines[index].trim())
      && !/^(?:---+|\*\*\*+|___+)$/.test(lines[index].trim())
      && !/^[-*+]\s+/.test(lines[index].trim())
      && !/^\d+[.)]\s+/.test(lines[index].trim())
      && !lines[index].trim().startsWith(">")
      && !lines[index].trim().startsWith("```")) {
      paragraph.push(lines[index].trim());
      index += 1;
    }
    blocks.push(<p key={`paragraph-${index}`}>{renderSummaryInline(paragraph.join(" "))}</p>);
  }

  return blocks;
}

export default function StudySpacePage() {
  const navigate = useNavigate();
  const { spaceId } = useParams();
  const { preferences } = usePreferences();
  const t = useT(preferences.language);
  const [space, setSpace] = useState<Space | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [myProfile, setMyProfile] = useState<Omit<RoomPerson, "user_id" | "seat_number"> | null>(null);
  const [people, setPeople] = useState<RoomPerson[]>([]);
  const [presenceStatus, setPresenceStatus] = useState("connecting");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [mySeat, setMySeat] = useState<number | null>(null);
  const mySeatRef = useRef<number | null>(null);
  const [publishedSeat, setPublishedSeat] = useState<number | null>(null);
  const [seatBusy, setSeatBusy] = useState(false);
  const seatBusyRef = useRef(false);
  const [seatActionError, setSeatActionError] = useState("");
  const [timerMinutes, setTimerMinutes] = useState(() => loadPreferences().defaultTimerMinutes || DEFAULT_STUDY_MINUTES);
  const [confirmRemoveAiKey, setConfirmRemoveAiKey] = useState(false);
  const [focusBannerDismissed, setFocusBannerDismissed] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(DEFAULT_STUDY_MINUTES * 60);
  const [timerRunning, setTimerRunning] = useState(false);
  const [timerMode, setTimerMode] = useState<"study" | "break">("study");
  const [focusSessionActive, setFocusSessionActive] = useState(false);
  const focusSessionRewardsRef = useRef<FocusRewardSummary>(EMPTY_FOCUS_REWARDS);
  const [focusSessionRewards, setFocusSessionRewards] = useState<FocusRewardSummary>(EMPTY_FOCUS_REWARDS);
  const [showFocusRewardDialog, setShowFocusRewardDialog] = useState(false);
  const [focusNotice, setFocusNotice] = useState("");
  const [focusBusy, setFocusBusy] = useState(false);
  const focusTokenRef = useRef<string | null>(null);
  const [showLeaveSeatConfirm, setShowLeaveSeatConfirm] = useState(false);
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteFriends, setInviteFriends] = useState<InviteFriend[]>([]);
  const [inviteStatuses, setInviteStatuses] = useState<Record<string, "pending" | "member">>({});
  const [inviteLoading, setInviteLoading] = useState(false);
  const [inviteError, setInviteError] = useState("");
  const [sendingInviteId, setSendingInviteId] = useState<string | null>(null);
  const [showTimerSettings, setShowTimerSettings] = useState(false);
  const [draftMinutes, setDraftMinutes] = useState(String(DEFAULT_STUDY_MINUTES));
  const [studyPanelOpen, setStudyPanelOpen] = useState(false);
  const [studyPanelTab, setStudyPanelTab] = useState<StudyPanelTab>("materials");
  const [chatUnreadCount, setChatUnreadCount] = useState(0);
  const [roomAiKeyConfigured, setRoomAiKeyConfigured] = useState(false);
  const [roomAiKeyStatusLoaded, setRoomAiKeyStatusLoaded] = useState(false);
  const [roomAiKeyPromptDismissed, setRoomAiKeyPromptDismissed] = useState(false);
  const [showRoomAiKeyDialog, setShowRoomAiKeyDialog] = useState(false);
  const [roomAiKeyDraft, setRoomAiKeyDraft] = useState("");
  const [roomAiKeyBusy, setRoomAiKeyBusy] = useState(false);
  const [roomAiKeyStatus, setRoomAiKeyStatus] = useState("");
  const [roomAiKeyError, setRoomAiKeyError] = useState("");
  const [resources, setResources] = useState<SpaceResource[]>([]);
  const [resourcesLoading, setResourcesLoading] = useState(true);
  const [uploadingResource, setUploadingResource] = useState(false);
  const [resourceError, setResourceError] = useState("");
  const [resourceToRemove, setResourceToRemove] = useState<SpaceResource | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [previewResource, setPreviewResource] = useState<{ title: string; url: string; resource: SpaceResource } | null>(null);
  const [selectedResourceId, setSelectedResourceId] = useState<string | null>(null);
  const [summaries, setSummaries] = useState<SpaceSummary[]>([]);
  const [summariesLoading, setSummariesLoading] = useState(true);
  const [summaryGenerating, setSummaryGenerating] = useState(false);
  const [summaryError, setSummaryError] = useState("");
  const [showSummarySourcePicker, setShowSummarySourcePicker] = useState(false);
  const [summarySourceResourceId, setSummarySourceResourceId] = useState<string | null>(null);
  const [activeSummary, setActiveSummary] = useState<SpaceSummary | null>(null);
  const [showAskDialog, setShowAskDialog] = useState(false);
  const [askInitialResourceIds, setAskInitialResourceIds] = useState<string[]>([]);
  const [askSummaryId, setAskSummaryId] = useState<string | null>(null);
  const [quizzes, setQuizzes] = useState<SpaceQuiz[]>([]);
  const [quizAttempts, setQuizAttempts] = useState<Record<string, QuizAttempt>>({});
  const [quizzesLoading, setQuizzesLoading] = useState(true);
  const [quizGenerating, setQuizGenerating] = useState(false);
  const [quizError, setQuizError] = useState("");
  const [showQuizLibrary, setShowQuizLibrary] = useState(false);
  const [showQuizSourcePicker, setShowQuizSourcePicker] = useState(false);
  const [quizSourceResourceId, setQuizSourceResourceId] = useState<string | null>(null);
  const [quizDifficulty, setQuizDifficulty] = useState<QuizDifficulty>("medium");
  const [quizQuestionCount, setQuizQuestionCount] = useState(5);
  const [activeQuiz, setActiveQuiz] = useState<SpaceQuiz | null>(null);
  const [quizAnswers, setQuizAnswers] = useState<number[]>([]);
  const [quizQuestionIndex, setQuizQuestionIndex] = useState(0);
  const [quizHintVisible, setQuizHintVisible] = useState(false);
  const [quizSubmitted, setQuizSubmitted] = useState(false);
  const [quizSubmitBusy, setQuizSubmitBusy] = useState(false);
  const [submittedQuizScore, setSubmittedQuizScore] = useState<number | null>(null);
  const [submittedQuizXp, setSubmittedQuizXp] = useState<number | null>(null);
  const [quizLevelUp, setQuizLevelUp] = useState(false);
  const [quizNewLevel, setQuizNewLevel] = useState<number | null>(null);
  const [quizBestScore, setQuizBestScore] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const studyPanelContentRef = useRef<HTMLDivElement>(null);
  const studySummaryListRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    async function loadSpace() {
      const id = Number(spaceId);
      if (!Number.isSafeInteger(id) || id < 1) {
        setError("This room link is invalid.");
        setLoading(false);
        return;
      }
      const user = await requireWorldUser(navigate);
      if (!active || !user) return;
      const { data: profile, error: profileError } = await supabase.from("profiles")
        .select("nickname, avatar_id").eq("id", user.id).maybeSingle();
      if (!active) return;
      if (profileError || !profile) {
        setError("Could not load your character for this room.");
        setLoading(false);
        return;
      }
      const { data, error: spaceError } = await supabase.from("study_spaces")
        .select("id, name, owner_id").eq("id", id).maybeSingle();
      if (!active) return;
      if (spaceError || !data) setError("This room is unavailable or you do not have access to it.");
      else {
        setSpace(data as Space);
        setUserId(user.id);
        setMyProfile(profile);
      }
      setLoading(false);
    }
    void loadSpace();
    return () => { active = false; };
  }, [navigate, spaceId]);

  useEffect(() => {
    if (!space || !userId) return;
    let active = true;
    void (async () => {
      setRoomAiKeyError("");
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session?.access_token) throw new Error("Sign in again to manage this room’s AI key.");
        const response = await fetch(`${AI_API_URL}/api/study-spaces/${space.id}/ai-key`, {
          headers: { Authorization: `Bearer ${session.access_token}` },
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || "Could not check the room AI key.");
        if (active) {
          setRoomAiKeyConfigured(Boolean(result.configured));
          setRoomAiKeyStatusLoaded(true);
        }
      } catch (error) {
        if (active) {
          setRoomAiKeyError(roomAiConnectionError(error, "Could not check the room AI key."));
          setRoomAiKeyStatusLoaded(true);
        }
      }
    })();
    return () => { active = false; };
  }, [space, userId]);

  async function saveRoomAiKey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!space || roomAiKeyBusy || !roomAiKeyDraft.trim()) return;
    setRoomAiKeyBusy(true);
    setRoomAiKeyError("");
    setRoomAiKeyStatus("");
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error("Sign in again to save this room’s AI key.");
      const response = await fetch(`${AI_API_URL}/api/study-spaces/${space.id}/ai-key`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ apiKey: roomAiKeyDraft.trim() }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Could not save the room AI key.");
      setRoomAiKeyConfigured(true);
      setShowRoomAiKeyDialog(false);
      setRoomAiKeyDraft("");
      setRoomAiKeyStatus("Gemini key saved securely for this room. It is hidden after saving.");
    } catch (error) {
      setRoomAiKeyError(roomAiConnectionError(error, "Could not save the room AI key. Your saved key was not changed."));
    } finally {
      setRoomAiKeyBusy(false);
    }
  }

  async function removeRoomAiKey() {
    if (!space || roomAiKeyBusy || !confirmRemoveAiKey) return;
    setRoomAiKeyBusy(true);
    setRoomAiKeyError("");
    setRoomAiKeyStatus("");
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error("Sign in again to remove this room’s AI key.");
      const response = await fetch(`${AI_API_URL}/api/study-spaces/${space.id}/ai-key`, {
        method: "DELETE", headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Could not remove the room AI key.");
      setRoomAiKeyConfigured(false);
      setRoomAiKeyPromptDismissed(false);
      setRoomAiKeyDraft("");
      setConfirmRemoveAiKey(false);
      setRoomAiKeyStatus("The room’s Gemini key was removed. AI study tools are now unavailable until a key is added.");
    } catch (error) {
      setRoomAiKeyError(roomAiConnectionError(error, "Could not remove the room AI key. Your saved key was not changed."));
    } finally {
      setRoomAiKeyBusy(false);
    }
  }

  useEffect(() => {
    if (!studyPanelOpen) return;
    function closePanelOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setStudyPanelOpen(false);
    }
    window.addEventListener("keydown", closePanelOnEscape);
    return () => window.removeEventListener("keydown", closePanelOnEscape);
  }, [studyPanelOpen]);

  useEffect(() => {
    if (!studyPanelOpen) return;
    if (studyPanelContentRef.current) studyPanelContentRef.current.scrollTop = 0;
    if (studyPanelTab === "outputs" && studySummaryListRef.current) studySummaryListRef.current.scrollTop = 0;
  }, [studyPanelOpen, studyPanelTab]);

  useEffect(() => {
    if (!timerRunning) return;
    const interval = window.setInterval(() => {
      setSecondsLeft(current => Math.max(0, current - 1));
    }, 1000);
    return () => window.clearInterval(interval);
  }, [timerRunning]);

  useEffect(() => {
    if (!timerRunning || secondsLeft !== 0) return;
    void (async () => {
      if (timerMode === "break") {
        setTimerRunning(false);
        setTimerMode("study");
        setSecondsLeft(timerMinutes * 60);
        setFocusNotice("Break complete. Start your next study block when you’re ready.");
        return;
      }
      await finishFocusSession();
    })();
  }, [secondsLeft, timerRunning, timerMode, timerMinutes]);

  useEffect(() => {
    if (!timerRunning) return;
    let disposed = false;
    let heartbeatInFlight = false;
    const interval = window.setInterval(async () => {
      const token = focusTokenRef.current;
      if (!token || heartbeatInFlight) return;
      heartbeatInFlight = true;
      let heartbeatError: { message: string } | null = null;
      try {
        const { error } = await supabase.rpc("heartbeat_shared_room_focus", { p_token: token });
        heartbeatError = error;
      } catch (error) {
        heartbeatError = { message: error instanceof Error ? error.message : "Network request failed." };
      } finally {
        heartbeatInFlight = false;
      }
      if (!disposed && heartbeatError && focusTokenRef.current === token) {
        const saved = await stopFocusSegment();
        setTimerRunning(false);
        if (saved) setSeatActionError(`The study timer stopped after a connection delay. Saved your time so far. (${heartbeatError.message})`);
      }
    }, 60_000);
    return () => { disposed = true; window.clearInterval(interval); };
  }, [timerRunning]);

  const loadSeats = useCallback(async () => {
    if (!space || !userId) return;
    const { data, error: seatsError } = await supabase.rpc("get_study_space_seats", {
      p_space_id: space.id,
    });
    if (seatsError) {
      setSeatActionError(seatsError.message);
      return;
    }
    const rows = (data ?? []) as RoomPerson[];
    setPeople(
      rows.map(row => ({
        user_id: row.user_id,
        nickname: row.nickname,
        avatar_id: Number(row.avatar_id),
        seat_number: row.seat_number == null ? null : Number(row.seat_number),
      }))
    );
    // Keep local seat in sync unless a click is in flight.
    if (!seatBusyRef.current) {
      const mine = rows.find(row => row.user_id === userId);
      const serverSeat = mine?.seat_number == null ? null : Number(mine.seat_number);
      mySeatRef.current = serverSeat;
      setMySeat(serverSeat);
      setPublishedSeat(serverSeat);
    }
  }, [space, userId]);

  useEffect(() => {
    if (!space || !userId || !myProfile) return;
    void loadSeats();

    const channel = supabase.channel(`study-space:${space.id}`, {
      config: { private: true, presence: { key: userId } },
    });
    channel
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "study_space_members",
          filter: `space_id=eq.${space.id}`,
        },
        () => {
          void loadSeats();
        }
      )
      .subscribe(async status => {
        setPresenceStatus(status === "SUBSCRIBED" ? "connected" : status.toLowerCase());
        if (status === "SUBSCRIBED") {
          try {
            channelRef.current = channel;
            const seatToPublish = mySeatRef.current;
            const trackStatus = await channel.track({
              user_id: userId,
              ...myProfile,
              seat_number: seatToPublish ?? 0,
            });
            if (trackStatus === "ok") setPublishedSeat(seatToPublish);
            else setPresenceStatus("reconnecting");
          } catch {
            setPresenceStatus("reconnecting");
          }
        }
      });

    const poll = window.setInterval(() => {
      void loadSeats();
    }, 4000);

    return () => {
      window.clearInterval(poll);
      channelRef.current = null;
      void supabase.removeChannel(channel);
    };
  }, [space, userId, myProfile, loadSeats]);

  const loadResources = useCallback(async () => {
    if (!space) return;
    setResourcesLoading(true);
    const { data, error: loadError } = await supabase
      .from("study_space_resources")
      .select("id, space_id, original_filename, storage_path, file_size_bytes, uploaded_by, created_at")
      .eq("space_id", space.id)
      .order("created_at", { ascending: false });
    if (loadError) {
      setResourceError("Could not load shared PDFs. Check that the resource-library setup has been applied.");
      setResources([]);
    } else {
      setResourceError("");
      setResources((data ?? []) as SpaceResource[]);
    }
    setResourcesLoading(false);
  }, [space]);

  useEffect(() => {
    if (!space) return;
    void loadResources();
    const channel = supabase.channel(`study-space-resources:${space.id}`)
      .on("postgres_changes", {
        event: "INSERT", schema: "public", table: "study_space_resources", filter: `space_id=eq.${space.id}`,
      }, payload => {
        const resource = payload.new as SpaceResource;
        setResources(current => current.some(item => item.id === resource.id)
          ? current
          : [resource, ...current].sort((a, b) => b.created_at.localeCompare(a.created_at)));
      })
      .on("postgres_changes", {
        event: "DELETE", schema: "public", table: "study_space_resources",
      }, payload => {
        const removed = payload.old as Partial<SpaceResource>;
        if (removed.id && Number(removed.space_id) === space.id) {
          setResources(current => current.filter(item => item.id !== removed.id));
        }
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [space, loadResources]);

  const loadSummaries = useCallback(async () => {
    if (!space) return;
    setSummariesLoading(true);
    const { data, error: loadError } = await supabase
      .from("study_space_summaries")
      .select("id, space_id, resource_id, source_name, content, created_by, created_at")
      .eq("space_id", space.id)
      .order("created_at", { ascending: false });
    if (loadError) {
      setSummaryError("Shared summaries are not ready yet. Apply the shared-summary setup first.");
      setSummaries([]);
    } else {
      setSummaryError("");
      setSummaries((data ?? []) as SpaceSummary[]);
    }
    setSummariesLoading(false);
  }, [space]);

  useEffect(() => {
    if (!space) return;
    void loadSummaries();
    const channel = supabase.channel(`study-space-summaries:${space.id}`)
      .on("postgres_changes", {
        event: "INSERT", schema: "public", table: "study_space_summaries", filter: `space_id=eq.${space.id}`,
      }, payload => {
        const summary = payload.new as SpaceSummary;
        setSummaries(current => current.some(item => item.id === summary.id)
          ? current
          : [summary, ...current].sort((a, b) => b.created_at.localeCompare(a.created_at)));
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [space, loadSummaries]);

  const loadQuizzes = useCallback(async () => {
    if (!space || !userId) return;
    setQuizzesLoading(true);
    const [quizResult, attemptResult] = await Promise.all([
      supabase.from("study_space_quizzes")
        .select("id, space_id, resource_id, source_name, title, difficulty, questions, created_by, created_at")
        .eq("space_id", space.id)
        .order("created_at", { ascending: false }),
      supabase.from("study_space_quiz_attempts")
        .select("quiz_id, answers, score, question_count, completed_at")
        .eq("user_id", userId),
    ]);
    if (quizResult.error || attemptResult.error) {
      setQuizError("The quiz library is not ready yet. Apply the room-quiz setup first.");
      setQuizzes([]);
      setQuizAttempts({});
    } else {
      setQuizError("");
      setQuizzes((quizResult.data ?? []) as SpaceQuiz[]);
      setQuizAttempts(Object.fromEntries(
        ((attemptResult.data ?? []) as QuizAttempt[]).map(attempt => [attempt.quiz_id, attempt])
      ));
    }
    setQuizzesLoading(false);
  }, [space, userId]);

  useEffect(() => {
    if (!space || !userId) return;
    void loadQuizzes();
    const channel = supabase.channel(`study-space-quizzes:${space.id}:${userId}`)
      .on("postgres_changes", {
        event: "INSERT", schema: "public", table: "study_space_quizzes", filter: `space_id=eq.${space.id}`,
      }, payload => {
        const quiz = payload.new as SpaceQuiz;
        setQuizzes(current => current.some(item => item.id === quiz.id)
          ? current
          : [quiz, ...current].sort((a, b) => b.created_at.localeCompare(a.created_at)));
      })
      .on("postgres_changes", {
        event: "*", schema: "public", table: "study_space_quiz_attempts", filter: `user_id=eq.${userId}`,
      }, payload => {
        const attempt = payload.new as QuizAttempt;
        if (attempt.quiz_id && Array.isArray(attempt.answers)) {
          setQuizAttempts(current => ({ ...current, [attempt.quiz_id]: attempt }));
        }
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [space, userId, loadQuizzes]);

  async function uploadResource(file: File | undefined) {
    if (!timerRunning || !file || !space || !userId || uploadingResource) return;
    const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    if (!isPdf) {
      setResourceError("Choose a PDF file to add it to this room.");
      return;
    }
    if (file.size < 1 || file.size > MAX_PDF_BYTES) {
      setResourceError("PDFs must be smaller than 20 MB.");
      return;
    }

    setUploadingResource(true);
    setResourceError("");
    const storagePath = `${space.id}/${crypto.randomUUID()}.pdf`;
    try {
      const { error: storageError } = await supabase.storage.from(RESOURCE_BUCKET)
        .upload(storagePath, file, { contentType: "application/pdf", upsert: false });
      if (storageError) throw storageError;

      const { data, error: metadataError } = await supabase.from("study_space_resources")
        .insert({
          space_id: space.id,
          uploaded_by: userId,
          original_filename: file.name.slice(0, 255),
          storage_path: storagePath,
          file_size_bytes: file.size,
        })
        .select("id, space_id, original_filename, storage_path, file_size_bytes, uploaded_by, created_at")
        .single();
      if (metadataError) {
        await supabase.storage.from(RESOURCE_BUCKET).remove([storagePath]);
        throw metadataError;
      }
      const resource = data as SpaceResource;
      if (showSummarySourcePicker) setSummarySourceResourceId(resource.id);
      setResources(current => current.some(item => item.id === resource.id)
        ? current
        : [resource, ...current].sort((a, b) => b.created_at.localeCompare(a.created_at)));
    } catch (uploadError) {
      setResourceError(uploadError instanceof Error
        ? uploadError.message
        : "The PDF could not be uploaded. Please try again.");
    } finally {
      setUploadingResource(false);
    }
  }

  async function previewResourceFile(resource: SpaceResource) {
    if (!timerRunning) return;
    setResourceError("");
    const { data, error: signedUrlError } = await supabase.storage.from(RESOURCE_BUCKET)
      .createSignedUrl(resource.storage_path, 300);
    if (signedUrlError || !data) {
      setResourceError("Could not open this PDF. Please try again.");
      return;
    }
    setPreviewResource({ title: resource.original_filename, url: data.signedUrl, resource });
  }

  async function removeResource() {
    if (!timerRunning || !resourceToRemove || removeBusy) return;
    const resource = resourceToRemove;
    setRemoveBusy(true);
    setResourceError("");
    const { error: metadataError } = await supabase.from("study_space_resources")
      .delete().eq("id", resource.id).eq("space_id", resource.space_id);
    if (metadataError) {
      setResourceError("This PDF could not be removed from the room.");
      setRemoveBusy(false);
      return;
    }
    setResources(current => current.filter(item => item.id !== resource.id));
    setSelectedResourceId(current => current === resource.id ? null : current);
    setResourceToRemove(null);
    const { error: storageError } = await supabase.storage.from(RESOURCE_BUCKET).remove([resource.storage_path]);
    if (storageError) setResourceError("The PDF was removed from the room, but its stored file could not be cleaned up.");
    setRemoveBusy(false);
  }

  async function downloadResource(resource: SpaceResource) {
    if (!timerRunning) return;
    setResourceError("");
    const { data, error: signedUrlError } = await supabase.storage.from(RESOURCE_BUCKET)
      .createSignedUrl(resource.storage_path, 300, { download: resource.original_filename });
    if (signedUrlError || !data) {
      setResourceError("Could not download this PDF. Please try again.");
      return;
    }
    const link = document.createElement("a");
    link.href = data.signedUrl;
    link.download = resource.original_filename;
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  async function createOrOpenSummary(resourceOverride?: SpaceResource) {
    const summaryResource = resourceOverride ?? selectedResource;
    if (!timerRunning || !summaryResource || summaryGenerating) return;
    const savedSummary = summaries.find(item => item.resource_id === summaryResource.id);
    if (savedSummary) {
      setActiveSummary(savedSummary);
      return;
    }

    setSummaryGenerating(true);
    setSummaryError("");
    try {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session?.access_token) throw new Error("Sign in to create a shared summary.");
      const response = await fetch(`${AI_API_URL}/api/ai/summary`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ resourceId: summaryResource.id }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Could not create the shared summary.");
      const summary = result.summary as SpaceSummary;
      setSummaries(current => current.some(item => item.id === summary.id)
        ? current
        : [summary, ...current].sort((a, b) => b.created_at.localeCompare(a.created_at)));
      setActiveSummary(summary);
    } catch (generationError) {
      setSummaryError(generationError instanceof Error
        ? generationError.message
        : "Could not create the shared summary. Please try again.");
    } finally {
      setSummaryGenerating(false);
    }
  }

  function openSummaryAction() {
    setSummaryError("");
    if (!timerRunning) {
      setSummaryError("Start your focus timer before opening or creating a shared summary.");
      return;
    }
    setSummarySourceResourceId(null);
    setShowSummarySourcePicker(true);
  }

  function openAskAnything(resourceIds: string[] = [], summaryId: string | null = null) {
    setAskInitialResourceIds(resourceIds);
    setAskSummaryId(summaryId);
    setShowAskDialog(true);
  }

  function createSummaryFromPickedResource() {
    const resource = resources.find(item => item.id === summarySourceResourceId);
    if (!resource) {
      setSummaryError("Choose a PDF to create or open its shared summary.");
      return;
    }
    setSelectedResourceId(resource.id);
    setShowSummarySourcePicker(false);
    void createOrOpenSummary(resource);
  }

  async function generateRoomQuiz() {
    const quizSource = resources.find(resource => resource.id === quizSourceResourceId) ?? null;
    if (!timerRunning || !quizSource || quizGenerating) return;
    setQuizGenerating(true);
    setQuizError("");
    try {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session?.access_token) throw new Error("Sign in to create a room quiz.");
      const response = await fetch(`${AI_API_URL}/api/ai/quiz`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          resourceId: quizSource.id,
          difficulty: quizDifficulty,
          questionCount: quizQuestionCount,
        }),
        signal: AbortSignal.timeout(180_000),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Could not create the room quiz.");
      const quiz = result.quiz as SpaceQuiz;
      setQuizzes(current => current.some(item => item.id === quiz.id)
        ? current
        : [quiz, ...current].sort((a, b) => b.created_at.localeCompare(a.created_at)));
      setShowQuizSourcePicker(false);
      setShowQuizLibrary(false);
      startQuiz(quiz);
    } catch (generationError) {
      setQuizError(aiRequestError(generationError, "create the room quiz"));
    } finally {
      setQuizGenerating(false);
    }
  }

  function startQuiz(quiz: SpaceQuiz) {
    setActiveQuiz(quiz);
    setQuizAnswers(Array(quiz.questions.length).fill(-1));
    setQuizQuestionIndex(0);
    setQuizHintVisible(false);
    setQuizSubmitted(false);
    setSubmittedQuizScore(null);
    setSubmittedQuizXp(null);
    setQuizLevelUp(false);
    setQuizNewLevel(null);
    setQuizBestScore(null);
    setQuizError("");
  }

  function closeQuiz() {
    setActiveQuiz(null);
    setQuizAnswers([]);
    setQuizQuestionIndex(0);
    setQuizHintVisible(false);
    setQuizSubmitted(false);
    setSubmittedQuizScore(null);
    setSubmittedQuizXp(null);
    setQuizLevelUp(false);
    setQuizNewLevel(null);
    setQuizBestScore(null);
  }

  async function submitQuizAttempt() {
    if (!activeQuiz || !timerRunning || quizSubmitBusy || quizSubmitted) return;
    if (quizAnswers.some(answer => answer < 0)) {
      setQuizError("Choose an answer for each question before finishing.");
      return;
    }
    setQuizSubmitBusy(true);
    setQuizError("");
    const { data, error: submitError } = await supabase.rpc("submit_study_space_quiz_attempt", {
      p_quiz_id: activeQuiz.id,
      p_answers: quizAnswers,
    });
    if (submitError) {
      setQuizError(submitError.message || "Could not save your quiz result. Please try again.");
      setQuizSubmitBusy(false);
      return;
    }
    const result = (Array.isArray(data) ? data[0] : data) as {
      score?: number;
      question_count?: number;
      earned_xp?: number;
      level_up?: boolean;
      current_level?: number;
      best_score?: number;
    } | null;
    if (!result || typeof result.score !== "number") {
      setQuizError("Your result was not returned. Please try again.");
      setQuizSubmitBusy(false);
      return;
    }
    const attempt: QuizAttempt = {
      quiz_id: activeQuiz.id,
      answers: [...quizAnswers],
      score: result.score,
      question_count: result.question_count ?? activeQuiz.questions.length,
      completed_at: new Date().toISOString(),
    };
    setQuizAttempts(current => ({ ...current, [activeQuiz.id]: attempt }));
    setSubmittedQuizScore(result.score);
    setSubmittedQuizXp(result.earned_xp ?? 0);
    setQuizLevelUp(result.level_up ?? false);
    setQuizNewLevel(result.current_level ?? null);
    setQuizBestScore(result.best_score ?? result.score);
    setQuizSubmitted(true);
    setQuizSubmitBusy(false);
  }

  async function openInviteModal() {
    if (!space) return;
    setShowInviteModal(true);
    setInviteLoading(true);
    setInviteError("");
    const [friendsResult, membersResult, invitesResult] = await Promise.all([
      supabase.rpc("get_my_friendships"),
      supabase.from("study_space_members").select("user_id").eq("space_id", space.id),
      supabase.from("study_space_invites").select("invited_user_id, status").eq("space_id", space.id),
    ]);
    if (friendsResult.error || membersResult.error || invitesResult.error) {
      setInviteError("Could not load your classmates. Check that the room-invitation setup has been applied.");
      setInviteFriends([]);
      setInviteLoading(false);
      return;
    }
    const roomMembers = new Set((membersResult.data ?? []).map(member => member.user_id));
    const statuses: Record<string, "pending" | "member"> = {};
    for (const member of roomMembers) statuses[member] = "member";
    for (const invitation of invitesResult.data ?? []) {
      if (invitation.status === "pending") statuses[invitation.invited_user_id] = "pending";
    }
    setInviteStatuses(statuses);
    const friends = (friendsResult.data ?? []) as Array<{
      other_user_id: string; nickname: string; avatar_id: number; status: string;
    }>;
    setInviteFriends(friends.filter(friend => friend.status === "accepted")
      .map(friend => ({ student_id: friend.other_user_id, nickname: friend.nickname, avatar_id: friend.avatar_id }))
      .filter(friend => !roomMembers.has(friend.student_id)));
    setInviteLoading(false);
  }

  async function sendRoomInvite(friend: InviteFriend) {
    if (!space || sendingInviteId) return;
    setSendingInviteId(friend.student_id);
    setInviteError("");
    const { error: sendError } = await supabase.rpc("create_study_space_invite", {
      p_space_id: space.id,
      p_invited_user_id: friend.student_id,
    });
    if (sendError) setInviteError(sendError.message);
    else setInviteStatuses(current => ({ ...current, [friend.student_id]: "pending" }));
    setSendingInviteId(null);
  }

  async function stopFocusSegment() {
    const token = focusTokenRef.current;
    if (!token) return true;
    const { data, error: stopError } = await supabase.rpc("stop_shared_room_focus", { p_token: token });
    if (stopError) {
      setSeatActionError(`Study time could not be saved: ${stopError.message}`);
      return false;
    }
    if (!data || typeof data !== "object" || typeof data.studied_seconds !== "number" || typeof data.earned_xp !== "number") {
      // Older database versions stop the timer but return no reward receipt.
      // Missing totals must never be presented as a confirmed zero reward.
      focusTokenRef.current = null;
      clearSavedFocusToken();
      setTimerRunning(false);
      setFocusSessionActive(false);
      setSeatActionError("Your timer stopped, but the database returned no session totals. Apply the session-reward setup (migration 008), then refresh. Check Progress for time already recorded.");
      return false;
    }
    const result = data as Record<string, unknown>;
    const seconds = Math.max(0, Number(result.studied_seconds) || 0);
    const xp = Math.max(0, Number(result.earned_xp) || 0);
    const coins = Math.max(0, Number(result.earned_coins) || 0);
    const updatedRewards = {
      seconds: focusSessionRewardsRef.current.seconds + seconds,
      xp: focusSessionRewardsRef.current.xp + xp,
      coins: focusSessionRewardsRef.current.coins + coins,
    };
    focusSessionRewardsRef.current = updatedRewards;
    setFocusSessionRewards(updatedRewards);
    if (focusTokenRef.current === token) {
      focusTokenRef.current = null;
      clearSavedFocusToken();
    }
    return true;
  }

  function currentTimezone() {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  }

  function focusTokenStorageKey() {
    return userId && space ? `study-world:room-focus:${userId}:${space.id}` : null;
  }

  function readSavedFocusToken() {
    if (focusTokenRef.current) return focusTokenRef.current;
    const key = focusTokenStorageKey();
    if (!key) return null;
    try {
      return window.sessionStorage.getItem(key);
    } catch {
      return null;
    }
  }

  function saveFocusToken(token: string) {
    const key = focusTokenStorageKey();
    if (!key) return;
    try {
      window.sessionStorage.setItem(key, token);
    } catch {
      // The in-memory token still protects normal timer use if storage is unavailable.
    }
  }

  function clearSavedFocusToken() {
    const key = focusTokenStorageKey();
    if (!key) return;
    try {
      window.sessionStorage.removeItem(key);
    } catch {
      // Clearing tab storage is best-effort; the database token is already stopped.
    }
  }

  async function chooseSeat(seatNumber: number | null) {
    if (seatBusy || focusBusy || !space || !userId || !myProfile) return;
    const occupant = seatNumber === null
      ? undefined
      : people.find(person =>
        Number(person.seat_number) === seatNumber
        && person.user_id !== userId
      );
    if (occupant) {
      setSeatActionError("That desk is being used by a classmate. Choose another one.");
      return;
    }
    setSeatActionError("");

    // Only stop a live study segment when leaving/moving during focus.
    if (focusTokenRef.current) {
      setFocusBusy(true);
      const saved = await stopFocusSegment();
      setFocusBusy(false);
      if (!saved) {
        setSeatActionError("Could not save your study time before changing desks. Try again.");
        return;
      }
    }

    const previousSeat = mySeat;
    seatBusyRef.current = true;
    setSeatBusy(true);
    mySeatRef.current = seatNumber;
    setMySeat(seatNumber);
    setPublishedSeat(seatNumber);
    setTimerRunning(false);

    try {
      if (seatNumber === null) {
        const { error: standError } = await supabase.rpc("stand_from_study_space_seat", {
          p_space_id: space.id,
        });
        if (standError) throw standError;
      } else {
        const { data: taken, error: takeError } = await supabase.rpc("take_study_space_seat", {
          p_space_id: space.id,
          p_seat_number: seatNumber,
        });
        if (takeError) throw takeError;
        const confirmed = Number(taken);
        if (!Number.isInteger(confirmed) || confirmed < 1) {
          throw new Error("Could not confirm that desk. Please try again.");
        }
        mySeatRef.current = confirmed;
        setMySeat(confirmed);
        setPublishedSeat(confirmed);
      }

      // Best-effort presence publish so the "here now" list stays live.
      const channel = channelRef.current;
      if (channel) {
        void channel.track({
          user_id: userId,
          ...myProfile,
          seat_number: mySeatRef.current ?? 0,
        });
      }
      seatBusyRef.current = false;
      await loadSeats();
    } catch (seatError) {
      mySeatRef.current = previousSeat;
      setMySeat(previousSeat);
      setPublishedSeat(previousSeat);
      setSeatActionError(seatError instanceof Error ? seatError.message : "Could not update your shared desk.");
    } finally {
      seatBusyRef.current = false;
      setSeatBusy(false);
    }
  }

  async function startStudying() {
    if (timerMode !== "study" || mySeat === null || secondsLeft === 0 || seatBusy || focusBusy || !space) return;
    if (!userId || !myProfile) {
      setSeatActionError("Sign in again to start studying.");
      return;
    }
    const occupant = people.find(person => person.seat_number === mySeat && person.user_id !== userId);
    if (occupant) {
      setSeatActionError("That desk was just taken. Choose another one before starting.");
      setMySeat(null);
      return;
    }
    setSeatActionError("");
    setFocusBusy(true);
    try {
      const resumeToken = readSavedFocusToken();
      const { data: token, error: startError } = await supabase.rpc("start_shared_room_focus", {
        p_space_id: space.id,
        p_timezone: currentTimezone(),
        p_resume_token: resumeToken,
      });
      if (startError) throw startError;
      if (typeof token !== "string") throw new Error("The study timer did not start. Please try again.");
      focusTokenRef.current = token;
      saveFocusToken(token);

      if (channelRef.current && publishedSeat !== mySeat) {
        const result = await channelRef.current.track({
          user_id: userId,
          ...myProfile,
          seat_number: mySeat ?? 0,
        });
        if (result === "ok") setPublishedSeat(mySeat);
      }
      if (!focusSessionActive) {
        focusSessionRewardsRef.current = EMPTY_FOCUS_REWARDS;
        setFocusSessionRewards(EMPTY_FOCUS_REWARDS);
        setFocusSessionActive(true);
      }
      setFocusNotice("");
      setTimerRunning(true);
    } catch (studyError) {
      if (focusTokenRef.current) {
        await stopFocusSegment();
      }
      const message = studyError && typeof studyError === "object" && "message" in studyError
        && typeof studyError.message === "string"
        ? studyError.message
        : studyError instanceof Error ? studyError.message : "Could not start your study session.";
      setSeatActionError(message.includes("A study timer is already active in another tab.")
        ? `${message} If this is from a previous tab, close all other Study World tabs and wait up to 5 minutes for its saved session to expire. Your completed study time is saved.`
        : message);
    } finally {
      setFocusBusy(false);
    }
  }

  async function pauseStudying() {
    if (timerMode === "break") {
      setTimerRunning(false);
      return;
    }
    if (focusBusy) return;
    setFocusBusy(true);
    const saved = await stopFocusSegment();
    if (saved) setTimerRunning(false);
    setFocusBusy(false);
  }

  async function resetStudyTimer() {
    if (timerMode === "break") {
      setTimerRunning(false);
      setSecondsLeft(BREAK_SECONDS);
      return;
    }
    if (focusBusy) return;
    setFocusBusy(true);
    const saved = await stopFocusSegment();
    if (saved) {
      setTimerRunning(false);
      setSecondsLeft(timerMinutes * 60);
    }
    setFocusBusy(false);
  }

  async function saveTimerSettings() {
    if (timerMode === "break") return;
    const minutes = Number(draftMinutes);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 180) {
      setError("Choose a study time from 1 to 180 minutes.");
      return;
    }
    if (focusBusy) return;
    setFocusBusy(true);
    const saved = await stopFocusSegment();
    setFocusBusy(false);
    if (!saved) return;
    setTimerMinutes(minutes);
    setSecondsLeft(minutes * 60);
    setTimerRunning(false);
    setShowTimerSettings(false);
  }

  async function takeStudyBreak() {
    if (!focusSessionActive || focusBusy || timerMode === "break") return;
    setFocusBusy(true);
    setSeatActionError("");
    const saved = await stopFocusSegment();
    setFocusBusy(false);
    if (!saved) return;
    setTimerMode("break");
    setSecondsLeft(BREAK_SECONDS);
    setTimerRunning(true);
    setFocusNotice("");
  }

  function endStudyBreak() {
    if (timerMode !== "break") return;
    setTimerRunning(false);
    setTimerMode("study");
    setSecondsLeft(timerMinutes * 60);
    setFocusNotice("Break ended. Start your next study block when you’re ready.");
  }

  async function finishFocusSession() {
    if (!focusSessionActive || focusBusy) return;
    setFocusBusy(true);
    const saved = await stopFocusSegment();
    setFocusBusy(false);
    if (!saved) return;
    setTimerRunning(false);
    setTimerMode("study");
    setSecondsLeft(timerMinutes * 60);
    setFocusSessionActive(false);
    setFocusNotice("");
    playStudyRewardSound();
    setShowFocusRewardDialog(true);
  }

  async function leaveRoom() {
    if (timerRunning && !window.confirm("Leaving the room will stop your study timer. Leave the room?")) return;
    if (focusBusy) return;
    setFocusBusy(true);
    try {
      const saved = await stopFocusSegment();
      if (!saved) return;
      setTimerRunning(false);

      // Desk assignments are durable in the database so a refresh can restore
      // the user's seat. Leaving the room must explicitly release that seat;
      // otherwise classmates continue seeing an absent member at the desk.
      if (mySeat !== null && space) {
        const { error: standError } = await supabase.rpc("stand_from_study_space_seat", {
          p_space_id: space.id,
        });
        if (standError) {
          setSeatActionError("Your study time was saved, but your desk could not be released. Please try leaving again.");
          return;
        }
        mySeatRef.current = null;
        setMySeat(null);
        setPublishedSeat(null);
        setPeople(current => current.map(person => person.user_id === userId
          ? { ...person, seat_number: null }
          : person));
        const channel = channelRef.current;
        if (channel && myProfile && userId) {
          void channel.track({ user_id: userId, ...myProfile, seat_number: 0 });
        }
      }

      setTimerRunning(false);
      navigate("/rooms");
    } catch {
      setSeatActionError("Your study time was saved, but we could not release your desk. Please try leaving again.");
    } finally {
      setFocusBusy(false);
    }
  }

  const seatedCount = people.filter(person => Number(person.seat_number) > 0).length;
  const seatCount = Math.max(3, Math.min(MAX_SEATS, Math.max(people.length, seatedCount)));
  // Three desks stay evenly sized in the center; denser rooms shrink gradually.
  const deskWidth = seatCount <= 3 ? 30 : Math.max(12, 22 - Math.max(0, people.length - 3) * 1.2);
  const selectedSeat = mySeat;
  const selectedResource = resources.find(resource => resource.id === selectedResourceId) ?? null;
  const pickedExistingSummary = summaries.find(summary => summary.resource_id === summarySourceResourceId) ?? null;
  const studyPanelTabs: { id: StudyPanelTab; label: string; icon: ReactNode; count: number }[] = [
    { id: "materials", label: t("tabMaterials"), icon: <BookOpen size={17} aria-hidden="true" />, count: resources.length },
    { id: "outputs", label: t("tabOutputs"), icon: <Sparkles size={17} aria-hidden="true" />, count: summaries.length + quizzes.length },
    { id: "chat", label: t("tabChat"), icon: <MessageCircle size={17} aria-hidden="true" />, count: chatUnreadCount },
    { id: "members", label: t("tabMembers"), icon: <Users size={17} aria-hidden="true" />, count: people.length },
  ];

  return (
    <main className="sw-space-screen">
      <section className="sw-space-frame">
        {loading ? <p className="sw-rooms-status" role="status">✦ Opening room…</p> : error ? (
          <div className="sw-space-error"><p role="alert">{error}</p>
            <button type="button" className="sw-rooms-create" onClick={() => navigate("/rooms")}>{t("roomsBack")}</button>
          </div>
        ) : space && (
          <>
            <AppBreadcrumb
              items={[
                { label: t("crumbHome"), to: "/home" },
                { label: t("crumbRooms"), to: "/rooms" },
                { label: space.name },
              ]}
            />
            <div className={`sw-space-workbench${seatCount > 3 ? " sw-space-workbench-many-seats" : ""}`}>
              <header className="sw-space-hud">
                <button type="button" className="sw-rooms-back" onClick={leaveRoom}>
                  <ArrowLeft size={18} aria-hidden="true" /> {t("roomsBack")}
                </button>
                <div className="sw-space-timer" aria-label={`${timerMode === "break" ? "Break" : "Personal study"} timer, ${formatTime(secondsLeft)} remaining`}>
                  <Clock3 size={20} aria-hidden="true" />
                  <strong>{formatTime(secondsLeft)}</strong>
                  <button type="button" className="sw-space-timer-set" onClick={() => { setDraftMinutes(String(timerMinutes)); setShowTimerSettings(true); }} disabled={timerMode === "break"}>
                    <Pencil size={13} aria-hidden="true" /> {t("setTime")}
                  </button>
                  <button type="button" className="sw-space-timer-control" onClick={() => timerMode === "break" ? setTimerRunning(value => !value) : timerRunning ? void pauseStudying() : void startStudying()}
                    disabled={focusBusy || seatBusy || (timerMode === "study" && (selectedSeat === null || (!timerRunning && (secondsLeft === 0 || presenceStatus !== "connected"))))} aria-label={timerRunning ? "Pause timer" : timerMode === "break" ? "Resume break timer" : "Start study timer"}
                    title={timerMode === "break" ? timerRunning ? "Pause break" : "Resume break" : selectedSeat === null ? "Take a desk before starting" : timerRunning ? "Pause timer" : "Start timer"}>
                    {timerRunning ? <Pause size={17} /> : <Play size={17} />}
                  </button>
                  <button type="button" className="sw-space-timer-reset" onClick={() => void resetStudyTimer()} disabled={focusBusy} aria-label={timerMode === "break" ? "Reset break timer" : "Reset timer"}>
                    <RotateCcw size={15} />
                  </button>
                </div>
                <div className="sw-space-hud-right">
                  <div className="sw-space-online"><Users size={17} aria-hidden="true" /> {people.length} here</div>
                  <button type="button" className="sw-space-invite-trigger" onClick={() => void openInviteModal()}>
                    <UserPlus size={16} aria-hidden="true" /> {t("inviteFriends")}
                  </button>
                </div>
                <button type="button" className="sw-space-panel-toggle" onClick={() => setStudyPanelOpen(open => !open)}
                  aria-expanded={studyPanelOpen} aria-controls="sw-space-room-panel">
                  <PanelRightOpen size={17} aria-hidden="true" />
                  {studyPanelOpen ? t("closePanel") : t("studyPanel")}
                  {!studyPanelOpen && chatUnreadCount > 0 && <span className="sw-space-chat-unread" aria-label={`${chatUnreadCount} unread messages`}>
                    {chatUnreadCount > 99 ? "99+" : chatUnreadCount}
                  </span>}
                </button>
              </header>
              {showTimerSettings && (
                <form className="sw-space-timer-settings" onSubmit={(event: FormEvent<HTMLFormElement>) => { event.preventDefault(); saveTimerSettings(); }}>
                  <label htmlFor="sw-space-timer-minutes">Study time (minutes)</label>
                  <input id="sw-space-timer-minutes" type="number" min="1" max="180" value={draftMinutes}
                    onChange={event => setDraftMinutes(event.target.value)} autoFocus />
                  <button type="submit" aria-label="Save timer"><Check size={16} /></button>
                  <button type="button" aria-label="Cancel timer settings" onClick={() => setShowTimerSettings(false)}><X size={16} /></button>
                </form>
              )}
              <div className="sw-space-room-label">✦ {space.name.toUpperCase()} ✦</div>
              <div className="sw-space-desks" style={{ "--sw-desk-width": `${deskWidth}%`, "--sw-dense-desk-max": `${Math.max(110, 250 - people.length * 7)}px` } as CSSProperties}
                aria-label={`${seatCount} desks, ${people.length} people currently in the room`}>
                {Array.from({ length: seatCount }, (_, index) => {
                  const seatNumber = index + 1;
                  const rawOccupant = people.find(person =>
                    Number(person.seat_number) === seatNumber
                  );
                  // Ignore stale self-presence once we've stood up or moved away.
                  const occupant =
                    rawOccupant?.user_id === userId && mySeat !== seatNumber
                      ? undefined
                      : rawOccupant;
                  const isMine = mySeat === seatNumber;
                  const takenByOther = Boolean(occupant && occupant.user_id !== userId);
                  const image = isMine
                    ? `/assets/study-room/avatar-${myProfile?.avatar_id ?? 1}-sitting.png`
                    : occupant
                      ? `/assets/study-room/avatar-${occupant.avatar_id}-sitting.png`
                      : "/assets/study-room/desk-empty.png?v=3";
                  return (
                    <div className={`sw-space-desk${isMine ? " sw-space-desk-mine" : ""}`} key={seatNumber}>
                      <button type="button" className="sw-space-desk-button"
                        onClick={() => {
                          if (isMine) {
                            if (timerRunning) setShowLeaveSeatConfirm(true);
                            else void chooseSeat(null);
                            return;
                          }
                          void chooseSeat(seatNumber);
                        }}
                        disabled={seatBusy || takenByOther}
                        aria-label={isMine ? "Leave your desk" : takenByOther ? `Desk occupied by ${occupant?.nickname}` : `Take desk ${seatNumber}`}>
                        <span className="sw-space-desk-art"><img src={image} alt="" draggable={false} /></span>
                        <span className={`sw-space-desk-label${isMine ? " sw-space-desk-label-mine" : ""}`}>
                          {isMine ? `${myProfile?.nickname ?? "You"} (you)` : occupant ? occupant.nickname : "+ Take Seat"}
                        </span>
                      </button>
                    </div>
                  );
                })}
              </div>
              <div className="sw-space-bottom-controls" aria-label="Study controls">
                {seatActionError && <p className="sw-space-seat-error" role="alert">{seatActionError}</p>}
                {focusNotice && <p className="sw-space-focus-notice" role="status">{focusNotice}</p>}

                {selectedSeat === null ? (
                  <p className="sw-space-bottom-hint">Choose a desk to sit and start studying.</p>
                ) : secondsLeft === 0 && timerMode === "study" && !timerRunning ? (
                  <div className="sw-space-bottom-row">
                    <p className="sw-space-studying-status">✦ Study session complete ✦</p>
                    {focusSessionActive && (
                      <button type="button" className="sw-space-finish-action" onClick={() => void finishFocusSession()} disabled={focusBusy}>
                        <Check size={18} aria-hidden="true" /> Finish session
                      </button>
                    )}
                  </div>
                ) : focusSessionActive ? (
                  <div className="sw-space-bottom-row">
                    {timerMode === "break" ? (
                      <p className="sw-space-studying-status">☕ Break time · progress saved</p>
                    ) : timerRunning ? (
                      <p className="sw-space-studying-status">✦ Studying · click your desk to leave ✦</p>
                    ) : (
                      <p className="sw-space-studying-status">Ⅱ Paused · continue when ready</p>
                    )}
                    <div className="sw-space-session-actions" aria-label="Study session actions">
                      {timerMode === "break" ? (
                        <button type="button" className="sw-space-break-action" onClick={endStudyBreak} disabled={focusBusy}>
                          <Play size={18} aria-hidden="true" /> End break
                        </button>
                      ) : timerRunning ? (
                        <button type="button" className="sw-space-break-action" onClick={() => void takeStudyBreak()} disabled={focusBusy}>
                          <Coffee size={18} aria-hidden="true" /> Take a 5-minute break
                        </button>
                      ) : (
                        <button type="button" className="sw-space-start-study" onClick={() => void startStudying()} disabled={seatBusy || focusBusy}>
                          <Play size={18} aria-hidden="true" /> Continue Studying
                        </button>
                      )}
                      <button type="button" className="sw-space-finish-action" onClick={() => void finishFocusSession()} disabled={focusBusy}>
                        <Check size={18} aria-hidden="true" /> Finish session
                      </button>
                    </div>
                  </div>
                ) : (
                  <button type="button" className="sw-space-start-study" onClick={() => void startStudying()}
                    disabled={seatBusy || focusBusy}>
                    <Play size={17} aria-hidden="true" /> Start Studying
                  </button>
                )}
              </div>
              <aside id="sw-space-room-panel" className="sw-space-drawer" aria-label={`${space.name} room panel`}
                hidden={!studyPanelOpen}>
                <header className="sw-space-drawer-heading">
                  <div><span className="sw-rooms-eyebrow">✦ ROOM WORKSPACE ✦</span><strong>{space.name}</strong></div>
                  <button type="button" onClick={() => setStudyPanelOpen(false)} aria-label="Close room panel"><X size={19} /></button>
                </header>
                <div className="sw-space-drawer-scroll">
                {!timerRunning && !focusBannerDismissed && (
                  <FocusModeBanner locked onDismiss={() => setFocusBannerDismissed(true)} />
                )}
                <nav className="sw-space-drawer-tabs" aria-label="Room workspace sections">
                  {studyPanelTabs.map(tab => (
                    <button type="button" key={tab.id} aria-pressed={studyPanelTab === tab.id}
                      aria-controls="sw-space-drawer-content" onClick={() => setStudyPanelTab(tab.id)}>
                      {tab.icon}<span>{tab.label}</span><small>{tab.count > 99 ? "99+" : tab.count}</small>
                    </button>
                  ))}
                </nav>
                <section className="sw-space-output-pinned" hidden={studyPanelTab !== "outputs"} aria-label="Study tools">
                  <h2><Sparkles size={18} aria-hidden="true" /> {t("studyTools")}</h2>
                  <div className="sw-space-output-actions">
                    <button type="button" className="sw-space-tool-card sw-space-summary-action"
                      onClick={openSummaryAction} disabled={summaryGenerating || summariesLoading}>
                      {summaryGenerating ? <Clock3 size={20} aria-hidden="true" /> : <FileText size={20} aria-hidden="true" />}
                      <span>{summaryGenerating ? "Creating summary…" : summariesLoading ? "Loading summaries…" : resources.length ? "Create or open shared summary" : "Choose a PDF for summary"}</span>
                      <small>{!timerRunning ? t("startFocusFirst") : resourcesLoading ? "Loading class PDFs…" : resources.length ? "Choose one PDF each time" : "Add a PDF in Materials first"}</small>
                    </button>
                    <button type="button" className={`sw-space-tool-card sw-space-summary-action sw-space-ask-trigger${timerRunning ? "" : " sw-space-tool-card-locked"}`}
                      onClick={() => openAskAnything()} disabled={!timerRunning}
                      title={!timerRunning ? t("startFocusFirst") : undefined}>
                      <MessageCircle size={20} aria-hidden="true" /><span>{t("askAnything")}</span>
                      <small>{timerRunning ? "Ask questions across up to 5 room PDFs" : t("startFocusFirst")}</small>
                    </button>
                    <p className="sw-space-ai-note">PDF text is sent to Gemini; the original stays in the room. {roomAiKeyConfigured ? "Room AI is ready." : "The room owner needs to add a Gemini key in Members."}</p>
                    {summaryError && <p className="sw-space-resource-error" role="alert">{summaryError}</p>}
                    <button type="button" className={`sw-space-tool-card sw-space-summary-action${timerRunning ? "" : " sw-space-tool-card-locked"}`}
                      onClick={() => { setShowQuizLibrary(true); setShowQuizSourcePicker(false); setQuizError(""); }}
                      disabled={!timerRunning || quizzesLoading}>
                      <CircleHelp size={20} aria-hidden="true" /><span>Quiz Library</span>
                      <small>{!timerRunning ? "Start studying to unlock quizzes" : quizzesLoading ? "Loading room quizzes…" : `${quizzes.length} shared quizzes · Open library`}</small>
                    </button>
                  </div>
                </section>
                <section className="sw-space-materials-toolbar" hidden={studyPanelTab !== "materials"} aria-label="Add class material">
                  <div className="sw-space-materials-toolbar-heading">
                    <h2><BookOpen size={18} aria-hidden="true" /> Resources</h2>
                    <p>Share a PDF with everyone in this room.</p>
                  </div>
                  {timerRunning ? (
                    <label className="sw-space-upload-button" title="Choose a PDF to share with this room">
                      <Upload size={16} aria-hidden="true" />
                      {uploadingResource ? "Adding class material…" : "Add class material"}
                      <input ref={fileInputRef} className="sw-space-file-input" type="file" accept=".pdf,application/pdf"
                        aria-label="Choose a PDF to share with this room" disabled={uploadingResource} onChange={event => {
                          const file = event.currentTarget.files?.[0];
                          void uploadResource(file);
                          event.currentTarget.value = "";
                        }} />
                    </label>
                  ) : (
                    <button type="button" className="sw-space-upload-button is-locked" disabled
                      title="Start studying first; then you can add a class PDF">
                      <Upload size={16} aria-hidden="true" /> Add class material
                    </button>
                  )}
                  <p className="sw-space-resource-hint">PDF only · up to 20 MB · shared with this room</p>
                  {!timerRunning && (
                    <p className="sw-space-locked-note" role="status">
                      To add class material, choose a desk and press <strong>Play</strong> on your focus timer first. Then return here.
                    </p>
                  )}
                  {resourceError && <p className="sw-space-resource-error" role="alert">{resourceError}</p>}
                </section>
                <div id="sw-space-drawer-content" ref={studyPanelContentRef}
                  className={`sw-space-drawer-content${studyPanelTab === "outputs" ? " is-outputs" : ""}`}
                  tabIndex={0} aria-label="Room panel content">
                {studyPanelTab === "materials" && <aside className="sw-space-sources">
                <div className="sw-space-resource-list" aria-live="polite">
                  {resourcesLoading ? (
                    <p className="sw-space-resource-empty">✦ Loading shared PDFs…</p>
                  ) : resources.length === 0 ? (
                    <div className="sw-space-empty-note">
                      <FileText size={22} aria-hidden="true" />
                      <strong>{uploadingResource ? "Adding your PDF…" : "No class materials yet"}</strong>
                      <span>Add a PDF here so everyone can use the same source.</span>
                    </div>
                  ) : resources.map(resource => (
                    <article className={`sw-space-resource-item${selectedResourceId === resource.id ? " sw-space-resource-item-selected" : ""}`} key={resource.id}>
                      <button type="button" className="sw-space-resource-select" aria-pressed={selectedResourceId === resource.id}
                        disabled={!timerRunning}
                        onClick={() => { setSelectedResourceId(current => current === resource.id ? null : resource.id); setSummaryError(""); }}>
                        <FileText size={19} aria-hidden="true" />
                        <span className="sw-space-resource-info">
                          <strong title={resource.original_filename}>{resource.original_filename}</strong>
                          <small>{selectedResourceId === resource.id ? "Selected source · " : ""}{formatFileSize(resource.file_size_bytes)} · PDF</small>
                        </span>
                      </button>
                      <div className="sw-space-resource-actions">
                        <button type="button" aria-label={`Preview ${resource.original_filename}`} title="Preview PDF"
                          onClick={() => void previewResourceFile(resource)} disabled={!timerRunning}><Eye size={15} /></button>
                        <button type="button" aria-label={`Remove ${resource.original_filename}`} title="Remove PDF"
                          onClick={() => setResourceToRemove(resource)} disabled={!timerRunning}><Trash2 size={15} /></button>
                      </div>
                    </article>
                  ))}
                </div>
                </aside>}
                {studyPanelTab === "outputs" && <aside className="sw-space-tools sw-space-output-summaries">
                  <h2 className="sw-space-summary-list-title">Shared Summaries</h2>
                  <div ref={studySummaryListRef} className="sw-space-summary-list" aria-label="Shared summaries">
                    {summariesLoading ? <p className="sw-space-resource-empty">✦ Loading summaries…</p>
                      : summaries.length === 0 ? <p className="sw-space-resource-empty">No shared summaries yet. Choose a PDF to create one.</p>
                        : summaries.map(summary => (
                          <button type="button" className="sw-space-summary-link" key={summary.id} onClick={() => setActiveSummary(summary)} disabled={!timerRunning}>
                            <FileText size={15} aria-hidden="true" />
                            <span><strong>{summary.source_name}</strong><small>Shared summary · {new Date(summary.created_at).toLocaleDateString()}</small></span>
                          </button>
                        ))}
                  </div>
                </aside>}
                <div className="sw-space-chat-slot" hidden={studyPanelTab !== "chat"}>
                  {userId && myProfile && <StudySpaceChat spaceId={space.id} userId={userId}
                    myProfile={myProfile} canSend={timerRunning} embedded active={studyPanelOpen && studyPanelTab === "chat"}
                    onUnreadCountChange={setChatUnreadCount} />}
                </div>
                {studyPanelTab === "members" && <section className="sw-space-members-panel" aria-label="Room members">
                  <h2><Users size={18} aria-hidden="true" /> Here now <span>{people.length}</span></h2>
                  {space.owner_id === userId && <section className="sw-space-ai-key-card" aria-labelledby="sw-space-ai-key-title">
                    <div className="sw-space-ai-key-heading"><Sparkles size={18} aria-hidden="true" /><div>
                      <h3 id="sw-space-ai-key-title">Room AI key</h3>
                      <p>{roomAiKeyConfigured ? "A Gemini key is connected to this room." : "Add a Gemini key to unlock summaries, quizzes, and Ask anything."}</p>
                    </div></div>
                    <form onSubmit={event => void saveRoomAiKey(event)}>
                      <label htmlFor="sw-space-gemini-key">Gemini API key</label>
                      <input id="sw-space-gemini-key" type="password" autoComplete="new-password"
                        value={roomAiKeyDraft} onChange={event => setRoomAiKeyDraft(event.target.value)}
                        placeholder={roomAiKeyConfigured ? "Enter a new key to replace the saved one" : "Paste your Gemini API key"}
                        maxLength={256} />
                      <small>The key is encrypted on the AI server and never shown to other room members. AI usage counts toward the owner’s Gemini account.</small>
                      <div className="sw-space-ai-key-actions">
                        <button type="submit" disabled={roomAiKeyBusy || roomAiKeyDraft.trim().length < 20}>
                          {roomAiKeyBusy ? "Saving…" : roomAiKeyConfigured ? "Replace key" : "Save key"}
                        </button>
                        {roomAiKeyConfigured && (
                          <button
                            type="button"
                            className="is-remove"
                            onClick={() => setConfirmRemoveAiKey(true)}
                            disabled={roomAiKeyBusy}
                          >
                            Remove key
                          </button>
                        )}
                      </div>
                    </form>
                    {confirmRemoveAiKey && (
                      <ModalFocusRoot
                        active
                        className="sw-space-confirm-modal"
                        role="alertdialog"
                        aria-labelledby="sw-remove-ai-key-title"
                        aria-describedby="sw-remove-ai-key-desc"
                        onEscape={() => { if (!roomAiKeyBusy) setConfirmRemoveAiKey(false); }}
                      >
                        <h3 id="sw-remove-ai-key-title">{t("removeAiKeyConfirmTitle")}</h3>
                        <p id="sw-remove-ai-key-desc">{t("removeAiKeyConfirmBody")}</p>
                        <div className="sw-space-ai-key-actions">
                          <button type="button" className="is-remove" onClick={() => void removeRoomAiKey()} disabled={roomAiKeyBusy}>
                            {roomAiKeyBusy ? "Removing…" : t("removeAiKeyConfirm")}
                          </button>
                          <button type="button" onClick={() => setConfirmRemoveAiKey(false)} disabled={roomAiKeyBusy}>{t("cancel")}</button>
                        </div>
                      </ModalFocusRoot>
                    )}
                    {roomAiKeyStatus && <p className="sw-space-ai-key-status" role="status">{roomAiKeyStatus}</p>}
                    {roomAiKeyError && <p className="sw-space-ai-key-error" role="alert">{roomAiKeyError}</p>}
                  </section>}
                  {people.length === 0 ? (
                    <div className="sw-space-members-empty"><Users size={25} aria-hidden="true" />
                      <strong>No one is here yet</strong><span>Invite a friend to study together in this room.</span>
                    </div>
                  ) : (
                    <div className="sw-space-members-list" aria-live="polite">
                      {people.map(person => (
                        <article className="sw-space-member" key={person.user_id}>
                          <span className="sw-space-member-avatar"><img src={`/assets/study-room/avatar-${person.avatar_id}-sitting.png`} alt="" /></span>
                          <span className="sw-space-member-details"><strong>{person.nickname}{person.user_id === userId ? " (you)" : ""}</strong>
                            <small>{person.seat_number === null ? "In the room" : `Desk ${person.seat_number}`}</small></span>
                          {preferences.showOnlineStatus ? (
                            <span className="sw-space-member-online" aria-label="Online" title="Online" />
                          ) : (
                            <span className="sw-space-member-online is-hidden" aria-label={t("onlineHidden")} title={t("onlineHidden")} />
                          )}
                        </article>
                      ))}
                    </div>
                  )}
                </section>}
                </div>
                </div>
              </aside>
            </div>
            {showSummarySourcePicker && (
              <div className="sw-space-modal-backdrop" role="presentation" onMouseDown={event => {
                if (event.target === event.currentTarget) setShowSummarySourcePicker(false);
              }}>
                <ModalFocusRoot
                  active
                  className="sw-space-summary-source-modal"
                  aria-labelledby="sw-space-summary-source-title"
                  onEscape={() => setShowSummarySourcePicker(false)}
                >
                  <header>
                    <div><span className="sw-rooms-eyebrow">✦ SHARED ROOM SUMMARY ✦</span><h2 id="sw-space-summary-source-title">Choose a PDF</h2></div>
                    <button type="button" className="sw-space-modal-close" aria-label="Close PDF selection"
                      onClick={() => setShowSummarySourcePicker(false)}><X size={20} /></button>
                  </header>
                  <p className="sw-space-quiz-intro">Select a class PDF. We’ll open its saved summary or create one for everyone in this room.</p>
                  <div className="sw-space-summary-upload">
                    <label className="sw-space-upload-button">
                      <Upload size={18} aria-hidden="true" />
                      {uploadingResource ? "Uploading PDF…" : "Upload a PDF"}
                      <input className="sw-space-file-input" type="file" accept=".pdf,application/pdf"
                        aria-label="Upload a PDF for this summary" disabled={!timerRunning || uploadingResource}
                        onChange={event => {
                          const file = event.currentTarget.files?.[0];
                          event.currentTarget.value = "";
                          void uploadResource(file);
                        }} />
                    </label>
                    <p>PDF · up to 20 MB · shared with this room</p>
                    {resourceError && <p className="sw-space-resource-error" role="alert">{resourceError}</p>}
                    {uploadingResource && <p role="status">Uploading your PDF. Keep this window open.</p>}
                  </div>
                  <div className="sw-space-summary-source-list" role="radiogroup" aria-label="PDF to summarize">
                    {resourcesLoading ? <p className="sw-space-resource-empty">✦ Loading class PDFs…</p>
                      : resources.length === 0 ? (
                        <div className="sw-space-empty-note">
                          <FileText size={22} aria-hidden="true" />
                          <strong>No PDFs in this room yet</strong>
                          <span>Use “Upload a PDF” above. Once uploaded, it will be selected for your summary.</span>
                        </div>
                      ) : resources.map(resource => {
                        const saved = summaries.some(item => item.resource_id === resource.id);
                        const isSelected = summarySourceResourceId === resource.id;
                        return (
                          <button type="button" role="radio" aria-checked={isSelected}
                            className={`sw-space-summary-source-option${isSelected ? " is-selected" : ""}`}
                            key={resource.id} onClick={() => setSummarySourceResourceId(resource.id)}>
                            <FileText size={18} aria-hidden="true" />
                            <span><strong>{resource.original_filename}</strong><small>{saved ? "Saved summary · opens without another AI request" : "No summary yet · create one for the room"}</small></span>
                            <span className="sw-space-summary-source-check" aria-hidden="true">{isSelected ? "✓" : ""}</span>
                          </button>
                        );
                      })}
                  </div>
                  {pickedExistingSummary && (
                    <aside className="sw-space-summary-existing" role="status" aria-live="polite">
                      <div className="sw-space-summary-existing-heading">
                        <Check size={17} aria-hidden="true" />
                        <div><strong>A shared summary already exists</strong><span>This PDF won’t create another summary or use Gemini.</span></div>
                      </div>
                      <div className="sw-space-summary-preview-content" aria-label="Preview of the saved summary">
                        {renderSummaryMarkdown(pickedExistingSummary.content)}
                      </div>
                      <small>Choose “Open summary” below to read the saved version.</small>
                    </aside>
                  )}
                  {!timerRunning && <p className="sw-space-chat-locked-note">Start your focus timer before opening or creating a summary.</p>}
                  <footer className="sw-space-summary-source-actions">
                    <button type="button" className="sw-space-quiz-secondary" onClick={() => setShowSummarySourcePicker(false)}>Cancel</button>
                    <button type="button" className="sw-space-quiz-primary" onClick={createSummaryFromPickedResource}
                      disabled={!timerRunning || !resources.some(item => item.id === summarySourceResourceId) || summaryGenerating || resourcesLoading || summariesLoading}>
                      {summarySourceResourceId && summaries.some(item => item.resource_id === summarySourceResourceId) ? "Open summary" : "Create summary"}
                    </button>
                  </footer>
                </ModalFocusRoot>
              </div>
            )}
            {showAskDialog && space && (
              <StudySpaceAskDialog
                spaceId={space.id}
                resources={resources}
                canAsk={timerRunning}
                initialResourceIds={askInitialResourceIds}
                initialSummaryId={askSummaryId}
                onClose={() => setShowAskDialog(false)}
              />
            )}
            {showQuizLibrary && (
              <div className="sw-space-modal-backdrop" role="presentation" onMouseDown={event => {
                if (event.target === event.currentTarget && !quizGenerating) { setShowQuizLibrary(false); setShowQuizSourcePicker(false); }
              }}>
                <ModalFocusRoot
                  active
                  className="sw-space-quiz-modal"
                  aria-labelledby="sw-space-quiz-library-title"
                  onEscape={() => { if (!quizGenerating) { setShowQuizLibrary(false); setShowQuizSourcePicker(false); } }}
                >
                  <header>
                    <div><span className="sw-rooms-eyebrow">✦ SHARED ROOM QUIZZES ✦</span><h2 id="sw-space-quiz-library-title">Quiz Library</h2></div>
                    <button type="button" className="sw-space-modal-close" aria-label="Close quiz library"
                      onClick={() => { setShowQuizLibrary(false); setShowQuizSourcePicker(false); }} disabled={quizGenerating}><X size={20} /></button>
                  </header>
                  {showQuizSourcePicker ? (
                    <>
                      <p className="sw-space-quiz-intro">Choose a room PDF and set the quiz level and length. The finished quiz will be saved for everyone in this room.</p>
                      {resourcesLoading ? <p className="sw-space-resource-empty">✦ Loading room PDFs…</p>
                        : resources.length === 0 ? (
                          <div className="sw-space-quiz-source-empty">
                            <FileText size={28} aria-hidden="true" />
                            <strong>No PDFs in this room yet</strong>
                            <p>Upload a PDF in the Resources panel, then return here to create a quiz from it.</p>
                          </div>
                        ) : (
                          <div className="sw-space-quiz-source-list" role="group" aria-label="Choose a PDF for your quiz">
                            {resources.map(resource => (
                              <button type="button" aria-pressed={quizSourceResourceId === resource.id}
                                className={"sw-space-quiz-source" + (quizSourceResourceId === resource.id ? " is-selected" : "")}
                                key={resource.id} onClick={() => {
                                  setQuizSourceResourceId(current => current === resource.id ? null : resource.id);
                                  setQuizError("");
                                }}>
                                <FileText size={19} aria-hidden="true" />
                                <span><strong>{resource.original_filename}</strong><small>{formatFileSize(resource.file_size_bytes)} · PDF</small></span>
                                <i aria-hidden="true">{quizSourceResourceId === resource.id ? <Check size={16} /> : null}</i>
                              </button>
                            ))}
                          </div>
                        )}
                      {resources.length > 0 && !resourcesLoading && (
                        <div className="sw-space-quiz-settings">
                          <div className="sw-space-quiz-setting" role="group" aria-label="Quiz difficulty">
                            <strong>Difficulty</strong>
                            <div className="sw-space-quiz-setting-options">
                              {(["easy", "medium", "hard"] as const).map(level => (
                                <button type="button" key={level} aria-pressed={quizDifficulty === level}
                                  className={quizDifficulty === level ? "is-selected" : ""}
                                  onClick={() => setQuizDifficulty(level)}>{formatDifficulty(level)}</button>
                              ))}
                            </div>
                            <small>Recall · understand · analyze</small>
                          </div>
                          <div className="sw-space-quiz-setting" role="group" aria-label="Number of questions">
                            <strong>Length</strong>
                            <div className="sw-space-quiz-setting-options">
                              {([{ label: "Fewer", count: 5 }, { label: "Standard", count: 10 }, { label: "More", count: 15 }] as const).map(option => (
                                <button type="button" key={option.count} aria-pressed={quizQuestionCount === option.count}
                                  className={quizQuestionCount === option.count ? "is-selected" : ""}
                                  onClick={() => setQuizQuestionCount(option.count)}>{option.label}<small>{option.count}</small></button>
                              ))}
                            </div>
                          </div>
                        </div>
                      )}
                      {quizError && <p className="sw-space-resource-error" role="alert">{quizError}</p>}
                      <footer className="sw-space-quiz-footer">
                        <button type="button" className="sw-space-quiz-secondary"
                          onClick={() => { setShowQuizSourcePicker(false); setQuizError(""); }} disabled={quizGenerating}>Back to library</button>
                        <button type="button" className="sw-space-quiz-primary" onClick={() => void generateRoomQuiz()}
                          disabled={!quizSourceResourceId || !resources.some(resource => resource.id === quizSourceResourceId) || resourcesLoading || quizGenerating || !timerRunning}>
                          <Sparkles size={15} aria-hidden="true" /> {quizGenerating ? "Creating quiz…" : "Generate quiz"}
                        </button>
                      </footer>
                      {!timerRunning && <p className="sw-space-ai-note">Start studying to generate a room quiz.</p>}
                    </>
                  ) : (
                    <>
                      <p className="sw-space-quiz-intro">Saved quizzes stay the same for everyone. Retake one whenever you want.</p>
                      <div className="sw-space-quiz-generate">
                        <div><strong>Make a quiz from a room PDF</strong><small>Choose a PDF in the next step</small></div>
                        <button type="button" onClick={() => { setQuizSourceResourceId(null); setQuizError(""); setShowQuizSourcePicker(true); }}
                          disabled={quizGenerating || !timerRunning}>
                          <Sparkles size={16} aria-hidden="true" /> Create quiz
                        </button>
                      </div>
                      {!timerRunning && <p className="sw-space-ai-note">Start studying to create or take a quiz.</p>}
                      <p className="sw-space-ai-note">Choose difficulty and length. New quizzes avoid reusing earlier questions and correct answers from the same PDF.</p>
                      {quizError && <p className="sw-space-resource-error" role="alert">{quizError}</p>}
                    </>
                  )}
                  {!showQuizSourcePicker && <div className="sw-space-quiz-list" aria-live="polite">
                    {quizzesLoading ? <p className="sw-space-resource-empty">✦ Loading saved quizzes…</p>
                      : quizzes.length === 0 ? <p className="sw-space-resource-empty">No saved quizzes yet. Choose a room PDF above to create the first one.</p>
                        : quizzes.map(quiz => {
                          const attempt = quizAttempts[quiz.id];
                          return <article className="sw-space-quiz-item" key={quiz.id}>
                            <div><strong>{quiz.title}</strong><small>{quiz.source_name} · {new Date(quiz.created_at).toLocaleDateString()}</small>
                              <span className={`sw-space-quiz-difficulty is-${quiz.difficulty}`}>{formatDifficulty(quiz.difficulty)} · {quiz.questions.length} questions</span>
                              {attempt && <span>Your latest score: {attempt.score}/{attempt.question_count}</span>}
                            </div>
                            <button type="button" onClick={() => { setShowQuizLibrary(false); startQuiz(quiz); }} disabled={!timerRunning}>
                              {attempt ? "Retake" : "Take quiz"}
                            </button>
                          </article>;
                        })}
                  </div>}
                </ModalFocusRoot>
              </div>
            )}
            {activeQuiz && (
              <div className="sw-space-modal-backdrop" role="presentation">
                <ModalFocusRoot
                  active
                  className="sw-space-quiz-modal sw-space-active-quiz"
                  aria-labelledby="sw-space-active-quiz-title"
                  onEscape={closeQuiz}
                >
                  <header>
                    <div><span className="sw-rooms-eyebrow">✦ {quizSubmitted ? "QUIZ REVIEW" : "ROOM QUIZ"} · {formatDifficulty(activeQuiz.difficulty)} · {activeQuiz.questions.length} QUESTIONS ✦</span><h2 id="sw-space-active-quiz-title">{activeQuiz.title}</h2></div>
                    <button type="button" className="sw-space-modal-close" aria-label="Close quiz" onClick={closeQuiz}><X size={20} /></button>
                  </header>
                  {quizSubmitted ? (
                    <>
                      <div className="sw-space-quiz-result">
                        <Sparkles size={20} aria-hidden="true" />
                        <strong>Your score: {submittedQuizScore}/{activeQuiz.questions.length}</strong>
                        <span className="sw-space-quiz-xp-award">
                          {submittedQuizXp ? `+${submittedQuizXp} XP earned` : `No new XP · best ${quizBestScore}/${activeQuiz.questions.length}`}
                        </span>
                        {quizLevelUp && <b className="sw-space-quiz-level-up">Level up! · Lv. {quizNewLevel}</b>}
                      </div>
                      <div className="sw-space-quiz-review">
                        {activeQuiz.questions.map((question, index) => {
                          const chosen = quizAnswers[index];
                          const correct = chosen === question.correct_index;
                          return <article className={`sw-space-quiz-review-item ${correct ? "is-correct" : "is-wrong"}`} key={index}>
                            <div className="sw-space-quiz-review-heading">
                              <strong>{index + 1}. {question.question}</strong>
                              <span className={`sw-space-review-status ${correct ? "is-correct" : "is-wrong"}`}>{correct ? "✓ Correct" : "✕ Review"}</span>
                            </div>
                            <p className={correct ? "is-user-correct" : "is-user-wrong"}><b>Your answer:</b> {question.options[chosen]}</p>
                            {!correct && <p className="is-correct-answer"><b>Correct answer:</b> {question.options[question.correct_index]}</p>}
                            <small>{question.explanation}</small>
                          </article>;
                        })}
                      </div>
                      <footer className="sw-space-quiz-footer">
                        <button type="button" className="sw-space-quiz-secondary" onClick={() => startQuiz(activeQuiz)}>Retake quiz</button>
                        <button type="button" className="sw-space-quiz-primary" onClick={closeQuiz}>Done</button>
                      </footer>
                    </>
                  ) : (
                    <>
                      <div className="sw-space-quiz-progress"><span>Question {quizQuestionIndex + 1} of {activeQuiz.questions.length}</span>
                        <div><i style={{ width: `${((quizQuestionIndex + 1) / activeQuiz.questions.length) * 100}%` }} /></div>
                      </div>
                      <div className="sw-space-quiz-question">
                        <h3>{activeQuiz.questions[quizQuestionIndex].question}</h3>
                        <div className="sw-space-quiz-options">
                          {activeQuiz.questions[quizQuestionIndex].options.map((option, optionIndex) => (
                            <button type="button" key={optionIndex}
                              className={quizAnswers[quizQuestionIndex] === optionIndex ? "is-selected" : ""}
                              aria-pressed={quizAnswers[quizQuestionIndex] === optionIndex}
                              onClick={() => {
                                setQuizAnswers(current => current.map((answer, index) => index === quizQuestionIndex ? optionIndex : answer));
                                setQuizError("");
                              }}>
                              <span>{String.fromCharCode(65 + optionIndex)}</span>{option}
                            </button>
                          ))}
                        </div>
                        <button type="button" className="sw-space-quiz-hint"
                          onClick={() => setQuizHintVisible(current => !current)}>
                          <CircleHelp size={15} aria-hidden="true" /> {quizHintVisible ? "Hide hint" : "Show hint"}
                        </button>
                        {quizHintVisible && <p className="sw-space-quiz-hint-text">{activeQuiz.questions[quizQuestionIndex].hint}</p>}
                      </div>
                      {quizError && <p className="sw-space-resource-error" role="alert">{quizError}</p>}
                      <footer className="sw-space-quiz-footer">
                        <button type="button" className="sw-space-quiz-secondary" onClick={() => {
                          setQuizQuestionIndex(index => Math.max(0, index - 1)); setQuizHintVisible(false); setQuizError("");
                        }} disabled={quizQuestionIndex === 0}>Previous</button>
                        <span>{quizAnswers.filter(answer => answer >= 0).length}/{activeQuiz.questions.length} answered</span>
                        {quizQuestionIndex < activeQuiz.questions.length - 1
                          ? <button type="button" className="sw-space-quiz-primary" onClick={() => {
                            setQuizQuestionIndex(index => Math.min(activeQuiz.questions.length - 1, index + 1)); setQuizHintVisible(false); setQuizError("");
                          }}>Next</button>
                          : <button type="button" className="sw-space-quiz-primary" onClick={() => void submitQuizAttempt()}
                            disabled={quizSubmitBusy || quizAnswers.some(answer => answer < 0)}>
                            {quizSubmitBusy ? "Saving score…" : "Finish quiz"}
                          </button>}
                      </footer>
                    </>
                  )}
                </ModalFocusRoot>
              </div>
            )}
            {previewResource && (
              <div className="sw-space-modal-backdrop" role="presentation" onMouseDown={event => {
                if (event.target === event.currentTarget) setPreviewResource(null);
              }}>
                <ModalFocusRoot
                  active
                  className="sw-space-preview-modal"
                  aria-labelledby="sw-space-preview-title"
                  onEscape={() => setPreviewResource(null)}
                >
                  <header>
                    <div><span className="sw-rooms-eyebrow">✦ ROOM RESOURCE ✦</span><h2 id="sw-space-preview-title">{previewResource.title}</h2></div>
                    <button type="button" className="sw-space-preview-download" onClick={() => void downloadResource(previewResource.resource)}>
                      <Download size={16} aria-hidden="true" /> Download
                    </button>
                    <button type="button" className="sw-space-modal-close" aria-label="Close PDF preview" onClick={() => setPreviewResource(null)}><X size={20} /></button>
                  </header>
                  <iframe title={`PDF preview: ${previewResource.title}`} src={previewResource.url} />
                </ModalFocusRoot>
              </div>
            )}
            {activeSummary && (
              <div className="sw-space-modal-backdrop" role="presentation" onMouseDown={event => {
                if (event.target === event.currentTarget) setActiveSummary(null);
              }}>
                <ModalFocusRoot
                  active
                  className="sw-space-summary-modal"
                  aria-labelledby="sw-space-summary-title"
                  onEscape={() => setActiveSummary(null)}
                >
                  <header>
                    <div><span className="sw-rooms-eyebrow">✦ SHARED AI STUDY NOTES ✦</span><h2 id="sw-space-summary-title">{activeSummary.source_name}</h2></div>
                    <button type="button" className="sw-space-modal-close" aria-label="Close shared summary" onClick={() => setActiveSummary(null)}><X size={20} /></button>
                  </header>
                  <article className="sw-space-summary-content">{renderSummaryMarkdown(activeSummary.content)}</article>
                  <footer className="sw-space-summary-footer">
                    <span>Created from the room PDF · Shared with everyone in this room</span>
                    {activeSummary.resource_id && resources.some(resource => resource.id === activeSummary.resource_id) && (
                      <button type="button" className="sw-space-summary-ask" disabled={!timerRunning}
                        title={!timerRunning ? "Start your focus timer to ask about this PDF" : undefined}
                        onClick={() => {
                          const summaryToAsk = activeSummary;
                          if (!summaryToAsk?.resource_id) return;
                          setActiveSummary(null);
                          openAskAnything([summaryToAsk.resource_id], summaryToAsk.id);
                        }}>
                        <MessageCircle size={15} aria-hidden="true" /> Ask about this PDF
                      </button>
                    )}
                  </footer>
                </ModalFocusRoot>
              </div>
            )}
            {resourceToRemove && (
              <div className="sw-space-modal-backdrop" role="presentation">
                <ModalFocusRoot
                  active
                  className="sw-space-confirm-modal"
                  role="alertdialog"
                  aria-labelledby="sw-space-remove-title"
                  aria-describedby="sw-space-remove-description"
                  onEscape={() => { if (!removeBusy) setResourceToRemove(null); }}
                >
                  <span className="sw-rooms-eyebrow">✦ SHARED ROOM RESOURCE ✦</span>
                  <h2 id="sw-space-remove-title">Remove this PDF?</h2>
                  <p id="sw-space-remove-description"><strong>{resourceToRemove.original_filename}</strong> will be removed for everyone in this room. Any summaries or quizzes already made from it will remain.</p>
                  <div className="sw-space-confirm-actions">
                    <button type="button" className="sw-space-keep-resource" onClick={() => setResourceToRemove(null)} disabled={removeBusy}>Keep PDF</button>
                    <button type="button" className="sw-space-remove-resource" onClick={() => void removeResource()} disabled={!timerRunning || removeBusy}>
                      <Trash2 size={16} /> {removeBusy ? "Removing…" : "Remove for everyone"}
                    </button>
                  </div>
                </ModalFocusRoot>
              </div>
            )}
            {showLeaveSeatConfirm && (
              <div className="sw-space-modal-backdrop" role="presentation">
                <ModalFocusRoot
                  active
                  className="sw-space-confirm-modal"
                  role="alertdialog"
                  aria-labelledby="sw-space-leave-title"
                  aria-describedby="sw-space-leave-description"
                  onEscape={() => setShowLeaveSeatConfirm(false)}
                >
                  <span className="sw-rooms-eyebrow">✦ STUDY ROOM ✦</span>
                  <h2 id="sw-space-leave-title">Leave the study room?</h2>
                  <p id="sw-space-leave-description">Leaving your seat will stop your study timer and make the seat available to your classmates.</p>
                  <div className="sw-space-confirm-actions">
                    <button type="button" className="sw-space-keep-resource" onClick={() => setShowLeaveSeatConfirm(false)}>Stay in the room</button>
                    <button type="button" className="sw-space-remove-resource" onClick={() => { setShowLeaveSeatConfirm(false); void chooseSeat(null); }}>
                      <ArrowLeft size={16} /> Leave study room
                    </button>
                  </div>
                </ModalFocusRoot>
              </div>
            )}
            {showFocusRewardDialog && (
              <div className="sw-space-modal-backdrop" role="presentation" onMouseDown={event => {
                if (event.target === event.currentTarget) setShowFocusRewardDialog(false);
              }}>
                <ModalFocusRoot
                  active
                  className="sw-space-confirm-modal sw-space-focus-reward-modal"
                  aria-labelledby="sw-space-focus-reward-title"
                  onEscape={() => setShowFocusRewardDialog(false)}
                >
                  <span className="sw-rooms-eyebrow">✦ SESSION SAVED ✦</span>
                  <div className="sw-space-focus-reward-icon"><Sparkles size={26} aria-hidden="true" /></div>
                  <h2 id="sw-space-focus-reward-title">{t("niceWork")}</h2>
                  <p>{t("focusSaved")}</p>
                  <div className="sw-space-focus-reward-stats">
                    <div><strong>{formatTime(Math.floor(focusSessionRewards.seconds))}</strong><span>Focused time</span></div>
                    <div><strong>+{focusSessionRewards.xp} XP</strong><span>Experience earned</span></div>
                  </div>
                  <div className="sw-space-confirm-actions">
                    <button type="button" className="sw-space-remove-resource" onClick={() => setShowFocusRewardDialog(false)}>
                      <Check size={17} aria-hidden="true" /> Continue
                    </button>
                  </div>
                </ModalFocusRoot>
              </div>
            )}
            {space.owner_id === userId && roomAiKeyStatusLoaded && !roomAiKeyConfigured && !roomAiKeyPromptDismissed && (
              <aside className="sw-space-ai-key-reminder" role="status" aria-label="Room AI setup reminder">
                <div><Sparkles size={18} aria-hidden="true" /><span><strong>Connect room AI</strong><small>Add a Gemini key to unlock summaries, quizzes, and Ask anything.</small></span></div>
                <button type="button" onClick={() => { setRoomAiKeyError(""); setShowRoomAiKeyDialog(true); }}>Connect key</button>
                <button type="button" className="sw-space-ai-key-reminder-later" onClick={() => setRoomAiKeyPromptDismissed(true)}>Later</button>
              </aside>
            )}
            {showRoomAiKeyDialog && space.owner_id === userId && !roomAiKeyConfigured && (
              <div className="sw-space-modal-backdrop sw-space-ai-key-backdrop" role="presentation"
                onMouseDown={event => { if (event.target === event.currentTarget) setShowRoomAiKeyDialog(false); }}>
                <ModalFocusRoot
                  active
                  className="sw-space-quiz-modal sw-space-ai-key-prompt"
                  aria-labelledby="sw-space-ai-key-prompt-title"
                  onEscape={() => setShowRoomAiKeyDialog(false)}
                >
                  <header>
                    <div><span className="sw-rooms-eyebrow">✦ ROOM OWNER SETUP ✦</span>
                      <h2 id="sw-space-ai-key-prompt-title">Connect this room’s AI</h2></div>
                    <button type="button" className="sw-space-modal-close" aria-label="Set up later"
                      onClick={() => setShowRoomAiKeyDialog(false)}><X size={20} /></button>
                  </header>
                  <p className="sw-space-quiz-intro">Add your Gemini API key so everyone in this room can create summaries, generate quizzes, and ask questions about class PDFs. AI usage counts toward your Gemini account.</p>
                  <form onSubmit={event => void saveRoomAiKey(event)}>
                    <label htmlFor="sw-space-gemini-key-prompt">Gemini API key</label>
                    <input id="sw-space-gemini-key-prompt" type="password" autoComplete="new-password"
                      value={roomAiKeyDraft} onChange={event => setRoomAiKeyDraft(event.target.value)}
                      placeholder="Paste your Gemini API key" maxLength={256} autoFocus />
                    <small>Your key is encrypted on the AI server and is not visible to room members.</small>
                    {roomAiKeyError && <p className="sw-space-resource-error" role="alert">{roomAiKeyError}</p>}
                    <footer>
                      <button type="button" className="sw-space-quiz-secondary" onClick={() => setShowRoomAiKeyDialog(false)}>Set up later</button>
                      <button type="submit" className="sw-space-quiz-primary" disabled={roomAiKeyBusy || roomAiKeyDraft.trim().length < 20}>
                        <Sparkles size={15} aria-hidden="true" /> {roomAiKeyBusy ? "Saving key…" : "Save room key"}
                      </button>
                    </footer>
                  </form>
                </ModalFocusRoot>
              </div>
            )}
            {showInviteModal && (
              <div className="sw-space-modal-backdrop" role="presentation" onMouseDown={event => {
                if (event.target === event.currentTarget && !sendingInviteId) setShowInviteModal(false);
              }}>
                <ModalFocusRoot
                  active
                  className="sw-space-confirm-modal sw-space-invite-modal"
                  aria-labelledby="sw-space-invite-title"
                  onEscape={() => { if (!sendingInviteId) setShowInviteModal(false); }}
                >
                  <header className="sw-space-invite-heading">
                    <div><span className="sw-rooms-eyebrow">✦ STUDY TOGETHER ✦</span><h2 id="sw-space-invite-title">Invite classmates</h2></div>
                    <button type="button" className="sw-space-modal-close" aria-label="Close invitations" onClick={() => setShowInviteModal(false)} disabled={Boolean(sendingInviteId)}><X size={20} /></button>
                  </header>
                  <p className="sw-space-invite-description">Invite a Study World friend to join <strong>{space.name}</strong>.</p>
                  {inviteError && <p className="sw-space-resource-error" role="alert">{inviteError}</p>}
                  <div className="sw-space-invite-list" aria-live="polite">
                    {inviteLoading ? <p className="sw-space-resource-empty">✦ Finding your friends…</p>
                      : inviteFriends.length === 0 ? <p className="sw-space-resource-empty">No friends to invite yet. Add friends from the Study World home page.</p>
                        : inviteFriends.map(friend => {
                          const status = inviteStatuses[friend.student_id];
                          const isSending = sendingInviteId === friend.student_id;
                          return <div className="sw-space-invite-friend" key={friend.student_id}>
                            <img src={`/assets/avatars/portrait-${friend.avatar_id}.png`} alt="" />
                            <strong>{friend.nickname}</strong>
                            {status === "pending" ? <span className="sw-space-invite-pending">Invite sent</span>
                              : <button type="button" onClick={() => void sendRoomInvite(friend)} disabled={Boolean(sendingInviteId)}>
                                <UserPlus size={15} aria-hidden="true" /> {isSending ? "Sending…" : "Invite"}
                              </button>}
                          </div>;
                        })}
                  </div>
                </ModalFocusRoot>
              </div>
            )}
          </>
        )}
      </section>
    </main>
  );
}
