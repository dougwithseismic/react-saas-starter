/*
 * Admin → Design's snapshots (snapshots.ts): what a snapshot is kept
 * under, so one taken by another build or of another job is never shown,
 * and the scale it's taken at for the size it's shown.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildId,
  captureScale,
  snapshotKey,
} from "../src/features/design/snapshots";
import type { SnapshotJob } from "../src/features/design/workshop";

const job: SnapshotJob = {
  id: "ui:Button",
  state: "default",
  theme: "light",
  width: 390,
  height: 400,
  crop: 400,
  scale: 1,
};

describe("a snapshot's key", () => {
  it("is the build's, and every part of the job's", () => {
    const key = snapshotKey(job);
    expect(key.startsWith(`${buildId()}|`)).toBe(true);
    expect(snapshotKey({ ...job })).toBe(key);
    for (const changed of [
      { id: "ui:Badge" },
      { state: "disabled" },
      { theme: "dark" as const },
      { width: 1280 },
      { height: 600 },
      { crop: 800 },
      { scale: 2 },
    ])
      expect(snapshotKey({ ...job, ...changed })).not.toBe(key);
    // A site block's carries its styles too.
    expect(snapshotKey(job, "abc")).not.toBe(snapshotKey(job, "def"));
  });

  it("names this build by its hashed assets, the same each time", () => {
    // jsdom's page has none: it's a dev build, named once.
    expect(buildId()).toMatch(/^dev/);
    expect(buildId()).toBe(buildId());
  });
});

describe("the scale a snapshot's taken at", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is sharp enough for the size it's shown, in a few steps", () => {
    vi.stubGlobal("devicePixelRatio", 1);
    expect(captureScale(0.2)).toBe(0.5);
    expect(captureScale(0.5)).toBe(1);
    expect(captureScale(1)).toBe(2);
    vi.stubGlobal("devicePixelRatio", 2);
    expect(captureScale(0.2)).toBe(1);
    expect(captureScale(0.4)).toBe(2);
  });
});
