import { create } from "zustand";
import { persist } from "zustand/middleware";

type Theme = "system" | "light" | "dark";
type UiState = {
  theme: Theme;
  navigationOpen: boolean;
  /** The latest changelog day this browser has seen, for the "New" marker. */
  changelogSeen: string | null;
  setTheme: (theme: Theme) => void;
  toggleNavigation: () => void;
  closeNavigation: () => void;
  markChangelogSeen: (date: string) => void;
};
export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      theme: "system",
      navigationOpen: false,
      changelogSeen: null,
      setTheme: (theme) => set({ theme }),
      toggleNavigation: () =>
        set((state) => ({ navigationOpen: !state.navigationOpen })),
      closeNavigation: () => set({ navigationOpen: false }),
      markChangelogSeen: (date) =>
        set((state) =>
          state.changelogSeen && state.changelogSeen >= date
            ? state
            : { changelogSeen: date },
        ),
    }),
    {
      name: "ui-preferences",
      partialize: (state) => ({
        theme: state.theme,
        changelogSeen: state.changelogSeen,
      }),
    },
  ),
);
