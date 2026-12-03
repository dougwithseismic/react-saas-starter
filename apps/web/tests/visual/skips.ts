/*
 * What `pnpm test:visual` leaves out (PRD 108, part C2), and why: a whole
 * workshop entry by its frame id (`ui:Toaster`), or one state of it
 * (`ui:Toaster#error`). Only what can't draw the same way twice belongs
 * here. index.test.ts fails when a key names no entry or state, or has no
 * reason, and the visual run lists each one as skipped with its reason.
 */
export const visualSkips: Record<string, string> = {
  "block:UiKit":
    "Its gallery loads on its own after the frame has drawn, and each component it shows is checked as a ui: entry of its own.",
};
