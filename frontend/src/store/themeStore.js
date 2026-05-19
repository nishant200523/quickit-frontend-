import { create } from "zustand";
import { persist } from "zustand/middleware";

const useThemeStore = create(
  persist(
    (set) => ({
      theme: "light",
      accentColor: "#f59e0b",
      compactMode: false,
      setTheme: (theme) => set({ theme }),
      setAccentColor: (accentColor) => set({ accentColor }),
      setCompactMode: (compactMode) => set({ compactMode }),
    }),
    {
      name: "theme-storage",
      getStorage: () => localStorage,
    }
  )
);

export default useThemeStore;
