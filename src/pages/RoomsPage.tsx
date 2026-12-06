import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, BookOpen, Plus, X, Trash2 } from "lucide-react";
import { supabase } from "../lib/supabase";
import { requireWorldUser } from "../lib/worldAccess";
import { usePreferences } from "../components/PreferencesProvider";
import { AppBreadcrumb } from "../components/AppBreadcrumb";
import { useT } from "../i18n";
import "../styles/rooms.css";

type RoomRow = {
  id: number | string;
  name: string;
  created_at: string;
  owner_id: string | null;
  study_space_members: { count: number }[];
};

export default function RoomsPage() {
  const navigate = useNavigate();
  const { preferences } = usePreferences();
  const t = useT(preferences.language);
  const [rooms, setRooms] = useState<RoomRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [roomName, setRoomName] = useState("");
  const [creating, setCreating] = useState(false);
  const [userId, setUserId] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<RoomRow | null>(null);
  const [deleteName, setDeleteName] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const deleteDialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (deleteTarget) deleteDialog.current?.showModal();
    else deleteDialog.current?.close();
  }, [deleteTarget]);

  async function deleteRoom(event: FormEvent) {
    event.preventDefault();
    if (!deleteTarget || deleting || deleteName !== deleteTarget.name) return;
    setDeleting(true);
    setDeleteError("");
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Sign in again before deleting this room.");
      const apiUrl = import.meta.env.VITE_AI_API_URL || `${window.location.protocol}//${window.location.hostname}:5001`;
      const response = await fetch(`${apiUrl}/api/study-spaces/${deleteTarget.id}`, {
        method: "DELETE", headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Could not delete this room.");
      setRooms(current => current.filter(room => room.id !== deleteTarget.id));
      setDeleteTarget(null);
    } catch (error) {
      setDeleteError(error instanceof TypeError ? "Could not confirm deletion with the server. Refresh the room list before retrying." : error instanceof Error ? error.message : "Could not delete this room.");
    } finally { setDeleting(false); }
  }

  const loadRooms = useCallback(async () => {
    const user = await requireWorldUser(navigate);
    if (!user) return;

    setUserId(user.id);
    const { data, error: roomsError } = await supabase
      .from("study_spaces")
      .select("id, name, owner_id, created_at, study_space_members(count)")
      .order("created_at", { ascending: false });

    if (roomsError) {
      setError("Could not load your rooms. The Study World room database may not be set up yet.");
      setRooms([]);
    } else {
      setRooms((data ?? []) as RoomRow[]);
    }
    setLoading(false);
  }, [navigate]);

  useEffect(() => {
    void loadRooms();
  }, [loadRooms]);

  async function createRoom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanName = roomName.trim();
    if (cleanName.length < 2 || cleanName.length > 60 || creating) return;

    setCreating(true);
    setError("");
    const { data, error: createError } = await supabase.rpc("create_study_space", {
      p_name: cleanName,
    });

    if (createError || data === null || data === undefined) {
      setError(createError?.message ?? "The room was not created. Please try again.");
      setCreating(false);
      return;
    }

    const roomId = String(data);
    if (!/^\d+$/.test(roomId)) {
      setError("The room was created, but its ID could not be read. Refresh your room list.");
      setCreating(false);
      return;
    }
    navigate(`/rooms/${roomId}`);
  }

  return (
    <main className="sw-rooms-screen">
      <section className="sw-rooms-board" aria-labelledby="sw-rooms-title">
        <AppBreadcrumb items={[{ label: t("crumbHome"), to: "/home" }, { label: t("crumbRooms") }]} />
        <header className="sw-rooms-header">
          <button type="button" className="sw-rooms-back" onClick={() => navigate("/home")}>
            <ArrowLeft size={18} aria-hidden="true" /> {t("backHome")}
          </button>
          <div className="sw-rooms-heading">
            <span className="sw-rooms-eyebrow">✦ {t("roomsEyebrow")} ✦</span>
            <h1 id="sw-rooms-title">{t("roomsChoose")}</h1>
            <p>{t("roomsIntro")}</p>
          </div>
          <div className="sw-rooms-header-actions">
            <button type="button" className="sw-rooms-create" onClick={() => { setError(""); setShowCreate(true); }}>
              <Plus size={18} aria-hidden="true" /> {t("roomsCreate")}
            </button>
          </div>
        </header>

        {error && <p className="sw-rooms-error" role="alert">{error}</p>}

        {showCreate && (
          <form className="sw-room-create-form" onSubmit={createRoom}>
            <div className="sw-room-create-title">
              <div>
                <span className="sw-rooms-eyebrow">✦ A NEW CLASS ✦</span>
                <h2>Create a Room</h2>
              </div>
              <button type="button" className="sw-room-create-close" aria-label="Close create room form"
                onClick={() => { setShowCreate(false); setRoomName(""); }} disabled={creating}>
                <X size={19} aria-hidden="true" />
              </button>
            </div>
            <label htmlFor="sw-room-name">Room name</label>
            <input id="sw-room-name" value={roomName} maxLength={60} minLength={2}
              placeholder="For example, Biology Class" onChange={event => setRoomName(event.target.value)}
              autoFocus required />
            <p>Give your classmates a clear name for this room.</p>
            <button className="sw-rooms-create" type="submit" disabled={creating || roomName.trim().length < 2}>
              <Plus size={18} aria-hidden="true" /> {creating ? "Creating room…" : "Create Room"}
            </button>
          </form>
        )}

        {loading ? (
          <p className="sw-rooms-status" role="status">✦ Opening your bookshelf…</p>
        ) : rooms.length === 0 ? (
          <div className="sw-rooms-empty">
            <BookOpen size={42} aria-hidden="true" />
            <h2>Your bookshelf is waiting</h2>
            <p>Create a room for a class, then keep its learning materials together.</p>
            {!showCreate && <button type="button" className="sw-rooms-create" onClick={() => setShowCreate(true)}>
              <Plus size={18} aria-hidden="true" /> Create your first room
            </button>}
          </div>
        ) : (
          <div className="sw-room-grid" aria-label="Rooms you can access">
            {rooms.map(room => (
              <article key={room.id} className="sw-room-entry">
              <button type="button" className="sw-room-book"
                onClick={() => navigate(`/rooms/${room.id}`)}>
                <span className="sw-room-book-art"><img src="/assets/icons/book.png" alt="" /></span>
                <span className="sw-room-book-name">{room.name}</span>
                <span className="sw-room-book-meta">
                  {room.study_space_members?.[0]?.count ?? 1} members
                </span>
                <span className="sw-room-book-meta">{room.owner_id === userId ? "You own this room" : room.owner_id ? "Joined room" : "Room owner unavailable"}</span>
                <span className="sw-room-book-open">Open room <span aria-hidden="true">→</span></span>
              </button>
              <button type="button" className="sw-room-delete-trigger"
                disabled={room.owner_id !== userId}
                aria-describedby={room.owner_id !== userId ? `room-delete-help-${room.id}` : undefined}
                aria-label={`Delete ${room.name}`} onClick={() => { setDeleteName(""); setDeleteError(""); setDeleteTarget(room); }}>
                <Trash2 size={16} aria-hidden="true" /> Delete room
              </button>
              {room.owner_id !== userId && <p id={`room-delete-help-${room.id}`} className="sw-room-delete-help">
                {room.owner_id ? "Only the account that created this room can delete it." : "This room has no owner. Its ownership needs to be checked before it can be deleted."}
              </p>}
              </article>
            ))}
          </div>
        )}
      </section>
      <dialog ref={deleteDialog} className="sw-room-delete-dialog" aria-labelledby="sw-room-delete-title"
        aria-describedby="sw-room-delete-warning" onCancel={event => { if (deleting) event.preventDefault(); else setDeleteTarget(null); }}>
        <form onSubmit={event => void deleteRoom(event)}>
          <h2 id="sw-room-delete-title">Delete {deleteTarget?.name}?</h2>
          <p id="sw-room-delete-warning">This permanently removes the room for you and every friend who joined it. All shared PDFs, summaries, quizzes, quiz attempts, chat messages, invitations, and its saved Gemini key will be deleted. This cannot be undone.</p>
          <label htmlFor="sw-room-delete-name">Type the room name to confirm: <strong>{deleteTarget?.name}</strong></label>
          <input id="sw-room-delete-name" value={deleteName} onChange={event => setDeleteName(event.target.value)} autoComplete="off" disabled={deleting} />
          {deleteError && <p className="sw-rooms-error" role="alert">{deleteError}</p>}
          <div className="sw-room-delete-actions">
            <button type="button" autoFocus onClick={() => setDeleteTarget(null)} disabled={deleting}>Keep room</button>
            <button type="submit" className="is-danger" disabled={deleting || deleteName !== deleteTarget?.name}>
              {deleting ? "Deleting…" : "Delete for everyone"}
            </button>
          </div>
        </form>
      </dialog>
    </main>
  );
}
