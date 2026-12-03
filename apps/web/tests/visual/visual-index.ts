/*
 * The list `pnpm test:visual` draws (PRD 108, part C2): every workshop
 * entry with its states and widths. The entries live in app code that only
 * Vite can load (CSS, `?raw`), so index.test.ts writes this list under
 * vitest before Playwright starts, and the spec reads it as plain JSON.
 * Nothing here imports app code: Playwright loads this file.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export type VisualEntry = {
  /** The frame's id: `ui:Button`, `block:PageHero`, `feature:admin.list.Tile`. */
  id: string;
  kind: "ui" | "block" | "feature";
  states: string[];
  widths: number[];
  /** Drawn outside the flow (a dialog): one frame per state, this tall. */
  minHeight?: number;
};

/** What's drawn: every entry and state but those in skips.ts. */
export type VisualIndex = { entries: VisualEntry[] };

const here = dirname(fileURLToPath(import.meta.url));

/** Where index.test.ts writes the list: ignored by git, kept by Playwright. */
export const visualIndexPath = join(
  here,
  "../../node_modules/.cache/visual/index.json",
);

/** Where the baselines are committed. */
export const baselinesDir = join(here, "baselines");

/** A state's baseline under its platform's folder: `ui/Button/hover-390.png`. */
export const baselineName = (id: string, state: string, width: number) => [
  ...id.split(/:(.*)/, 2),
  `${state}-${width}.png`,
];

export function readVisualIndex(): VisualIndex {
  if (!existsSync(visualIndexPath))
    throw new Error(
      "No workshop list for the visual run: start it with `pnpm test:visual`, which writes the list first.",
    );
  return JSON.parse(readFileSync(visualIndexPath, "utf8"));
}
