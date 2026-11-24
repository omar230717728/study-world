import { Timer } from "lucide-react";
import { usePreferences } from "./PreferencesProvider";
import { useT } from "../i18n";

export function FocusModeBanner({
  locked,
  variant = "tools",
  onDismiss,
}: {
  locked: boolean;
  variant?: "tools" | "chat";
  onDismiss?: () => void;
}) {
  const { preferences } = usePreferences();
  const t = useT(preferences.language);
  if (!locked) return null;

  return (
    <div className="sw-focus-mode-banner" role="status" aria-live="polite">
      <span className="sw-focus-mode-banner-icon" aria-hidden="true">
        <Timer size={18} />
      </span>
      <div>
        <strong>{t("focusLockedTitle")}</strong>
        <p>{variant === "chat" ? t("focusLockedChat") : t("focusLockedBody")}</p>
      </div>
      {onDismiss && (
        <button type="button" className="sw-focus-mode-banner-dismiss" onClick={onDismiss}>
          {t("focusBannerDismiss")}
        </button>
      )}
    </div>
  );
}
