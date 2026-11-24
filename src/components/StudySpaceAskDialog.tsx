import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Check, FileText, MessageCircle, Mic, MicOff, Send, Sparkles, X } from "lucide-react";
import { supabase } from "../lib/supabase";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { usePreferences } from "./PreferencesProvider";
import { useT } from "../i18n";

type AskResource = { id: string; original_filename: string };
type AskMessage = { role: "user" | "model"; content: string };
type Props = {
  spaceId: number;
  resources: AskResource[];
  canAsk: boolean;
  initialResourceIds?: string[];
  initialSummaryId?: string | null;
  onClose: () => void;
};

type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

const MAX_SELECTED_PDFS = 5;
const MAX_QUESTION_LENGTH = 1200;
const AI_API_URL = import.meta.env.VITE_AI_API_URL
  || `${window.location.protocol}//${window.location.hostname}:5001`;

function getSpeechRecognition(): (new () => SpeechRecognitionLike) | null {
  const speechWindow = window as Window & {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition || null;
}

export default function StudySpaceAskDialog({
  spaceId,
  resources,
  canAsk,
  initialResourceIds = [],
  initialSummaryId = null,
  onClose,
}: Props) {
  const { preferences } = usePreferences();
  const t = useT(preferences.language);
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    initialResourceIds.filter(id => resources.some(resource => resource.id === id)).slice(0, MAX_SELECTED_PDFS)
  );
  const [messages, setMessages] = useState<AskMessage[]>([]);
  const [activeSummaryId, setActiveSummaryId] = useState<string | null>(initialSummaryId);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [listening, setListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState("");
  const messageListRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  useFocusTrap(true, dialogRef, () => {
    if (!sending) onClose();
  });

  useEffect(() => {
    const list = messageListRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages]);

  useEffect(() => () => {
    recognitionRef.current?.stop();
  }, []);

  function togglePdf(resourceId: string) {
    if (messages.length > 0) return;
    setError("");
    setSelectedIds(current => current.includes(resourceId)
      ? current.filter(id => id !== resourceId)
      : current.length < MAX_SELECTED_PDFS ? [...current, resourceId] : current);
  }

  function startOver() {
    setMessages([]);
    setSelectedIds([]);
    setActiveSummaryId(null);
    setDraft("");
    setError("");
  }

  function toggleVoice() {
    const SpeechRecognitionCtor = getSpeechRecognition();
    if (!SpeechRecognitionCtor) {
      setVoiceNote(t("askVoiceUnsupported"));
      return;
    }
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      setVoiceNote("");
      return;
    }
    const recognition = new SpeechRecognitionCtor();
    recognition.lang = preferences.language === "tr" ? "tr-TR" : "en-US";
    recognition.interimResults = false;
    recognition.continuous = false;
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript?.trim();
      if (transcript) setDraft((current) => (current ? `${current} ${transcript}` : transcript).slice(0, MAX_QUESTION_LENGTH));
    };
    recognition.onerror = () => {
      setListening(false);
      setVoiceNote(t("askVoiceUnsupported"));
    };
    recognition.onend = () => {
      setListening(false);
      setVoiceNote("");
    };
    recognitionRef.current = recognition;
    setVoiceNote(t("askVoiceListening"));
    setListening(true);
    recognition.start();
  }

  async function askQuestion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const question = draft.trim();
    if (!canAsk || sending || messages.length >= 10 || !selectedIds.length || !question || question.length > MAX_QUESTION_LENGTH) return;

    setSending(true);
    setError("");
    try {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session?.access_token) throw new Error("Sign in again to ask about these PDFs.");

      const nextMessages: AskMessage[] = [...messages, { role: "user", content: question }];
      const response = await fetch(`${AI_API_URL}/api/ai/ask`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ spaceId, resourceIds: selectedIds, messages: nextMessages, summaryId: activeSummaryId }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Could not answer from these PDFs. Please try again.");
      if (typeof result.answer !== "string" || !result.answer.trim()) {
        throw new Error("Study World returned an empty answer. Please try again.");
      }
      setMessages([...nextMessages, { role: "model", content: result.answer.trim() }]);
      setDraft("");
    } catch (questionError) {
      setError(questionError instanceof Error ? questionError.message : "Could not answer from these PDFs. Please try again.");
    } finally {
      setSending(false);
    }
  }

  const selectedCount = selectedIds.length;
  const conversationFull = messages.length >= 10;
  const canSend = canAsk && selectedCount > 0 && !sending && !conversationFull && Boolean(draft.trim());

  return (
    <div className="sw-space-modal-backdrop" role="presentation" onMouseDown={event => {
      if (event.target === event.currentTarget && !sending) onClose();
    }}>
      <section
        ref={dialogRef}
        className="sw-space-ask-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sw-space-ask-title"
        tabIndex={-1}
      >
        <header className="sw-space-ask-heading">
          <div>
            <span className="sw-rooms-eyebrow">✦ YOUR ROOM STUDY PARTNER ✦</span>
            <h2 id="sw-space-ask-title"><MessageCircle size={20} aria-hidden="true" /> Ask anything</h2>
            <p>Choose class PDFs, then ask for explanations or more detail.</p>
          </div>
          <div className="sw-space-ask-header-actions">
            {messages.length > 0 && <button type="button" className="sw-space-ask-reset" onClick={startOver}>Change PDFs</button>}
            <button type="button" className="sw-space-modal-close" aria-label="Close Ask anything" onClick={onClose} disabled={sending}><X size={20} /></button>
          </div>
        </header>

        <div className="sw-space-ask-sources">
          <div className="sw-space-ask-section-heading">
            <strong><FileText size={17} aria-hidden="true" /> Room PDFs</strong>
            <span>{selectedCount}/{MAX_SELECTED_PDFS} selected</span>
          </div>
          {resources.length === 0 ? (
            <div className="sw-space-ask-empty"><FileText size={22} aria-hidden="true" /><strong>No PDFs in this room yet</strong><span>Add a class PDF in Resources to ask a question.</span></div>
          ) : (
            <div className="sw-space-ask-source-list" aria-label="Choose PDFs for your questions">
              {resources.map(resource => {
                const selected = selectedIds.includes(resource.id);
                const disabled = messages.length > 0 || (!selected && selectedCount >= MAX_SELECTED_PDFS);
                return (
                  <label className={`sw-space-ask-source${selected ? " is-selected" : ""}`} key={resource.id}>
                    <input type="checkbox" checked={selected} disabled={disabled} onChange={() => togglePdf(resource.id)} />
                    <FileText size={16} aria-hidden="true" />
                    <span title={resource.original_filename}>{resource.original_filename}</span>
                    {selected && <Check size={16} aria-hidden="true" />}
                  </label>
                );
              })}
            </div>
          )}
          {messages.length > 0 && <small className="sw-space-ask-source-lock">These PDFs are used for this conversation. Choose “Change PDFs” to start a new one.</small>}
        </div>

        <div className="sw-space-ask-messages" ref={messageListRef} role="log" aria-live="polite" aria-label="PDF question and answer history">
          {messages.length === 0 && <div className="sw-space-ask-welcome"><Sparkles size={24} aria-hidden="true" /><strong>What would you like to understand?</strong><span>Ask for an explanation, a definition, or more detail from the selected PDFs.</span></div>}
          {messages.map((message, index) => (
            <article className={`sw-space-ask-message${message.role === "user" ? " is-user" : " is-assistant"}`} key={`${index}-${message.role}`}>
              <strong>{message.role === "user" ? "You" : "Study World"}</strong>
              <p>{message.content}</p>
            </article>
          ))}
          {sending && <p className="sw-space-ask-working" role="status"><Sparkles size={15} aria-hidden="true" /> Looking through the selected PDFs…</p>}
        </div>

        {error && <p className="sw-space-ask-error" role="alert">{error}</p>}
        {voiceNote && <p className="sw-space-ask-limit" role="status">{voiceNote}</p>}
        {!canAsk && <p className="sw-space-chat-locked-note">Start your focus timer before asking questions about room PDFs.</p>}
        {conversationFull && <p className="sw-space-ask-limit" role="status">This conversation has reached its limit. Choose “Change PDFs” to start a fresh one.</p>}
        <form className="sw-space-ask-compose" onSubmit={event => void askQuestion(event)}>
          <textarea aria-label="Ask a question about the selected PDFs"
            placeholder={!canAsk ? "Start your focus timer to ask a question" : conversationFull ? "Start a fresh conversation to ask more" : selectedCount ? "Ask a question or request more detail…" : "Choose at least one PDF first"}
            value={draft} maxLength={MAX_QUESTION_LENGTH} rows={2}
            onChange={event => setDraft(event.target.value)} disabled={!canAsk || selectedCount === 0 || sending || conversationFull} />
          <button
            type="button"
            className="sw-space-ask-voice"
            aria-label={listening ? t("askVoiceStop") : t("askVoiceStart")}
            title={listening ? t("askVoiceStop") : t("askVoiceStart")}
            onClick={toggleVoice}
            disabled={!canAsk || selectedCount === 0 || sending || conversationFull}
          >
            {listening ? <MicOff size={17} aria-hidden="true" /> : <Mic size={17} aria-hidden="true" />}
          </button>
          <button type="submit" aria-label="Send question" disabled={!canSend}>
            <Send size={17} aria-hidden="true" /> <span>{sending ? "Thinking…" : "Ask"}</span>
          </button>
        </form>
        <small className="sw-space-ask-local-note">Questions are based on the selected PDFs. This conversation is not saved to the room.</small>
      </section>
    </div>
  );
}
