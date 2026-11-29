import { create } from "zustand";
import { persist } from "zustand/middleware";

type Theme = "system" | "light" | "dark";
type UiState = {
  theme: Theme;
  navigationOpen: boolean;
  /** The latest changelog day this browser has seen, for the "New" marker. */
  changelogSeen: string | null;
  /** The ⌘K command menu. */
  commandOpen: boolean;
  /** Getting-started checklists this browser has hidden, by user id. */
  checklistHidden: string[];
  /**
   * The language of the last site page this browser read when it was a
   * translation (PRD 54), so checkout opens in it; null after a page in the
   * default language, so Stripe picks from the browser.
   */
  siteLanguage: string | null;
  setTheme: (theme: Theme) => void;
  toggleNavigation: () => void;
  closeNavigation: () => void;
  markChangelogSeen: (date: string) => void;
  setCommandOpen: (open: boolean) => void;
  hideChecklist: (userId: string) => void;
  setSiteLanguage: (language: string | null) => void;
};
export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      theme: "system",
      navigationOpen: false,
      changelogSeen: null,
      commandOpen: false,
      checklistHidden: [],
      siteLanguage: null,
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
      setCommandOpen: (open) => set({ commandOpen: open }),
      hideChecklist: (userId) =>
        set((state) => ({
          checklistHidden: [...new Set([...state.checklistHidden, userId])],
        })),
      setSiteLanguage: (language) =>
        set((state) =>
          state.siteLanguage === language ? state : { siteLanguage: language },
        ),
    }),
    {
      name: "ui-preferences",
      partialize: (state) => ({
        theme: state.theme,
        changelogSeen: state.changelogSeen,
        checklistHidden: state.checklistHidden,
        siteLanguage: state.siteLanguage,
      }),
    },
  ),
);
