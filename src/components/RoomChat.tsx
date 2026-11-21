import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Send, X } from "lucide-react";
import { supabase } from "../lib/supabase";

type Profile = {
  nickname: string;
  avatar_id: number;
};

type Message = {
  id: number;
  room_id: number;
  user_id: string;
  message: string;
  created_at: string;
  profile?: Profile;
};

type Props = {
  roomId: number;
  userId: string;
  myProfile: Profile;
  canSend: boolean;
  onClose: () => void;
};

export default function RoomChat({
  roomId,
  userId,
  myProfile,
  canSend,
  onClose,
}: Props) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const endRef = useRef<HTMLDivElement>(null);
  const loadId = useRef(0);

  // Each membership has its own start time. Opening/closing the panel
  // must never reset the messages already visible to this student.
  const [joinedAt, setJoinedAt] = useState<string | null>(null);

  const loadMessages = useCallback(async () => {
    const request = ++loadId.current;

    if (!joinedAt) return;

    setLoading(true);
    const { data, error: readError } = await supabase
      .from("study_room_messages")
      .select("id, room_id, user_id, message, created_at")
      .eq("room_id", roomId)
      .order("created_at", { ascending: false })
      .limit(100);

    if (request !== loadId.current) return;

    if (readError) {
      setError(readError.message);
      setLoading(false);
      return;
    }

    const rows = (data ?? []).slice().reverse() as Message[];
    const ids = [...new Set(rows.map((m) => m.user_id))];
    let names = new Map<string, Profile>();

    if (ids.length) {
      const { data: profiles, error: profileError } = await supabase
        .from("profiles")
        .select("id, nickname, avatar_id")
        .in("id", ids);

      if (request !== loadId.current) return;

      if (profileError) {
        setError(profileError.message);
        setLoading(false);
        return;
      }

      names = new Map(
        (profiles ?? []).map((p) => [
          p.id,
          { nickname: p.nickname, avatar_id: p.avatar_id },
        ])
      );
    }

    if (request !== loadId.current) return;

    setMessages(
      rows.map((m) => ({
        ...m,
        profile: m.user_id === userId ? myProfile : names.get(m.user_id),
      }))
    );
    setError("");
    setLoading(false);
  }, [roomId, userId, joinedAt, myProfile.nickname, myProfile.avatar_id]);

  useEffect(() => {
    let active = true;
    setJoinedAt(null);
    setMessages([]);
    setError("");
    setLoading(true);

    const loadMembership = async () => {
      const { data, error: membershipError } = await supabase
        .from("study_room_members")
        .select("joined_at")
        .eq("room_id", roomId)
        .eq("user_id", userId)
        .maybeSingle();

      if (!active) return;
      if (membershipError) {
        setError(membershipError.message);
        setLoading(false);
        return;
      }
      if (!data?.joined_at) {
        setJoinedAt(null);
        setLoading(false);
        return;
      }
      setJoinedAt(data.joined_at);
    };

    void loadMembership();
    return () => { active = false; };
  }, [roomId, userId]);

  useEffect(() => {
    if (!joinedAt) return;
    void loadMessages();

    const channel = supabase
      .channel(`room-chat-live-${roomId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "study_room_messages",
          filter: `room_id=eq.${roomId}`,
        },
        () => {
          void loadMessages();
        }
      )
      .subscribe();

    return () => {
      loadId.current += 1;
      void supabase.removeChannel(channel);
    };
  }, [roomId, joinedAt, loadMessages]);

  useEffect(() => {
    endRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "nearest",
    });
  }, [messages.length]);

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = draft.trim();

    if (!canSend || !joinedAt || busy || !message || message.length > 500) return;

    setBusy(true);
    setError("");

    const { error: sendError } = await supabase
      .from("study_room_messages")
      .insert({ room_id: roomId, user_id: userId, message });

    setBusy(false);

    if (sendError) {
      setError(sendError.message);
      return;
    }

    setDraft("");
    void loadMessages();
  }

  return (
    <section className="sw-chat-panel" aria-label="Room chat">
      <div className="sw-chat-head">
        <strong>💬 Room Chat</strong>
        <button type="button" onClick={onClose} aria-label="Close chat">
          <X size={18} />
        </button>
      </div>

      <div className="sw-chat-messages" aria-live="polite">
        {loading && messages.length === 0 && (
          <p className="sw-chat-empty">Loading messages... 🌸</p>
        )}
        {!loading && !error && messages.length === 0 && (
          <p className="sw-chat-empty">No messages yet. Say hello! 🌸</p>
        )}

        {messages.map((m) => (
          <div
            key={m.id}
            className={`sw-chat-message ${m.user_id === userId ? "sw-chat-mine" : ""}`}
          >
            <div className="sw-chat-author">
              {m.profile?.nickname ?? "Student"}
              <time dateTime={m.created_at}>
                {new Date(m.created_at).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </time>
            </div>
            <div className="sw-chat-bubble">{m.message}</div>
          </div>
        ))}
        <div ref={endRef} />
      </div>

      {error && <p className="sw-chat-error" role="alert">{error}</p>}
      {!canSend && <p className="sw-chat-error" role="status">Join a seat and start your study timer to chat.</p>}

      <form className="sw-chat-compose" onSubmit={sendMessage}>
        <input
          aria-label="Write a chat message"
          placeholder={canSend ? "Write a message..." : "Start your study timer to chat"}
          value={draft}
          maxLength={500}
          onChange={(e) => setDraft(e.target.value)}
          disabled={!canSend || busy}
        />
        <button
          type="submit"
          disabled={!canSend || busy || !draft.trim()}
          aria-label="Send message"
        >
          <Send size={18} />
        </button>
      </form>
    </section>
  );
}
