import { useEffect, useRef, useState } from "react";
import { BookOpen, Sparkles } from "lucide-react";

export function StudyWorldCharacter({ label }: { label: string }) {
  const [cheering, setCheering] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  function cheer() {
    if (timer.current) clearTimeout(timer.current);
    setCheering(true);
    timer.current = setTimeout(() => setCheering(false), 650);
  }

  return (
    <button
      className={`pixel-study-character-button${cheering ? " is-cheering" : ""}`}
      type="button"
      onClick={cheer}
      aria-label={label}
    >
      <img className="pixel-study-character" src="/assets/avatars/avatar-1-large.png" alt="" />
    </button>
  );
}

export function PixelStudyScene({
  characterLabel,
  greeting,
  note,
  description,
  title,
  subtitle,
}: {
  characterLabel: string;
  greeting: string;
  note: string;
  description: string;
  title: string;
  subtitle: string;
}) {
  return (
    <div className="pixel-study-scene" role="group" aria-label={description}>
      <div className="pixel-study-scene-glow" aria-hidden="true" />
      <div className="pixel-study-note"><Sparkles size={15} aria-hidden="true" /><span>{note}</span></div>
      <div className="pixel-study-speech" aria-hidden="true">{greeting}</div>
      <StudyWorldCharacter label={characterLabel} />
      <FloatingStudyBook />
      <div className="pixel-study-caption" aria-hidden="true">
        <span className="pixel-study-caption-icon"><BookOpen size={18} /></span>
        <span><strong>{title}</strong><small>{subtitle}</small></span>
        <span className="pixel-study-caption-sparkle">✦</span>
      </div>
    </div>
  );
}

export function FloatingStudyBook() {
  return <img className="pixel-study-floating-book" src="/assets/icons/book.png" alt="" aria-hidden="true" />;
}

export function StudyWorldLights({ variant = "welcome" }: { variant?: "welcome" | "home" }) {
  return (
    <div className={`pixel-study-lights${variant === "home" ? " pixel-study-lights--home" : ""}`} aria-hidden="true">
      {variant === "welcome" && <span className="pixel-study-room-dim" />}
      <span className="pixel-study-light pixel-study-light--left" />
      <span className="pixel-study-light pixel-study-light--right" />
    </div>
  );
}
