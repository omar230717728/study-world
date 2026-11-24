import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  applyPreferencesToDocument,
  loadPreferences,
  PREFERENCES_EVENT,
  updatePreferences,
  type AppPreferences,
} from "../lib/preferences";

type PreferencesContextValue = {
  preferences: AppPreferences;
  setPreferences: (patch: Partial<AppPreferences>) => void;
};

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [preferences, setPreferencesState] = useState<AppPreferences>(() => loadPreferences());

  useEffect(() => {
    applyPreferencesToDocument(preferences);
    const onChange = (event: Event) => {
      const detail = (event as CustomEvent<AppPreferences>).detail;
      if (detail) setPreferencesState(detail);
      else setPreferencesState(loadPreferences());
    };
    window.addEventListener(PREFERENCES_EVENT, onChange);
    return () => window.removeEventListener(PREFERENCES_EVENT, onChange);
  }, [preferences]);

  const value = useMemo<PreferencesContextValue>(
    () => ({
      preferences,
      setPreferences: (patch) => setPreferencesState(updatePreferences(patch)),
    }),
    [preferences],
  );

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function usePreferences() {
  const ctx = useContext(PreferencesContext);
  if (!ctx) throw new Error("usePreferences must be used inside PreferencesProvider");
  return ctx;
}
