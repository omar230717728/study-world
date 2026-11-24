import { useRef, type ReactNode } from "react";
import { useFocusTrap } from "../hooks/useFocusTrap";

/** Wraps a dialog panel with focus trap + Escape handling. */
export function ModalFocusRoot({
  active,
  onEscape,
  className,
  role = "dialog",
  "aria-labelledby": ariaLabelledby,
  "aria-describedby": ariaDescribedby,
  "aria-modal": ariaModal = true,
  children,
}: {
  active: boolean;
  onEscape?: () => void;
  className?: string;
  role?: "dialog" | "alertdialog";
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
  "aria-modal"?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(active, ref, onEscape);
  return (
    <div
      ref={ref}
      className={className}
      role={role}
      aria-modal={ariaModal}
      aria-labelledby={ariaLabelledby}
      aria-describedby={ariaDescribedby}
      tabIndex={-1}
    >
      {children}
    </div>
  );
}
