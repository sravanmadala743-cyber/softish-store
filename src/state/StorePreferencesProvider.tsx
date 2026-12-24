import { useEffect, useMemo, useState, type PropsWithChildren } from "react";
import { StorePreferencesContext, type StorePreferences, type StorePreferencesContextValue } from "./storePreferencesContext";

const storageKey = "softish:store-preferences:v1";
const defaults: StorePreferences = { motion: "system", density: "comfortable" };

function readPreferences(): StorePreferences {
  try {
    const stored = localStorage.getItem(storageKey);
    if (!stored) return defaults;
    const parsed = JSON.parse(stored) as Partial<StorePreferences>;
    return {
      motion: parsed.motion === "reduced" ? "reduced" : "system",
      density: parsed.density === "compact" ? "compact" : "comfortable",
    };
  } catch {
    return defaults;
  }
}

export function StorePreferencesProvider({ children }: PropsWithChildren) {
  const [preferences, setPreferences] = useState(readPreferences);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.softishMotion = preferences.motion;
    root.dataset.catalogDensity = preferences.density;
    try {
      localStorage.setItem(storageKey, JSON.stringify(preferences));
    } catch {
      // The preference still applies for this session when storage is unavailable.
    }
  }, [preferences]);

  const value = useMemo<StorePreferencesContextValue>(() => ({
    preferences,
    updatePreferences(next) {
      setPreferences((current) => ({ ...current, ...next }));
    },
  }), [preferences]);

  return <StorePreferencesContext.Provider value={value}>{children}</StorePreferencesContext.Provider>;
}
