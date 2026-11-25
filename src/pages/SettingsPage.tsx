import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Accessibility,
  ArrowLeft,
  BookOpen,
  Eye,
  LockKeyhole,
  Moon,
  Palette,
  Timer,
  UserRound,
  Volume2,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import { usePreferences } from "../components/PreferencesProvider";
import { AppBreadcrumb } from "../components/AppBreadcrumb";
import { useT } from "../i18n";
import type { ContrastMode, TextSize, ThemeMode } from "../lib/preferences";
import "../styles/settings.css";

export default function SettingsPage() {
  const navigate = useNavigate();
  const { preferences, setPreferences } = usePreferences();
  const t = useT(preferences.language);
  const [isAnonymous, setIsAnonymous] = useState(true);
  const [savedNote, setSavedNote] = useState(false);

  useEffect(() => {
    void supabase.auth.getUser().then(({ data }) => {
      setIsAnonymous(Boolean(data.user?.is_anonymous));
    });
  }, []);

  function markSaved() {
    setSavedNote(true);
    window.setTimeout(() => setSavedNote(false), 2500);
  }

  function patch<K extends keyof typeof preferences>(key: K, value: (typeof preferences)[K]) {
    setPreferences({ [key]: value } as Partial<typeof preferences>);
    markSaved();
  }

  return (
    <main className="sw-settings-screen">
      <section className="sw-settings-frame" aria-label={t("settingsTitle")}>
        <AppBreadcrumb items={[{ label: t("crumbHome"), to: "/home" }, { label: t("crumbSettings") }]} />
        <header className="sw-settings-header">
          <button type="button" className="sw-settings-back" onClick={() => navigate("/home")}>
            <ArrowLeft size={19} /> {t("backHome")}
          </button>
          <div className="sw-settings-title">
            <span>✦ {t("settingsEyebrow")} ✦</span>
            <h1>{t("settingsTitle")}</h1>
            <p>{t("settingsIntro")}</p>
          </div>
          <span className="sw-settings-header-spacer" aria-hidden="true" />
        </header>

        {savedNote && (
          <p className="sw-settings-note sw-settings-note-success" role="status">
            <span>✦</span> {t("settingsSaved")}
          </p>
        )}

        <div className="sw-settings-groups">
          <section className="sw-settings-group sw-settings-model" aria-labelledby="settings-model">
            <h2 id="settings-model"><BookOpen size={19} /> {t("settingsModelTitle")}</h2>
            <p className="sw-settings-model-copy">{t("settingsModelDetail")}</p>
            <p className="sw-settings-model-preview" role="note">{t("settingsPreviewNote")}</p>
          </section>

          <section className="sw-settings-group" aria-labelledby="settings-profile">
            <h2 id="settings-profile"><UserRound size={19} /> {t("settingsProfile")}</h2>
            <div className="sw-settings-options">
              <div className="sw-settings-option">
                <span className="sw-settings-option-icon"><UserRound size={18} /></span>
                <span className="sw-settings-option-copy">
                  <strong>{t("settingsDisplayName")}</strong>
                  <small>{t("settingsDisplayNameDetail")}</small>
                </span>
                <button type="button" className="sw-settings-action" onClick={() => navigate("/character")}>
                  {t("settingsOpenCharacter")}
                </button>
              </div>
              <div className="sw-settings-option">
                <span className="sw-settings-option-icon"><LockKeyhole size={18} /></span>
                <span className="sw-settings-option-copy">
                  <strong>{t("settingsAccount")}</strong>
                  <small>{isAnonymous ? t("settingsAccountGuest") : t("settingsAccountDetail")}</small>
                </span>
                <button
                  type="button"
                  className="sw-settings-action"
                  onClick={() => {
                    void (async () => {
                      await supabase.auth.signOut();
                      navigate("/", { replace: true });
                    })();
                  }}
                >
                  {t("settingsSignOut")}
                </button>
              </div>
            </div>
          </section>

          <section className="sw-settings-group" aria-labelledby="settings-study">
            <h2 id="settings-study"><Timer size={19} /> {t("settingsStudy")}</h2>
            <div className="sw-settings-options">
              <div className="sw-settings-option">
                <span className="sw-settings-option-icon"><Timer size={18} /></span>
                <span className="sw-settings-option-copy">
                  <strong>{t("settingsDefaultTimer")}</strong>
                  <small>{t("settingsDefaultTimerDetail")}</small>
                </span>
                <label className="sw-settings-inline">
                  <input
                    type="number"
                    min={1}
                    max={180}
                    value={preferences.defaultTimerMinutes}
                    onChange={(e) => patch("defaultTimerMinutes", Number(e.target.value) || 25)}
                    aria-label={t("settingsDefaultTimer")}
                  />
                  <span>{t("settingsMinutes")}</span>
                </label>
              </div>
              <div className="sw-settings-option">
                <span className="sw-settings-option-icon"><Volume2 size={18} /></span>
                <span className="sw-settings-option-copy">
                  <strong>{t("settingsSounds")}</strong>
                  <small>{t("settingsSoundsDetail")}</small>
                </span>
                <button
                  type="button"
                  className={`sw-settings-toggle${preferences.studySounds ? " is-on" : ""}`}
                  aria-pressed={preferences.studySounds}
                  onClick={() => patch("studySounds", !preferences.studySounds)}
                >
                  {preferences.studySounds ? t("settingsToggleOn") : t("settingsToggleOff")}
                </button>
              </div>
            </div>
          </section>

          <section className="sw-settings-group" aria-labelledby="settings-a11y">
            <h2 id="settings-a11y"><Accessibility size={19} /> {t("settingsAppearance")}</h2>
            <div className="sw-settings-options">
              <div className="sw-settings-option sw-settings-option-stack sw-settings-theme-option">
                <span className="sw-settings-option-icon"><Moon size={18} /></span>
                <span className="sw-settings-option-copy">
                  <strong>{t("settingsTheme")}</strong>
                  <small>{t("settingsThemeDetail")}</small>
                </span>
                <div className="sw-settings-segment" role="group" aria-label={t("settingsTheme")}>
                  {([
                    ["light", t("settingsThemeLight")],
                    ["dark", t("settingsThemeDark")],
                  ] as const).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      className={preferences.theme === value ? "is-active" : undefined}
                      aria-pressed={preferences.theme === value}
                      onClick={() => patch("theme", value as ThemeMode)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="sw-settings-option sw-settings-option-stack">
                <span className="sw-settings-option-icon"><Accessibility size={18} /></span>
                <span className="sw-settings-option-copy">
                  <strong>{t("settingsTextSize")}</strong>
                  <small>{t("settingsTextSizeDetail")}</small>
                </span>
                <div className="sw-settings-segment" role="group" aria-label={t("settingsTextSize")}>
                  {([
                    ["normal", t("settingsTextNormal")],
                    ["large", t("settingsTextLarge")],
                    ["xlarge", t("settingsTextXLarge")],
                  ] as const).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      className={preferences.textSize === value ? "is-active" : undefined}
                      aria-pressed={preferences.textSize === value}
                      onClick={() => patch("textSize", value as TextSize)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="sw-settings-option">
                <span className="sw-settings-option-icon"><Palette size={18} /></span>
                <span className="sw-settings-option-copy">
                  <strong>{t("settingsMotion")}</strong>
                  <small>{t("settingsMotionDetail")}</small>
                </span>
                <button
                  type="button"
                  className={`sw-settings-toggle${preferences.reduceMotion ? " is-on" : ""}`}
                  aria-pressed={preferences.reduceMotion}
                  onClick={() => patch("reduceMotion", !preferences.reduceMotion)}
                >
                  {preferences.reduceMotion ? t("settingsToggleOn") : t("settingsToggleOff")}
                </button>
              </div>
              <div className="sw-settings-option sw-settings-option-stack">
                <span className="sw-settings-option-icon"><Eye size={18} /></span>
                <span className="sw-settings-option-copy">
                  <strong>{t("settingsContrast")}</strong>
                  <small>{t("settingsContrastDetail")}</small>
                </span>
                <div className="sw-settings-segment" role="group" aria-label={t("settingsContrast")}>
                  {([
                    ["default", t("settingsContrastDefault")],
                    ["high", t("settingsContrastHigh")],
                  ] as const).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      className={preferences.contrast === value ? "is-active" : undefined}
                      aria-pressed={preferences.contrast === value}
                      onClick={() => patch("contrast", value as ContrastMode)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="sw-settings-option sw-settings-option-stack">
                <span className="sw-settings-option-icon"><Palette size={18} /></span>
                <span className="sw-settings-option-copy">
                  <strong>{t("language")}</strong>
                  <small>English / Türkçe</small>
                </span>
                <div className="sw-settings-segment" role="group" aria-label={t("language")}>
                  <button
                    type="button"
                    className={preferences.language === "en" ? "is-active" : undefined}
                    aria-pressed={preferences.language === "en"}
                    onClick={() => patch("language", "en")}
                  >
                    {t("english")}
                  </button>
                  <button
                    type="button"
                    className={preferences.language === "tr" ? "is-active" : undefined}
                    aria-pressed={preferences.language === "tr"}
                    onClick={() => patch("language", "tr")}
                  >
                    {t("turkish")}
                  </button>
                </div>
              </div>
            </div>
          </section>

          <section className="sw-settings-group" aria-labelledby="settings-privacy">
            <h2 id="settings-privacy"><Eye size={19} /> {t("settingsPrivacy")}</h2>
            <p className="sw-settings-model-copy">{t("settingsDeviceOnlyNote")}</p>
            <div className="sw-settings-options">
              <div className="sw-settings-option sw-settings-option-stack">
                <span className="sw-settings-option-icon"><Eye size={18} /></span>
                <span className="sw-settings-option-copy">
                  <strong>{t("settingsProgressVisibility")}</strong>
                </span>
                <div className="sw-settings-segment" role="group" aria-label={t("settingsProgressVisibility")}>
                  <button
                    type="button"
                    className={preferences.progressVisibility === "friends" ? "is-active" : undefined}
                    aria-pressed={preferences.progressVisibility === "friends"}
                    onClick={() => patch("progressVisibility", "friends")}
                  >
                    {t("settingsProgressFriends")}
                  </button>
                  <button
                    type="button"
                    className={preferences.progressVisibility === "private" ? "is-active" : undefined}
                    aria-pressed={preferences.progressVisibility === "private"}
                    onClick={() => patch("progressVisibility", "private")}
                  >
                    {t("settingsProgressPrivate")}
                  </button>
                </div>
              </div>
              <div className="sw-settings-option">
                <span className="sw-settings-option-icon"><LockKeyhole size={18} /></span>
                <span className="sw-settings-option-copy">
                  <strong>{t("settingsOnline")}</strong>
                  <small>{t("settingsOnlineDetail")}</small>
                </span>
                <button
                  type="button"
                  className={`sw-settings-toggle${preferences.showOnlineStatus ? " is-on" : ""}`}
                  aria-pressed={preferences.showOnlineStatus}
                  onClick={() => patch("showOnlineStatus", !preferences.showOnlineStatus)}
                >
                  {preferences.showOnlineStatus ? t("settingsToggleOn") : t("settingsToggleOff")}
                </button>
              </div>
              <div className="sw-settings-option">
                <span className="sw-settings-option-icon"><Accessibility size={18} /></span>
                <span className="sw-settings-option-copy">
                  <strong>{t("settingsShortcuts")}</strong>
                  <small>{t("settingsShortcutsDetail")}</small>
                </span>
              </div>
            </div>
          </section>
        </div>
      </section>
    </main>
  );
}
