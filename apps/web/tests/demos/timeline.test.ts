// @vitest-environment node
/*
 * The demo recorder's cut (PRD 89): time off camera goes, long still
 * stretches shrink to `maxIdle`, captions land where their marks do in the
 * cut clip, and the same recording always cuts the same way.
 */
import { parseVtt } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { seeded } from "./director";
import { clipManifest } from "./manifest";
import { lessonRecipes, recipes } from "./recipes";
import {
  captionsVtt,
  clipClock,
  frameDurations,
  type Recording,
} from "./timeline";

const recording: Recording = {
  start: 1000,
  end: 21_000,
  // Steady frames, then a long still stretch from 9000 to 18000.
  frames: [1000, 2000, 3000, 4000, 9000, 18_000, 19_000, 20_000],
  // A page loading off camera.
  pauses: [[4500, 7500]],
  maxIdle: 2000,
};

describe("the clip's clock", () => {
  it("cuts time off camera and shortens still stretches", () => {
    const clock = clipClock(recording);
    expect(clock(1000)).toBe(0);
    expect(clock(4000)).toBe(3000);
    // Off camera, time stands still.
    expect(clock(5000)).toBe(3500);
    expect(clock(7500)).toBe(3500);
    // 4000 → 9000 was 2000 on camera: kept.
    expect(clock(9000)).toBe(5000);
    // 9000 → 18000 sat still for 9000: held for 2000 only.
    expect(clock(10_000)).toBe(6000);
    expect(clock(11_000)).toBe(7000);
    expect(clock(15_000)).toBe(7000);
    expect(clock(18_000)).toBe(7000);
    expect(clock(21_000)).toBe(10_000);
  });

  it("gives each frame its time on screen, adding up to the clip", () => {
    const { shown, duration } = frameDurations(recording);
    expect(duration).toBe(10);
    expect(shown.map((frame) => [frame.index, frame.seconds])).toEqual([
      [0, 1],
      [1, 1],
      [2, 1],
      [3, 2],
      [4, 2],
      [5, 1],
      [6, 1],
      [7, 1],
    ]);
    const total = shown.reduce((sum, frame) => sum + frame.seconds, 0);
    expect(total).toBeCloseTo(duration, 6);
  });

  it("drops frames that would show for no time", () => {
    const { shown } = frameDurations({
      ...recording,
      frames: [1000, 5000, 6000, 7000, 8000],
    });
    // 5000 and 6000 were painted off camera: only the last of them shows.
    expect(shown.map((frame) => frame.index)).toEqual([0, 3, 4]);
  });

  it("cuts the same recording the same way", () => {
    expect(frameDurations(recording)).toEqual(frameDurations(recording));
  });
});

describe("the clip's captions", () => {
  it("run from each mark to the next, at least long enough to read", () => {
    const vtt = captionsVtt(
      [
        { at: 1000, text: "Your affiliate page" },
        { at: 3000, text: "  " },
        { at: 9000, text: "Earnings by month" },
        { at: 9500, text: "Copy your link" },
        { at: 20_800, text: "Paid monthly" },
      ],
      recording,
    );
    const parsed = parseVtt(vtt);
    expect(parsed.ok && parsed.cues).toEqual([
      { start: 0, end: 5, text: "Your affiliate page" },
      { start: 5, end: 6.2, text: "Earnings by month" },
      { start: 5.5, end: 9.8, text: "Copy your link" },
      // Cut short by the end of the clip.
      { start: 9.8, end: 10, text: "Paid monthly" },
    ]);
  });
});

describe("the recording's details", () => {
  it("seeds the same wobbles for the same clip", () => {
    const a = seeded("affiliates");
    const b = seeded("affiliates");
    const c = seeded("ab-tests");
    const first = [a(), a(), a()];
    expect([b(), b(), b()]).toEqual(first);
    expect([c(), c(), c()]).not.toEqual(first);
    for (const value of first) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it("writes a manifest demos:publish accepts for every recipe", () => {
    const features = new Set<string>();
    for (const recipe of [...recipes, ...lessonRecipes]) {
      expect(features.has(recipe.feature)).toBe(false);
      features.add(recipe.feature);
      const manifest = clipManifest(
        recipe,
        { duration: 12.5, recordedAt: new Date("2026-11-30T10:00:00Z") },
        { width: 1728, height: 1080 },
      );
      expect(manifest.files).toEqual({
        video: `${recipe.feature}.mp4`,
        webm: `${recipe.feature}.webm`,
        poster: `${recipe.feature}-poster.jpg`,
        captions: `${recipe.feature}.vtt`,
      });
      expect(manifest.recordedAt).toBe("2026-11-30T10:00:00.000Z");
    }
    expect(() =>
      clipManifest(
        { feature: "Bad Name", title: "x", alt: "x", docs: null },
        { duration: 1, recordedAt: new Date() },
        { width: 1, height: 1 },
      ),
    ).toThrow();
  });
});
