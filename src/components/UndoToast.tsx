import { useEffect, useState } from "react";
import { X } from "lucide-react";

export type UndoToastState = {
  message: string;
  undoLabel?: string;
  onUndo?: () => void;
} | null;

export function UndoToast({
  toast,
  onDismiss,
  durationMs = 6000,
}: {
  toast: UndoToastState;
  onDismiss: () => void;
  durationMs?: number;
}) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!toast) {
      setVisible(false);
      return;
    }
    setVisible(true);
    const timeout = window.setTimeout(() => {
      setVisible(false);
      onDismiss();
    }, durationMs);
    return () => window.clearTimeout(timeout);
  }, [toast, durationMs, onDismiss]);

  if (!toast || !visible) return null;

  return (
    <div className="sw-undo-toast" role="status" aria-live="polite">
      <span>{toast.message}</span>
      {toast.onUndo && (
        <button
          type="button"
          className="sw-undo-toast-action"
          onClick={() => {
            toast.onUndo?.();
            onDismiss();
          }}
        >
          {toast.undoLabel || "Undo"}
        </button>
      )}
      <button type="button" className="sw-undo-toast-close" aria-label="Dismiss" onClick={onDismiss}>
        <X size={16} />
      </button>
    </div>
  );
}
