export type AppLanguage = "en" | "tr";
export type TextSize = "normal" | "large" | "xlarge";
export type ContrastMode = "default" | "high";
export type ThemeMode = "light" | "dark";

export type AppPreferences = {
  language: AppLanguage;
  textSize: TextSize;
  reduceMotion: boolean;
  contrast: ContrastMode;
  theme: ThemeMode;
  defaultTimerMinutes: number;
  studySounds: boolean;
  progressVisibility: "friends" | "private";
  showOnlineStatus: boolean;
};

export const PREFERENCES_STORAGE_KEY = "study-world-preferences-v1";
export const THEME_CHOICE_STORAGE_KEY = "study-world-theme-choice-v1";
export const PREFERENCES_EVENT = "study-world-preferences-change";

export const DEFAULT_PREFERENCES: AppPreferences = {
  language: "en",
  textSize: "normal",
  reduceMotion: false,
  contrast: "default",
  theme: "dark",
  defaultTimerMinutes: 25,
  studySounds: true,
  progressVisibility: "friends",
  showOnlineStatus: true,
};

function isLanguage(value: unknown): value is AppLanguage {
  return value === "en" || value === "tr";
}

function isTextSize(value: unknown): value is TextSize {
  return value === "normal" || value === "large" || value === "xlarge";
}

function isContrast(value: unknown): value is ContrastMode {
  return value === "default" || value === "high";
}

function isTheme(value: unknown): value is ThemeMode {
  return value === "light" || value === "dark";
}

export function loadPreferences(): AppPreferences {
  try {
    const raw = localStorage.getItem(PREFERENCES_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<AppPreferences>;
    const minutes = Number(parsed.defaultTimerMinutes);
    return {
      language: isLanguage(parsed.language) ? parsed.language : DEFAULT_PREFERENCES.language,
      textSize: isTextSize(parsed.textSize) ? parsed.textSize : DEFAULT_PREFERENCES.textSize,
      reduceMotion: typeof parsed.reduceMotion === "boolean" ? parsed.reduceMotion : DEFAULT_PREFERENCES.reduceMotion,
      contrast: isContrast(parsed.contrast) ? parsed.contrast : DEFAULT_PREFERENCES.contrast,
      theme: localStorage.getItem(THEME_CHOICE_STORAGE_KEY) === "selected" && isTheme(parsed.theme)
        ? parsed.theme
        : DEFAULT_PREFERENCES.theme,
      defaultTimerMinutes: Number.isFinite(minutes) ? Math.min(180, Math.max(1, Math.round(minutes))) : DEFAULT_PREFERENCES.defaultTimerMinutes,
      studySounds: typeof parsed.studySounds === "boolean" ? parsed.studySounds : DEFAULT_PREFERENCES.studySounds,
      progressVisibility: parsed.progressVisibility === "private" ? "private" : "friends",
      showOnlineStatus: typeof parsed.showOnlineStatus === "boolean" ? parsed.showOnlineStatus : DEFAULT_PREFERENCES.showOnlineStatus,
    };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export function savePreferences(next: AppPreferences): void {
  localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(next));
  applyPreferencesToDocument(next);
  window.dispatchEvent(new CustomEvent(PREFERENCES_EVENT, { detail: next }));
}

export function updatePreferences(patch: Partial<AppPreferences>): AppPreferences {
  if (Object.prototype.hasOwnProperty.call(patch, "theme")) {
    localStorage.setItem(THEME_CHOICE_STORAGE_KEY, "selected");
  }
  const next = { ...loadPreferences(), ...patch };
  savePreferences(next);
  return next;
}

export function applyPreferencesToDocument(prefs: AppPreferences = loadPreferences()): void {
  const root = document.documentElement;
  root.lang = prefs.language;
  root.dir = "ltr";
  root.dataset.textSize = prefs.textSize;
  root.dataset.contrast = prefs.contrast;
  root.dataset.theme = prefs.theme;
  root.dataset.reduceMotion = prefs.reduceMotion ? "true" : "false";
  root.dataset.language = prefs.language;
  root.style.colorScheme = prefs.theme;
}
