import { createContext, useContext } from "react";

export type StorePreferences = {
  motion: "system" | "reduced";
  density: "comfortable" | "compact";
};

export type StorePreferencesContextValue = {
  preferences: StorePreferences;
  updatePreferences: (next: Partial<StorePreferences>) => void;
};

export const StorePreferencesContext = createContext<StorePreferencesContextValue | null>(null);

export function useStorePreferences() {
  const context = useContext(StorePreferencesContext);
  if (!context) throw new Error("useStorePreferences must be used within StorePreferencesProvider");
  return context;
}
