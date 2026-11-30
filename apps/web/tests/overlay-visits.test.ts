/*
 * What overlay rules read from this browser (PRD 88, part B): a visit is
 * the usual one (every tab shares it; it ends after half an hour without a
 * page view, and works with storage refused), "once per visit" and quiet
 * time follow it, an iPad counts as a tablet, and a top banner's room is
 * decided before the first paint by the same rules, quiet time included.
 */
import {
  defaultOverlaySettings,
  type OverlaySettings,
  type SiteOverlay,
} from "@repo/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const start = Date.parse("2026-11-30T12:00:00Z");
const minute = 60_000;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(start);
  vi.resetModules();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** A fresh copy of the modules, as a new tab loads them. */
async function tab() {
  vi.resetModules();
  const visit = await import("../src/lib/visit");
  const seen = await import("../src/features/site/overlays/seen");
  return { ...visit, ...seen };
}

describe("a visit", () => {
  it("counts each page once, and every tab shares it", async () => {
    const one = await tab();
    one.noteVisit("/");
    one.noteVisit("/");
    one.noteVisit("/pricing");
    const id = one.visitId();
    expect(id).toBeTruthy();
    expect(one.visitFacts()).toMatchObject({ visit: 1, pagesThisVisit: 2 });
    // A new tab ten minutes later: the same visit, a page more.
    vi.setSystemTime(start + 10 * minute);
    const two = await tab();
    two.noteVisit("/pricing");
    expect(two.visitId()).toBe(id);
    expect(two.visitFacts()).toMatchObject({
      visit: 1,
      pagesThisVisit: 3,
      secondsOnSite: 600,
    });
  });

  it("ends after half an hour without a page view", async () => {
    const one = await tab();
    one.noteVisit("/");
    const id = one.visitId();
    vi.setSystemTime(start + 29 * minute);
    one.noteVisit("/pricing");
    expect(one.visitId()).toBe(id);
    // Half an hour after the last page view, it has run out...
    vi.setSystemTime(start + 59 * minute);
    expect(one.visitId()).toBeNull();
    // ...and the next page view starts the second.
    one.noteVisit("/about");
    expect(one.visitId()).not.toBe(id);
    expect(one.visitFacts()).toMatchObject({ visit: 2, pagesThisVisit: 1 });
  });

  it("keeps the referrer and UTM tags it began with", async () => {
    window.history.replaceState(null, "", "/offers?utm_campaign=launch");
    const one = await tab();
    one.noteVisit("/offers");
    window.history.replaceState(null, "", "/pricing");
    one.noteVisit("/pricing");
    expect(one.visitFacts().utm).toEqual({ campaign: "launch" });
    window.history.replaceState(null, "", "/");
  });

  it("works with storage refused, for the tab", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const one = await tab();
    one.noteVisit("/");
    one.noteVisit("/pricing");
    expect(one.visitId()).toBeTruthy();
    expect(one.visitFacts()).toMatchObject({ visit: 1, pagesThisVisit: 2 });
    one.writeSeen("o1", { at: Date.now() });
    expect(one.readSeen("o1").thisVisit).toBe(true);
    one.noteQuiet("o1");
    expect(one.readQuiet()).toMatchObject({ thisVisit: true, lastId: "o1" });
  });
});

describe("once per visit and quiet time", () => {
  it("follow the visit, not the tab", async () => {
    const one = await tab();
    one.noteVisit("/");
    one.writeSeen("o1", { at: Date.now() });
    one.noteQuiet("o1");
    expect(one.readSeen("o1").thisVisit).toBe(true);
    expect(one.readQuiet()).toEqual({
      lastAt: start,
      thisVisit: true,
      lastId: "o1",
    });
    expect(one.quietLets({ quiet: "visit", minutes: 10 })).toBe(false);
    expect(one.quietLets({ quiet: "minutes", minutes: 10 })).toBe(false);
    expect(one.quietLets({ quiet: "off", minutes: 10 })).toBe(true);
    // Another tab in the same visit: still seen, still quiet.
    const two = await tab();
    two.noteVisit("/pricing");
    expect(two.readSeen("o1").thisVisit).toBe(true);
    expect(two.quietLets({ quiet: "visit", minutes: 10 })).toBe(false);
    // Eleven minutes on, the minutes are up but the visit isn't.
    vi.setSystemTime(start + 11 * minute);
    expect(two.quietLets({ quiet: "minutes", minutes: 10 })).toBe(true);
    expect(two.quietLets({ quiet: "visit", minutes: 10 })).toBe(false);
    // The next visit: due again.
    vi.setSystemTime(start + 45 * minute);
    two.noteVisit("/");
    expect(two.readSeen("o1")).toMatchObject({ at: start, thisVisit: false });
    expect(two.quietLets({ quiet: "visit", minutes: 10 })).toBe(true);
  });

  it("counts a close, and keeps sent and acted", async () => {
    const one = await tab();
    one.noteVisit("/");
    one.writeSeen("o1", { at: Date.now() });
    one.noteClosed("o1");
    one.noteActed("o1");
    one.writeSeen("o1", { done: true });
    expect(one.readSeen("o1")).toEqual({
      at: start,
      thisVisit: true,
      done: true,
      acted: true,
      closes: 1,
      closedAt: start,
    });
  });
});

describe("the device", () => {
  it("reads an iPad that says it's a Mac as a tablet", async () => {
    const { deviceFrom } = await import("../src/features/site/overlays/facts");
    const mac =
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
    expect(deviceFrom({ phone: false, userAgent: mac, touchPoints: 5 })).toBe(
      "tablet",
    );
    expect(deviceFrom({ phone: false, userAgent: mac, touchPoints: 0 })).toBe(
      "desktop",
    );
    expect(
      deviceFrom({
        phone: false,
        userAgent:
          "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
        touchPoints: 5,
      }),
    ).toBe("tablet");
    // A phone-sized screen is a phone, whatever it says.
    expect(deviceFrom({ phone: true, userAgent: mac, touchPoints: 5 })).toBe(
      "phone",
    );
  });
});

describe("a top banner's room, before the first paint", () => {
  const settings: OverlaySettings = {
    ...defaultOverlaySettings("banner"),
    position: "top",
    banner: { scroll: "stays", push: true },
    triggers: { ...defaultOverlaySettings("banner").triggers, load: true },
    frequency: {
      ...defaultOverlaySettings("banner").frequency,
      cap: "always",
    },
  };
  const banner: SiteOverlay = {
    id: "banner-1",
    name: "launch",
    title: "Launch",
    settings,
    content: {},
    targeted: true,
  };

  /** Runs the banner's script after its room; whether the room shows. */
  async function held(
    rules?: { quiet: "off" | "visit" | "minutes"; minutes: number },
    overlay = banner,
  ) {
    const { roomScript } = await import("../src/features/site/overlays/room");
    document.body.innerHTML = '<div id="room"></div><script id="s"></script>';
    const script = document.getElementById("s");
    Object.defineProperty(document, "currentScript", {
      configurable: true,
      get: () => script,
    });
    new Function(roomScript(overlay, rules && { ...rules, timeZone: "UTC" }))();
    const room = document.getElementById("room");
    return !room?.hidden;
  }

  it("follows how often it shows and the site's quiet time", async () => {
    const one = await tab();
    one.noteVisit("/");
    expect(await held()).toBe(true);
    expect(await held({ quiet: "visit", minutes: 10 })).toBe(true);
    // Another overlay opened by itself this visit: quiet time says no, so
    // it takes no room (the runtime would give it back).
    one.noteQuiet("other");
    expect(await held()).toBe(true);
    expect(await held({ quiet: "visit", minutes: 10 })).toBe(false);
    expect(await held({ quiet: "minutes", minutes: 10 })).toBe(false);
    vi.setSystemTime(start + 11 * minute);
    expect(await held({ quiet: "minutes", minutes: 10 })).toBe(true);
    expect(await held({ quiet: "visit", minutes: 10 })).toBe(false);
    // Once per visit: seen in another tab of this visit, no room.
    const once = {
      ...banner,
      settings: {
        ...settings,
        frequency: { ...settings.frequency, cap: "session" as const },
      },
    };
    expect(await held(undefined, once)).toBe(true);
    one.writeSeen(once.id, { at: Date.now() });
    expect(await held(undefined, once)).toBe(false);
    // Half an hour without a page view: this page starts the next visit,
    // so it's due, and quiet time per visit lets it.
    vi.setSystemTime(start + 45 * minute);
    expect(await held(undefined, once)).toBe(true);
    expect(await held({ quiet: "visit", minutes: 10 })).toBe(true);
    delete (document as { currentScript?: unknown }).currentScript;
  });
});
