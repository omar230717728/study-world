import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { MessageCircle, Send, X } from "lucide-react";
import { supabase } from "../lib/supabase";

type ChatProfile = { nickname: string; avatar_id: number };
type ChatMessage = {
  id: number;
  space_id: number;
  user_id: string | null;
  sender_nickname: string;
  message: string;
  created_at: string;
};
type Props = {
  spaceId: number;
  userId: string;
  myProfile: ChatProfile;
  canSend: boolean;
  embedded?: boolean;
  active?: boolean;
  onUnreadCountChange?: (count: number) => void;
};

const PAGE_SIZE = 50;

function mergeMessages(...groups: ChatMessage[][]) {
  const byId = new Map<number, ChatMessage>();
  for (const message of groups.flat()) byId.set(message.id, message);
  return [...byId.values()].sort((left, right) =>
    left.created_at.localeCompare(right.created_at) || left.id - right.id
  );
}

export default function StudySpaceChat({
  spaceId,
  userId,
  myProfile,
  canSend,
  embedded = false,
  active = false,
  onUnreadCountChange,
}: Props) {
  const [isOpen, setIsOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [hasOlderMessages, setHasOlderMessages] = useState(false);
  const requestId = useRef(0);
  const panelOpenRef = useRef(false);
  const nearBottomRef = useRef(true);
  const shouldScrollBottomRef = useRef(false);
  const preserveScrollRef = useRef<{ height: number; top: number } | null>(null);
  const messageListRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!embedded) return;
    panelOpenRef.current = active;
    setIsOpen(active);
    if (active) {
      setUnreadCount(0);
      shouldScrollBottomRef.current = true;
    }
  }, [active, embedded]);

  useEffect(() => {
    onUnreadCountChange?.(unreadCount);
  }, [onUnreadCountChange, unreadCount]);

  const loadLatestMessages = useCallback(async () => {
    const request = ++requestId.current;
    setLoading(true);
    const { data, error: loadError } = await supabase
      .from("study_space_messages")
      .select("id, space_id, user_id, sender_nickname, message, created_at")
      .eq("space_id", spaceId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(0, PAGE_SIZE - 1);

    if (request !== requestId.current) return;
    if (loadError) {
      setError(loadError.message);
      setLoading(false);
      return;
    }

    const rows = ((data ?? []) as ChatMessage[]).reverse();
    shouldScrollBottomRef.current = true;
    setMessages(current => mergeMessages(rows, current));
    setHasOlderMessages(rows.length === PAGE_SIZE);
    setError("");
    setLoading(false);
  }, [spaceId]);

  useEffect(() => {
    setMessages([]);
    setHasOlderMessages(false);
    setUnreadCount(0);
    setLoading(true);
    setError("");
    panelOpenRef.current = false;
    setIsOpen(false);
    void loadLatestMessages();
    const channel = supabase
      // Postgres Changes applies study_space_messages RLS per user. A private
      // topic would add a second authorization gate on realtime.messages.
      .channel(`study-space-chat:${spaceId}`)
      .on("postgres_changes", {
        event: "INSERT",
        schema: "public",
        table: "study_space_messages",
        filter: `space_id=eq.${spaceId}`,
      }, payload => {
        const incoming = payload.new as ChatMessage;
        if (!incoming?.id) return;
        if (incoming.user_id !== userId && !panelOpenRef.current) {
          setUnreadCount(count => count + 1);
        }
        if (panelOpenRef.current && nearBottomRef.current) {
          shouldScrollBottomRef.current = true;
        }
        setMessages(current => mergeMessages(current, [incoming]));
      })
      .subscribe((status, subscriptionError) => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          setError(subscriptionError?.message || "Live chat could not connect. Reload the room to try again.");
        }
      });

    return () => {
      requestId.current += 1;
      void supabase.removeChannel(channel);
    };
  }, [loadLatestMessages, spaceId, userId]);

  useLayoutEffect(() => {
    const list = messageListRef.current;
    if (!list) return;
    const savedScroll = preserveScrollRef.current;
    if (savedScroll) {
      list.scrollTop = savedScroll.top + (list.scrollHeight - savedScroll.height);
      preserveScrollRef.current = null;
      return;
    }
    if (shouldScrollBottomRef.current) {
      list.scrollTop = list.scrollHeight;
      nearBottomRef.current = true;
      shouldScrollBottomRef.current = false;
    }
  }, [messages.length]);

  async function loadEarlierMessages() {
    if (loadingOlder || !hasOlderMessages) return;
    const oldestLoadedMessage = messages[0];
    if (!oldestLoadedMessage) return;
    const list = messageListRef.current;
    if (list) preserveScrollRef.current = { height: list.scrollHeight, top: list.scrollTop };
    setLoadingOlder(true);
    const { data, error: olderError } = await supabase
      .from("study_space_messages")
      .select("id, space_id, user_id, sender_nickname, message, created_at")
      .eq("space_id", spaceId)
      .lt("id", oldestLoadedMessage.id)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(0, PAGE_SIZE - 1);

    if (olderError) {
      preserveScrollRef.current = null;
      setError(olderError.message);
    } else {
      const rows = ((data ?? []) as ChatMessage[]).reverse();
      if (rows.length === 0) preserveScrollRef.current = null;
      setMessages(current => mergeMessages(rows, current));
      setHasOlderMessages(rows.length === PAGE_SIZE);
      setError("");
    }
    setLoadingOlder(false);
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = draft.trim();
    if (!canSend || sending || !message || message.length > 500) return;

    setSending(true);
    setError("");
    shouldScrollBottomRef.current = true;
    const { data, error: sendError } = await supabase
      .from("study_space_messages")
      .insert({ space_id: spaceId, user_id: userId, message })
      .select("id, space_id, user_id, sender_nickname, message, created_at")
      .single();
    setSending(false);

    if (sendError) {
      setError(sendError.message);
      return;
    }
    setMessages(current => mergeMessages(current, [data as ChatMessage]));
    setDraft("");
  }

  function toggleChat() {
    const nextOpen = !isOpen;
    panelOpenRef.current = nextOpen;
    setIsOpen(nextOpen);
    if (nextOpen) {
      setUnreadCount(0);
      shouldScrollBottomRef.current = true;
    }
  }

  const panelVisible = embedded ? active : isOpen;

  return (
    <div className={embedded ? "sw-space-chat sw-space-chat-embedded" : "sw-space-chat"}>
      {!embedded && <button type="button" className="sw-space-chat-toggle" onClick={toggleChat}
        aria-expanded={isOpen} aria-controls="sw-space-chat-panel"
        aria-label={unreadCount ? `Open room chat, ${unreadCount} unread messages` : "Open room chat"}>
        <MessageCircle size={17} aria-hidden="true" />
        <span>Chat</span>
        {unreadCount > 0 && <span className="sw-space-chat-unread" aria-label={`${unreadCount} unread messages`}>
          {unreadCount > 99 ? "99+" : unreadCount}
        </span>}
      </button>}

      {panelVisible && (
        <section id="sw-space-chat-panel" className="sw-space-chat-panel" aria-label="Class room chat">
          <header className="sw-space-chat-heading">
            <div><strong>Room Chat</strong><small>Messages stay in this room</small></div>
            {!embedded && <button type="button" onClick={toggleChat} aria-label="Close room chat"><X size={18} /></button>}
          </header>
          <div className="sw-space-chat-messages" ref={messageListRef} aria-live="polite"
            onScroll={event => {
              const list = event.currentTarget;
              nearBottomRef.current = list.scrollHeight - list.scrollTop - list.clientHeight < 72;
            }}>
            {hasOlderMessages && <button type="button" className="sw-space-chat-earlier"
              onClick={() => void loadEarlierMessages()} disabled={loadingOlder}>
              {loadingOlder ? "Loading earlier messages…" : "Load earlier messages"}
            </button>}
            {loading && messages.length === 0 && <p className="sw-space-chat-empty">Loading chat history…</p>}
            {!loading && !error && messages.length === 0 && <p className="sw-space-chat-empty">No messages yet. Start the conversation!</p>}
            {messages.map(chatMessage => {
              const mine = chatMessage.user_id === userId;
              return (
                <article key={chatMessage.id} className={`sw-space-chat-message${mine ? " is-mine" : ""}`}>
                  <div className="sw-space-chat-author">
                    <strong>{mine ? myProfile.nickname : chatMessage.sender_nickname}</strong>
                    <time dateTime={chatMessage.created_at} title={new Date(chatMessage.created_at).toLocaleString()}>
                      {new Date(chatMessage.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    </time>
                  </div>
                  <p>{chatMessage.message}</p>
                </article>
              );
            })}
          </div>
          {error && <p className="sw-space-chat-error" role="alert">{error}</p>}
          {!canSend && <p className="sw-space-chat-locked-note">Start your focus timer to send messages.</p>}
          <form className="sw-space-chat-compose" onSubmit={event => void sendMessage(event)}>
            <input aria-label="Write a room message" placeholder={canSend ? "Write a message…" : "Start your focus timer to chat"}
              value={draft} maxLength={500} onChange={event => setDraft(event.target.value)} disabled={!canSend || sending} />
            <button type="submit" aria-label="Send message" disabled={!canSend || sending || !draft.trim()}>
              <Send size={17} aria-hidden="true" />
            </button>
          </form>
        </section>
      )}
    </div>
  );
}
