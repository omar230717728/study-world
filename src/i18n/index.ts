import { loadPreferences } from "../lib/preferences";
import { en, type MessageKey } from "./en";
import { tr } from "./tr";

const catalogs = { en, tr } as const;

export type { MessageKey };

export function t(key: MessageKey, language = loadPreferences().language): string {
  return catalogs[language][key] ?? en[key] ?? key;
}

export function useT(language: "en" | "tr") {
  return (key: MessageKey) => t(key, language);
}
