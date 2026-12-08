import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { TourStep } from "../features/tour/steps";

type Theme = "system" | "light" | "dark";
type UiState = {
  theme: Theme;
  navigationOpen: boolean;
  /** The latest changelog day this browser has seen, for the "New" marker. */
  changelogSeen: string | null;
  /** The ⌘K command menu. */
  commandOpen: boolean;
  /** The create-organisation dialog, opened from the switcher or anywhere. */
  createOrganisationOpen: boolean;
  /** Getting-started checklists this browser has hidden, by user id. */
  checklistHidden: string[];
  /**
   * The language of the last site page this browser read when it was a
   * translation (PRD 54), so checkout opens in it; null after a page in the
   * default language, so Stripe picks from the browser.
   */
  siteLanguage: string | null;
  /**
   * The demo tour's step this browser left it on (PRD 56), so the admin
   * panel can offer to resume it; null when it was finished or never begun.
   * The tour's place itself lives in the URL.
   */
  tourResume: TourStep | null;
  /** Admin sidebar groups this browser has folded away, by label. */
  adminFolded: string[];
  /**
   * The page editor's zoom (PRD 77, part A), in percent or fitting the
   * canvas, and the scale it draws at now. Kept for the tab, not saved.
   */
  editorZoom: number | "fit";
  editorScale: number;
  /** The canvas's colours with the site's dark mode on (PRD 77, part B). */
  editorScheme: "light" | "dark";
  /** This browser has opened the editor's keyboard shortcuts once. */
  shortcutsSeen: boolean;
  /** Kinds of text field this browser writes as Markdown (PRD 97). */
  markdownKinds: string[];
  /** The speed this browser plays lessons at (PRD 128), for the next one too. */
  lessonSpeed: number;
  /** Support chat's sound for a team reply is off in this browser (PRD 140). */
  supportSoundMuted: boolean;
  setTheme: (theme: Theme) => void;
  toggleNavigation: () => void;
  closeNavigation: () => void;
  markChangelogSeen: (date: string) => void;
  setCommandOpen: (open: boolean) => void;
  setCreateOrganisationOpen: (open: boolean) => void;
  hideChecklist: (userId: string) => void;
  setSiteLanguage: (language: string | null) => void;
  setTourResume: (step: TourStep | null) => void;
  toggleAdminGroup: (label: string) => void;
  setEditorZoom: (zoom: number | "fit") => void;
  setEditorScale: (scale: number) => void;
  setEditorScheme: (scheme: "light" | "dark") => void;
  seeShortcuts: () => void;
  setMarkdownKind: (kind: string, markdown: boolean) => void;
  setLessonSpeed: (speed: number) => void;
  setSupportSoundMuted: (muted: boolean) => void;
};
export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      theme: "system",
      navigationOpen: false,
      changelogSeen: null,
      commandOpen: false,
      createOrganisationOpen: false,
      checklistHidden: [],
      siteLanguage: null,
      tourResume: null,
      adminFolded: [],
      editorZoom: "fit",
      editorScale: 100,
      editorScheme: "light",
      shortcutsSeen: false,
      markdownKinds: [],
      lessonSpeed: 1,
      supportSoundMuted: false,
      setSupportSoundMuted: (muted) =>
        set((state) =>
          state.supportSoundMuted === muted
            ? state
            : { supportSoundMuted: muted },
        ),
      setLessonSpeed: (speed) =>
        set((state) =>
          state.lessonSpeed === speed ? state : { lessonSpeed: speed },
        ),
      setMarkdownKind: (kind, markdown) =>
        set((state) =>
          state.markdownKinds.includes(kind) === markdown
            ? state
            : {
                markdownKinds: markdown
                  ? [...state.markdownKinds, kind]
                  : state.markdownKinds.filter((known) => known !== kind),
              },
        ),
      setEditorZoom: (zoom) => set({ editorZoom: zoom }),
      setEditorScheme: (scheme) => set({ editorScheme: scheme }),
      setEditorScale: (scale) =>
        set((state) =>
          state.editorScale === scale ? state : { editorScale: scale },
        ),
      seeShortcuts: () =>
        set((state) => (state.shortcutsSeen ? state : { shortcutsSeen: true })),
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
      setCreateOrganisationOpen: (open) =>
        set({ createOrganisationOpen: open }),
      hideChecklist: (userId) =>
        set((state) => ({
          checklistHidden: [...new Set([...state.checklistHidden, userId])],
        })),
      setSiteLanguage: (language) =>
        set((state) =>
          state.siteLanguage === language ? state : { siteLanguage: language },
        ),
      setTourResume: (step) =>
        set((state) =>
          state.tourResume === step ? state : { tourResume: step },
        ),
      toggleAdminGroup: (label) =>
        set((state) => ({
          adminFolded: state.adminFolded.includes(label)
            ? state.adminFolded.filter((folded) => folded !== label)
            : [...state.adminFolded, label],
        })),
    }),
    {
      name: "ui-preferences",
      partialize: (state) => ({
        theme: state.theme,
        changelogSeen: state.changelogSeen,
        checklistHidden: state.checklistHidden,
        siteLanguage: state.siteLanguage,
        tourResume: state.tourResume,
        adminFolded: state.adminFolded,
        shortcutsSeen: state.shortcutsSeen,
        markdownKinds: state.markdownKinds,
        lessonSpeed: state.lessonSpeed,
        supportSoundMuted: state.supportSoundMuted,
      }),
    },
  ),
);
