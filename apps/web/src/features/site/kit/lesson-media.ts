/*
 * A lesson's video and its controls (PRD 128). The lesson player provides
 * this context around a lesson's page; the page's first Video block that
 * plays a library video, YouTube or Vimeo (and isn't a muted clip) claims
 * it, and shows the player's controls and the lesson's chapters under it.
 * The blocks stay the site's: this file knows nothing of courses.
 *
 * A YouTube or Vimeo video is driven by messages to its player
 * (EmbedMedia), with no script of theirs on the page: it reads like a
 * media element (currentTime, duration, paused, playbackRate, play and
 * pause) and sends the same events, to whoever listens to it and on the
 * block's element, where the lesson player's capture listeners keep the
 * learner's place as they do for a library video.
 */
import { type VideoSource, videoPlayerOrigins } from "@repo/contracts";
import { type ComponentType, createContext, useContext, useId } from "react";

/** What the controls drive: a media element, or a YouTube or Vimeo player. */
export type LessonMediaLike = HTMLMediaElement | EmbedMedia;

export type LessonDeckProps = {
  /** The video's player, once it's there. */
  media: LessonMediaLike | null;
  /** Starts a library video: its sources go in and its poster goes. */
  start?: () => void;
  /** A library video's files and poster, to play it as audio. */
  file?: { sources: { src: string; type: string }[]; poster: string | null };
};

export type LessonMedia = {
  /** The first Video block to ask, in reading order, gets the controls. */
  claim: (id: string) => boolean;
  /**
   * The second to start at, taken by the first play: a `?t=` link or a
   * chapter pressed before the video started. Else the learner's place.
   */
  start: { current: number | null };
  Deck: ComponentType<LessonDeckProps>;
};

export const LessonMediaContext = createContext<LessonMedia | null>(null);

/**
 * The lesson's controls when this Video block is the lesson's video, else
 * null. `useId` is the same on the server and in the browser, so the same
 * block claims them in both, and the chapters are in the first HTML.
 */
export function useLessonVideo(eligible: boolean) {
  const lesson = useContext(LessonMediaContext);
  const id = useId();
  return eligible && lesson?.claim(id) ? lesson : null;
}

/** Whether a video has started loading: what a seek can act on. */
export function begun(media: LessonMediaLike) {
  return media instanceof EmbedMedia ? media.started : media.readyState > 0;
}

type Message = Record<string, unknown>;
const record = (value: unknown): Message | null =>
  value && typeof value === "object" ? (value as Message) : null;
const num = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

/**
 * A YouTube or Vimeo player, driven by message. Before it's pressed there's
 * no player: play() asks the block to load it (`open`) at the second the
 * lesson player picked when it heard `loadedmetadata` (the learner's place,
 * a chapter or a `?t=` link), and the player starts itself there.
 */
export class EmbedMedia extends EventTarget {
  readonly provider: Exclude<VideoSource["provider"], "loom">;
  /** The block's element, where the lesson player hears its events. */
  node: HTMLElement | null = null;
  private frame: HTMLIFrameElement | null = null;
  private time = 0;
  private length = Number.NaN;
  private rate = 1;
  private silent = false;
  private stopped = true;
  private ready = false;
  private heard = false;
  private handshake: number | undefined;
  private readonly open: (start: number) => void;

  constructor(
    provider: Exclude<VideoSource["provider"], "loom">,
    open: (start: number) => void,
    /** Where the link itself starts it (YouTube's `?t=30`). */
    from = 0,
  ) {
    super();
    this.provider = provider;
    this.open = open;
    this.time = from;
  }

  get started() {
    return this.frame !== null;
  }
  get currentTime() {
    return this.time;
  }
  set currentTime(seconds: number) {
    const top = Number.isFinite(this.length) ? this.length : seconds;
    this.time = Math.max(0, Math.min(seconds, top));
    if (this.ready)
      this.send(
        this.provider === "youtube"
          ? { func: "seekTo", args: [this.time, true] }
          : { method: "setCurrentTime", value: this.time },
      );
    this.emit("timeupdate");
  }
  get duration() {
    return this.length;
  }
  get paused() {
    return this.stopped;
  }
  get playbackRate() {
    return this.rate;
  }
  set playbackRate(rate: number) {
    if (rate === this.rate) return;
    this.rate = rate;
    this.sendRate();
    this.emit("ratechange");
  }

  get muted() {
    return this.silent;
  }
  set muted(muted: boolean) {
    if (muted === this.silent) return;
    this.silent = muted;
    this.send(
      this.provider === "youtube"
        ? { func: muted ? "mute" : "unMute" }
        : { method: "setVolume", value: muted ? 0 : 1 },
    );
    this.emit("volumechange");
  }

  play() {
    if (!this.frame) {
      // The lesson player sets currentTime as it hears this.
      this.emit("loadedmetadata");
      this.open(Math.floor(this.time));
    } else
      this.send(
        this.provider === "youtube"
          ? { func: "playVideo" }
          : { method: "play" },
      );
    return Promise.resolve();
  }
  pause() {
    this.send(
      this.provider === "youtube"
        ? { func: "pauseVideo" }
        : { method: "pause" },
    );
  }

  /** The player's iframe, as React mounts and unmounts it. */
  attach = (frame: HTMLIFrameElement | null) => {
    if (frame === this.frame) return;
    this.detach();
    this.frame = frame;
    if (!frame) return;
    window.addEventListener("message", this.hear);
    if (this.provider !== "youtube") return;
    // YouTube talks once it's told someone listens, which it misses while
    // it loads: told again until it answers.
    let tries = 0;
    this.handshake = window.setInterval(() => {
      if (this.heard || tries++ > 60) window.clearInterval(this.handshake);
      else this.post({ event: "listening", id: 1, channel: "widget" });
    }, 250);
  };

  private detach() {
    window.clearInterval(this.handshake);
    window.removeEventListener("message", this.hear);
    this.ready = false;
    this.heard = false;
  }

  private emit(type: string) {
    this.dispatchEvent(new Event(type));
    this.node?.dispatchEvent(new CustomEvent(type, { detail: this }));
  }

  private post(message: Message) {
    this.frame?.contentWindow?.postMessage(
      JSON.stringify(message),
      videoPlayerOrigins[this.provider],
    );
  }

  private send(command: Message) {
    if (!this.ready) return;
    this.post(
      this.provider === "youtube"
        ? { event: "command", args: [], id: 1, channel: "widget", ...command }
        : command,
    );
  }

  private sendRate() {
    this.send(
      this.provider === "youtube"
        ? { func: "setPlaybackRate", args: [this.rate] }
        : { method: "setPlaybackRate", value: this.rate },
    );
  }

  private state(next: "play" | "pause" | "ended") {
    if (next === "play" && this.stopped) {
      this.stopped = false;
      this.emit("play");
      this.emit("playing");
    } else if (next !== "play" && !this.stopped) {
      this.stopped = true;
      this.emit("pause");
    }
    if (next === "ended") this.emit("ended");
  }

  private hear = (event: MessageEvent) => {
    if (
      !this.frame ||
      event.source !== this.frame.contentWindow ||
      event.origin !== videoPlayerOrigins[this.provider]
    )
      return;
    let data: unknown = event.data;
    if (typeof data === "string")
      try {
        data = JSON.parse(data);
      } catch {
        return;
      }
    const message = record(data);
    if (!message) return;
    if (this.provider === "youtube") this.fromYouTube(message);
    else this.fromVimeo(message);
  };

  private fromYouTube(message: Message) {
    this.heard = true;
    const kind = message.event;
    if (kind === "onReady" || kind === "initialDelivery") {
      const wasReady = this.ready;
      this.ready = true;
      if (!wasReady && this.rate !== 1) this.sendRate();
    }
    const info =
      kind === "infoDelivery" || kind === "initialDelivery"
        ? record(message.info)
        : kind === "onStateChange"
          ? { playerState: message.info }
          : null;
    if (!info) return;
    const length = num(info.duration);
    if (length && length > 0 && length !== this.length) {
      this.length = length;
      this.emit("durationchange");
    }
    const rate = num(info.playbackRate);
    if (rate && rate !== this.rate) {
      this.rate = rate;
      this.emit("ratechange");
    }
    if (typeof info.muted === "boolean" && info.muted !== this.silent) {
      this.silent = info.muted;
      this.emit("volumechange");
    }
    const time = num(info.currentTime);
    if (time !== null) {
      this.time = time;
      this.emit("timeupdate");
    }
    // 1 playing, 2 paused, 0 ended, 3 buffering; cued (5) changes nothing.
    const playerState = num(info.playerState);
    if (playerState === 1) this.state("play");
    else if (playerState === 2) this.state("pause");
    else if (playerState === 0) this.state("ended");
    else if (playerState === 3) this.emit("waiting");
  }

  private fromVimeo(message: Message) {
    const data = record(message.data);
    if (message.event === "ready") {
      this.ready = true;
      for (const name of [
        "play",
        "pause",
        "ended",
        "timeupdate",
        "playbackratechange",
        "bufferstart",
        "volumechange",
      ])
        this.send({ method: "addEventListener", value: name });
      this.send({ method: "getDuration" });
      this.send({ method: "getPaused" });
      if (this.rate !== 1) this.sendRate();
      return;
    }
    if (message.method === "getDuration") {
      const length = num(message.value);
      if (length && length > 0) {
        this.length = length;
        this.emit("durationchange");
      }
    } else if (message.method === "getPaused")
      this.state(message.value === false ? "play" : "pause");
    switch (message.event) {
      case "timeupdate": {
        const time = num(data?.seconds);
        const length = num(data?.duration);
        if (length && length !== this.length) {
          this.length = length;
          this.emit("durationchange");
        }
        if (time !== null) {
          this.time = time;
          this.emit("timeupdate");
        }
        break;
      }
      case "play":
      case "pause":
      case "ended":
        this.state(message.event);
        break;
      case "bufferstart":
        this.emit("waiting");
        break;
      case "volumechange": {
        const volume = num(data?.volume);
        if (volume !== null && (volume === 0) !== this.silent) {
          this.silent = volume === 0;
          this.emit("volumechange");
        }
        break;
      }
      case "playbackratechange": {
        const rate = num(data?.playbackRate);
        if (rate) {
          this.rate = rate;
          this.emit("ratechange");
        }
        break;
      }
      case "error":
        // A video whose owner turned speed off refuses it: back to 1×.
        if (data?.method === "setPlaybackRate" && this.rate !== 1) {
          this.rate = 1;
          this.emit("ratechange");
        }
        break;
    }
  }
}
