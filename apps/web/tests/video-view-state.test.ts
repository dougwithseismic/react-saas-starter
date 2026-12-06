import type { VideoEvent, VideoViewIngest } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { EmbedMedia } from "../src/features/site/kit/lesson-media";
import { readClock } from "../src/features/video/clock";
import { trackMedia } from "../src/features/video/track";
import { ViewState } from "../src/features/video/view-state";

// One view of a video (PRD 132): what the tracker reads from a player's
// plays, pauses and time updates, whichever player it is.

const key = "youtube:dQw4w9WgXcQ" as const;

function clocked() {
  let now = 1_000_000;
  const events: VideoEvent[] = [];
  const view = new ViewState({
    video: key,
    id: "00000000-0000-4000-8000-000000000001",
    now: () => now,
    emit: (event) => events.push(event),
  });
  /** Plays from where it is to `to`, a second of wall clock per second. */
  const playTo = (to: number, from: number) => {
    for (let at = from + 1; at <= to; at++) {
      now += 1000;
      view.time(at, 1);
    }
  };
  return {
    view,
    events,
    playTo,
    wait: (ms: number) => {
      now += ms;
    },
    types: () => events.map((event) => event.type),
  };
}

describe("a video view", () => {
  it("starts once, and fires each milestone once as depth grows", () => {
    const { view, playTo, types, events } = clocked();
    view.setDuration(100);
    view.play(0);
    playTo(60, 0);
    view.pause(60);
    view.play(60);
    playTo(96, 60);
    expect(types().filter((type) => type === "video.started")).toHaveLength(1);
    expect(
      events
        .filter((event) => event.type === "video.progress")
        .map((event) => event.milestone),
    ).toEqual([25, 50, 75, 90]);
    expect(types()).toContain("video.completed");
    expect(view.completed).toBe(true);
    expect(Math.round(view.watchedSeconds)).toBe(96);
  });

  it("reads a jump the clock can't explain as a seek, and never as depth", () => {
    const { view, playTo, events } = clocked();
    view.setDuration(200);
    view.play(0);
    playTo(10, 0);
    // A second later the playhead is at 150: a skip ahead.
    view.time(150, 1);
    expect(view.skips).toBe(1);
    expect(view.seeks).toEqual([{ from: 10, to: 150 }]);
    // Seeking reaches no milestone: depth is what was played.
    expect(view.percentWatched).toBe(5);
    expect(events.some((event) => event.type === "video.progress")).toBe(false);
    const seek = events.find((event) => event.type === "video.seek");
    expect(seek).toMatchObject({ from: 10, to: 150 });
  });

  it("counts a seek back as a seek, not a skip, and replays count twice", () => {
    const { view, playTo } = clocked();
    view.setDuration(100);
    view.play(0);
    playTo(20, 0);
    view.time(5, 1);
    playTo(20, 5);
    view.pause(20);
    expect(view.skips).toBe(0);
    expect(view.seeks).toEqual([{ from: 20, to: 5 }]);
    const snapshot = view.snapshot("/watch");
    // 0–5 seconds once, 5–20 twice.
    expect(snapshot?.buckets[2]).toBe(1);
    expect(snapshot?.buckets[10]).toBe(2);
    expect(snapshot?.buckets[25]).toBe(0);
    expect(snapshot?.watched).toBe(35);
  });

  it("reads a seek while paused, and buffering or a slow clock as neither", () => {
    const { view, playTo, wait } = clocked();
    view.setDuration(100);
    view.play(0);
    playTo(10, 0);
    // The player stalled for 5 s, then caught up: no seek.
    wait(5000);
    view.time(12, 1);
    view.pause(12);
    view.time(40, 1);
    expect(view.seeks).toEqual([{ from: 12, to: 40 }]);
    expect(view.skips).toBe(1);
  });

  it("takes where it sits before the first play as its start, not a skip", () => {
    const { view, playTo } = clocked();
    view.setDuration(100);
    view.time(30, 1);
    view.play(30);
    playTo(35, 30);
    expect(view.seeks).toEqual([]);
    expect(view.percentWatched).toBe(35);
  });

  it("replays after the end without a seek back", () => {
    const { view, playTo, types } = clocked();
    view.setDuration(10);
    view.play(0);
    playTo(10, 0);
    view.pause(10);
    view.finish(10);
    view.play(0);
    expect(view.seeks).toEqual([]);
    expect(types()).toContain("video.replay");
    expect(types().filter((type) => type === "video.completed")).toHaveLength(
      1,
    );
  });

  it("sends nothing until it has started and knows its length", () => {
    const { view, playTo } = clocked();
    expect(view.snapshot("/")).toBeNull();
    view.play(0);
    playTo(3, 0);
    expect(view.snapshot("/")).toBeNull();
    view.setDuration(60);
    expect(view.snapshot("/", "Intro")).toMatchObject({
      video: key,
      path: "/",
      title: "Intro",
      duration: 60,
      completed: false,
    });
  });
});

/** A player that reads like a media element, driven by the test. */
class FakeMedia extends EventTarget {
  currentTime = 0;
  duration = 120;
  paused = true;
  playbackRate = 1;
  muted = false;
  play() {
    this.paused = false;
    this.dispatchEvent(new Event("play"));
    return Promise.resolve();
  }
  pause() {
    this.paused = true;
    this.dispatchEvent(new Event("pause"));
  }
}

describe("tracking a player", () => {
  it("sends the view on pause, only when it changed, and when it stops", () => {
    const media = new FakeMedia();
    const sent: [VideoViewIngest, boolean][] = [];
    const stop = trackMedia(media as unknown as HTMLVideoElement, {
      video: key,
      title: "Intro",
      send: (view, beacon) => sent.push([view, beacon]),
      sending: () => true,
    });
    void media.play();
    media.currentTime = 0.5;
    media.dispatchEvent(new Event("timeupdate"));
    media.pause();
    media.pause();
    expect(sent).toHaveLength(2);
    expect(sent[0]?.[1]).toBe(false);
    void media.play();
    // Nothing new played: stopping has nothing to send.
    stop();
    expect(sent).toHaveLength(2);
    const again = new FakeMedia();
    const restart = trackMedia(again as unknown as HTMLVideoElement, {
      video: key,
      title: "Intro",
      send: (view, beacon) => sent.push([view, beacon]),
      sending: () => true,
    });
    void again.play();
    again.currentTime = 1;
    again.dispatchEvent(new Event("timeupdate"));
    restart();
    expect(sent).toHaveLength(4);
    expect(sent.at(-1)?.[1]).toBe(true);
    expect(sent.at(-1)?.[0]).toMatchObject({ video: key, title: "Intro" });
  });

  it("sends nothing while analytics may not", () => {
    const media = new FakeMedia();
    const sent: VideoViewIngest[] = [];
    const stop = trackMedia(media as unknown as HTMLVideoElement, {
      video: key,
      send: (view) => sent.push(view),
      sending: () => false,
    });
    void media.play();
    media.pause();
    stop();
    expect(sent).toEqual([]);
  });

  it("tells the page each event, for the admin's live feed", () => {
    const media = new FakeMedia();
    const heard: string[] = [];
    const listen = (event: Event) =>
      heard.push((event as CustomEvent<VideoEvent>).detail.type);
    window.addEventListener("lp:video", listen);
    const stop = trackMedia(media as unknown as HTMLVideoElement, {
      video: key,
      send: () => {},
      sending: () => true,
    });
    void media.play();
    media.pause();
    stop();
    window.removeEventListener("lp:video", listen);
    expect(heard).toEqual(["video.started", "video.play", "video.pause"]);
  });
});

describe("a YouTube or Vimeo player's sound and buffering", () => {
  it("mutes through its message API and says so", () => {
    const media = new EmbedMedia("youtube", () => {});
    const heard: string[] = [];
    media.addEventListener("volumechange", () => heard.push("volumechange"));
    media.muted = true;
    media.muted = true;
    expect(media.muted).toBe(true);
    media.muted = false;
    expect(heard).toEqual(["volumechange", "volumechange"]);
  });
});

describe("a typed time", () => {
  it("reads seconds, m:ss and h:mm:ss", () => {
    expect(readClock("83")).toBe(83);
    expect(readClock("1:23")).toBe(83);
    expect(readClock("1:02:03")).toBe(3723);
    expect(readClock("1:75")).toBeNull();
    expect(readClock("soon")).toBeNull();
    expect(readClock("")).toBeNull();
  });
});
