/*
 * A recipe records one feature's clip (PRD 89): who it's recorded as, its
 * title and description, the doc it belongs on, and what it does. Each
 * starts on a page opened off camera and speaks through captions; none
 * types a secret or depends on the date it's recorded.
 */
import type { Director } from "../director";

export type Recipe = {
  /** demos/out/<feature>/, and its key when published. */
  feature: string;
  title: string;
  /** What it shows, in a sentence: its description in the library. */
  alt: string;
  /** The public doc it's played on (docs/public), if any. */
  docs: string | null;
  /** Recorded signed in as the admin or the demo account (a viewer). */
  as: "admin" | "demo";
  /**
   * Not written yet: the clip's slot is on the site, waiting.
   * `pnpm demos:record` skips it; naming it says to write its steps.
   */
  stub?: true;
  run: (director: Director) => Promise<void>;
};

/**
 * A clip whose recipe isn't written yet: its key, title, what it will show
 * and where it's played, so the site can hold a place for it. Only a
 * feature still being built may have one (apps/web/tests/feature-catalogue.test.ts).
 */
export function stub(
  feature: string,
  title: string,
  alt: string,
  docs: string,
  as: Recipe["as"] = "admin",
): Recipe {
  return {
    feature,
    title,
    alt,
    docs,
    as,
    stub: true,
    async run() {
      throw new Error(
        `The ${feature} recipe is a stub: write its steps in apps/web/tests/demos/recipes/, then record it.`,
      );
    },
  };
}
