import { useEffect, useRef, useState } from "react";
import { Mic, MicOff } from "lucide-react";
import { supabase } from "../lib/supabase";

type SignalPayload = {
  from: string;
  to?: string;
  kind: "join" | "offer" | "answer" | "ice" | "leave";
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
};

type Props = {
  roomId: number;
  userId: string;
  enabled: boolean;
};

const ICE: RTCConfiguration = {
  iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
};

/**
 * Lightweight mesh voice for Study Together (max ~3 peers).
 * Mic permission is requested only after the user opts in.
 */
export default function RoomVoice({ roomId, userId, enabled }: Props) {
  const [armed, setArmed] = useState(false);
  const [muted, setMuted] = useState(true);
  const [live, setLive] = useState(false);
  const [error, setError] = useState("");
  const [peerCount, setPeerCount] = useState(0);

  const localStreamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const audioRootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!enabled || !armed) {
      teardown();
      return;
    }

    let cancelled = false;

    async function start() {
      setError("");
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        localStreamRef.current = stream;
        stream.getAudioTracks().forEach((track) => {
          track.enabled = !muted;
        });

        const channel = supabase.channel(`study-room-voice-${roomId}`, {
          config: { broadcast: { self: false } },
        });
        channelRef.current = channel;

        channel.on("broadcast", { event: "signal" }, ({ payload }) => {
          void handleSignal(payload as SignalPayload);
        });

        await channel.subscribe(async (status) => {
          if (status !== "SUBSCRIBED" || cancelled) return;
          setLive(true);
          await channel.send({
            type: "broadcast",
            event: "signal",
            payload: { from: userId, kind: "join" } satisfies SignalPayload,
          });
        });
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Microphone permission is required for room voice."
        );
        setLive(false);
        setArmed(false);
      }
    }

    void start();

    return () => {
      cancelled = true;
      teardown();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, armed, roomId, userId]);

  useEffect(() => {
    localStreamRef.current?.getAudioTracks().forEach((track) => {
      track.enabled = !muted;
    });
  }, [muted]);

  async function ensurePeer(peerId: string): Promise<RTCPeerConnection> {
    const existing = peersRef.current.get(peerId);
    if (existing) return existing;

    const pc = new RTCPeerConnection(ICE);
    peersRef.current.set(peerId, pc);
    setPeerCount(peersRef.current.size);

    localStreamRef.current?.getTracks().forEach((track) => {
      pc.addTrack(track, localStreamRef.current!);
    });

    pc.onicecandidate = (event) => {
      if (!event.candidate || !channelRef.current) return;
      void channelRef.current.send({
        type: "broadcast",
        event: "signal",
        payload: {
          from: userId,
          to: peerId,
          kind: "ice",
          candidate: event.candidate.toJSON(),
        } satisfies SignalPayload,
      });
    };

    pc.ontrack = (event) => {
      const root = audioRootRef.current;
      if (!root) return;
      let audio = root.querySelector<HTMLAudioElement>(`audio[data-peer="${peerId}"]`);
      if (!audio) {
        audio = document.createElement("audio");
        audio.dataset.peer = peerId;
        audio.autoplay = true;
        audio.setAttribute("playsinline", "true");
        root.appendChild(audio);
      }
      audio.srcObject = event.streams[0] ?? null;
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" || pc.connectionState === "closed") {
        removePeer(peerId);
      }
    };

    return pc;
  }

  function removePeer(peerId: string) {
    const pc = peersRef.current.get(peerId);
    if (pc) {
      pc.close();
      peersRef.current.delete(peerId);
      setPeerCount(peersRef.current.size);
    }
    audioRootRef.current
      ?.querySelector(`audio[data-peer="${peerId}"]`)
      ?.remove();
  }

  async function handleSignal(signal: SignalPayload) {
    if (!signal?.from || signal.from === userId) return;
    if (signal.to && signal.to !== userId) return;

    const channel = channelRef.current;
    if (!channel) return;

    if (signal.kind === "leave") {
      removePeer(signal.from);
      return;
    }

    if (signal.kind === "join") {
      const pc = await ensurePeer(signal.from);
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await channel.send({
        type: "broadcast",
        event: "signal",
        payload: {
          from: userId,
          to: signal.from,
          kind: "offer",
          sdp: offer,
        } satisfies SignalPayload,
      });
      return;
    }

    if (signal.kind === "offer" && signal.sdp) {
      const pc = await ensurePeer(signal.from);
      await pc.setRemoteDescription(signal.sdp);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await channel.send({
        type: "broadcast",
        event: "signal",
        payload: {
          from: userId,
          to: signal.from,
          kind: "answer",
          sdp: answer,
        } satisfies SignalPayload,
      });
      return;
    }

    if (signal.kind === "answer" && signal.sdp) {
      const pc = await ensurePeer(signal.from);
      if (!pc.currentRemoteDescription) {
        await pc.setRemoteDescription(signal.sdp);
      }
      return;
    }

    if (signal.kind === "ice" && signal.candidate) {
      const pc = await ensurePeer(signal.from);
      try {
        await pc.addIceCandidate(signal.candidate);
      } catch {
        // Ignore late/duplicate ICE candidates.
      }
    }
  }

  function teardown() {
    void channelRef.current?.send({
      type: "broadcast",
      event: "signal",
      payload: { from: userId, kind: "leave" } satisfies SignalPayload,
    });
    if (channelRef.current) {
      void supabase.removeChannel(channelRef.current);
      channelRef.current = null;
    }
    peersRef.current.forEach((pc) => pc.close());
    peersRef.current.clear();
    setPeerCount(0);
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    if (audioRootRef.current) audioRootRef.current.innerHTML = "";
    setLive(false);
  }

  if (!enabled) return null;

  function onToggle() {
    if (!armed) {
      setArmed(true);
      setMuted(false);
      return;
    }
    setMuted((value) => !value);
  }

  return (
    <div className="sr-voice">
      <div ref={audioRootRef} className="sr-voice-audio" hidden aria-hidden="true" />
      <button
        type="button"
        className={`sr-voice-toggle${armed && !muted ? " is-live" : ""}`}
        aria-pressed={armed && !muted}
        aria-label={
          !armed
            ? "Enable microphone for room voice"
            : muted
              ? "Unmute microphone"
              : "Mute microphone"
        }
        title={!armed ? "Enable mic" : muted ? "Unmute mic" : "Mute mic"}
        onClick={onToggle}
      >
        {!armed || muted ? <MicOff size={16} /> : <Mic size={16} />}
        <span>{!armed ? "Join voice" : muted ? "Mic off" : "Mic on"}</span>
      </button>
      <small className="sr-voice-meta">
        {error
          ? error
          : !armed
            ? "Optional · click to share voice with this room"
            : live
              ? peerCount > 0
                ? `Voice linked · ${peerCount} peer${peerCount === 1 ? "" : "s"}`
                : "Voice ready · waiting for friends"
              : "Connecting voice…"}
      </small>
    </div>
  );
}
