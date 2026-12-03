/*
 * The workshop entries `pnpm test:visual` draws (PRD 108, part C2): the UI
 * kit, the site blocks and the feature components with a workshop file,
 * each with its states and widths. Run by `pnpm verify` as a check of the
 * skip list; run by `pnpm test:visual` with VISUAL_INDEX set, it also
 * writes the list for Playwright (visual-index.ts).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { uiWorkshops } from "@repo/ui/workshops";
import { describe, expect, it } from "vitest";
import { entryFor } from "../../src/features/design/entry";
import { featureWorkshopFiles } from "../../src/features/design/feature-workshops";
import { resolver } from "../../src/features/site/resolver";
import { visualSkips } from "./skips";
import type { VisualEntry, VisualIndex } from "./visual-index";

/** A feature's id by its file's whole path (`feature:admin.list.Tile`): never ambiguous. */
const featureIds = Object.entries(featureWorkshopFiles).flatMap(
  ([path, entries]) =>
    Object.keys(entries).map(
      (name) => `feature:${path.split("/").join(".")}.${name}`,
    ),
);
const uiNames = Object.keys(uiWorkshops);
const ids = [
  ...uiNames.map((name) => `ui:${name}`),
  ...Object.keys(resolver).map((name) => `block:${name}`),
  ...featureIds,
];

const all: VisualEntry[] = ids.flatMap((id) => {
  const entry = entryFor(id);
  if (!entry) return [];
  return [
    {
      id,
      kind: entry.kind,
      states: [...entry.states],
      widths: [...entry.widths],
      ...(entry.minHeight ? { minHeight: entry.minHeight } : {}),
    },
  ];
});

describe("the visual run's list", () => {
  it("has every UI kit, block and feature workshop", () => {
    const kinds = new Set(all.map((entry) => entry.kind));
    expect([...kinds].sort()).toEqual(["block", "feature", "ui"]);
    // Every feature id finds its own workshop, and every UI kit entry too.
    expect(all.filter((entry) => entry.kind === "feature")).toHaveLength(
      featureIds.length,
    );
    expect(all.filter((entry) => entry.kind === "ui")).toHaveLength(
      uiNames.length,
    );
  });

  it("skips only entries and states that exist, each with a reason", () => {
    for (const [key, reason] of Object.entries(visualSkips)) {
      const [id, state] = key.split("#");
      const entry = all.find((each) => each.id === id);
      expect(entry, `${key} names no workshop entry`).toBeDefined();
      if (state) expect(entry?.states, key).toContain(state);
      expect(reason.trim().length, `${key} needs a reason`).toBeGreaterThan(10);
    }
  });

  it("names each baseline by a safe state name", () => {
    for (const entry of all)
      for (const state of entry.states)
        expect(state, entry.id).toMatch(/^[\w-]+$/);
  });

  it.runIf(process.env.VISUAL_INDEX)("writes the list", () => {
    const path = process.env.VISUAL_INDEX ?? "";
    const index: VisualIndex = {
      entries: all
        .filter((entry) => !visualSkips[entry.id])
        .map((entry) => ({
          ...entry,
          states: entry.states.filter(
            (state) => !visualSkips[`${entry.id}#${state}`],
          ),
        })),
    };
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `${JSON.stringify(index, null, 2)}\n`);
  });
});
