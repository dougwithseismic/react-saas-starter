/*
 * What overlay rules read from this browser (PRD 88, part B): a visit is
 * the usual one (every tab shares it; it ends after half an hour without a
 * page view, and works with storage refused), "once per visit" and quiet
 * time follow it, an iPad counts as a tablet, and a top banner's room is
 * decided before the first paint by the same rules. Quiet time leaves a
 * banner be (PRD 106): it sits at the page's edge and interrupts nothing.
 */
import {
  defaultOverlaySettings,
  type OverlaySettings,
  type SiteOverlay,
} from "@repo/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// Only the script, not the banner's drawing (and every site block with it).
import { roomScript } from "../src/features/site/overlays/room-script";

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

  it('remembers when each form was sent, for "in the last N days"', async () => {
    const one = await tab();
    one.noteVisit("/");
    one.noteFormSent("f1");
    vi.setSystemTime(start + 10 * minute);
    one.noteFormSent("f2");
    expect(one.visitFacts()).toMatchObject({
      formsSent: ["f1", "f2"],
      formsSentAt: { f1: start, f2: start + 10 * minute },
    });
    // Sent again: the newest time, still listed once.
    vi.setSystemTime(start + 20 * minute);
    one.noteFormSent("f1");
    expect(one.visitFacts()).toMatchObject({
      formsSent: ["f1", "f2"],
      formsSentAt: { f1: start + 20 * minute, f2: start + 10 * minute },
    });
  });

  it("dates forms sent before times were kept at the next visit", async () => {
    localStorage.setItem("site-forms-sent", JSON.stringify(["old"]));
    const one = await tab();
    one.noteVisit("/");
    expect(one.visitFacts().formsSentAt).toEqual({ old: start });
    // Later visits leave the date be.
    vi.setSystemTime(start + 60 * minute);
    one.noteVisit("/pricing");
    expect(one.visitFacts().formsSentAt).toEqual({ old: start });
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
    // Another tab in the same visit: still seen, still quiet.
    const two = await tab();
    two.noteVisit("/pricing");
    expect(two.readSeen("o1").thisVisit).toBe(true);
    expect(two.readQuiet()).toEqual({
      lastAt: start,
      thisVisit: true,
      lastId: "o1",
    });
    // Eleven minutes on, the visit isn't over: the minutes count from the
    // last one (the verdict's quiet time weighs them).
    vi.setSystemTime(start + 11 * minute);
    two.noteVisit("/");
    expect(two.readQuiet()).toMatchObject({ lastAt: start, thisVisit: true });
    // The next visit: due again, and quiet again.
    vi.setSystemTime(start + 45 * minute);
    two.noteVisit("/");
    expect(two.readSeen("o1")).toMatchObject({ at: start, thisVisit: false });
    expect(two.readQuiet()).toMatchObject({ lastAt: start, thisVisit: false });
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
  function held(overlay = banner) {
    document.body.innerHTML = '<div id="room"></div><script id="s"></script>';
    const script = document.getElementById("s");
    Object.defineProperty(document, "currentScript", {
      configurable: true,
      get: () => script,
    });
    new Function(roomScript(overlay))();
    const room = document.getElementById("room");
    return !room?.hidden;
  }

  it("follows how often it shows, and quiet time leaves it be", async () => {
    const one = await tab();
    one.noteVisit("/");
    expect(held()).toBe(true);
    // Another overlay opened by itself this visit: a banner interrupts
    // nothing, so quiet time doesn't hold it back, and it keeps its room.
    one.noteQuiet("other");
    expect(held()).toBe(true);
    // Once per visit: seen in another tab of this visit, no room.
    const once = {
      ...banner,
      settings: {
        ...settings,
        frequency: { ...settings.frequency, cap: "session" as const },
      },
    };
    expect(held(once)).toBe(true);
    one.writeSeen(once.id, { at: Date.now() });
    expect(held(once)).toBe(false);
    // Half an hour without a page view: this page starts the next visit,
    // so it's due.
    vi.setSystemTime(start + 45 * minute);
    expect(held(once)).toBe(true);
    delete (document as { currentScript?: unknown }).currentScript;
  });
});
