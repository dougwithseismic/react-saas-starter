/*
 * Records a page (PRD 89) with Chrome's screencast: every frame it paints,
 * at the device's pixels (1440×900 at 2×), with its paint time. Off-camera
 * stretches (`offCamera`) are dropped, except the last frame painted in one,
 * which shows from when the camera's back. Then ffmpeg makes the clip from
 * the frames on the timeline (timeline.ts): 1080 lines high, H.264 MP4 with
 * +faststart and VP9 WebM, a JPEG poster and the WebVTT captions. Nothing is
 * burned in.
 */
import { execFile } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import type { CDPSession, Page } from "@playwright/test";
import {
  captionsVtt,
  clipClock,
  frameDurations,
  type Recording,
} from "./timeline";

const run = promisify(execFile);

/** 1440×900 at 2× is 2880×1800; the clip is 1080 lines high. */
export const clipSize = { width: 1728, height: 1080 };

export class Recorder {
  private cdp: CDPSession | null = null;
  private frames: { at: number; file: string }[] = [];
  private pauses: [number, number][] = [];
  private pausedAt: number | null = null;
  /** The last frame painted off camera, shown from the moment it's back. */
  private held: Buffer | null = null;
  private writes: Promise<void>[] = [];
  private captions: { at: number; text: string }[] = [];
  private posterAt: number | null = null;
  private start = 0;
  private end = 0;
  private count = 0;

  constructor(
    private readonly page: Page,
    private readonly dir: string,
    private readonly maxIdle = 4000,
  ) {}

  async begin() {
    await rm(this.dir, { recursive: true, force: true });
    await mkdir(this.dir, { recursive: true });
    const cdp = await this.page.context().newCDPSession(this.page);
    this.cdp = cdp;
    cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
      void cdp
        .send("Page.screencastFrameAck", { sessionId })
        .catch(() => undefined);
      const bytes = Buffer.from(data, "base64");
      if (this.pausedAt !== null) {
        this.held = bytes;
        return;
      }
      const at = metadata.timestamp ? metadata.timestamp * 1000 : Date.now();
      this.keep(bytes, Math.max(at, this.start));
    });
    this.start = Date.now();
    await cdp.send("Page.startScreencast", {
      format: "jpeg",
      quality: 92,
      everyNthFrame: 1,
    });
  }

  private keep(bytes: Buffer, at: number) {
    const file = join(this.dir, `${String(this.count++).padStart(6, "0")}.jpg`);
    this.frames.push({ at, file });
    this.writes.push(writeFile(file, bytes));
  }

  /** Runs `work` with the camera off: loads and waits don't make the clip. */
  async offCamera<T>(work: () => Promise<T>): Promise<T> {
    if (this.pausedAt !== null) return work();
    this.pausedAt = Date.now();
    try {
      return await work();
    } finally {
      const back = Date.now();
      this.pauses.push([this.pausedAt, back]);
      this.pausedAt = null;
      if (this.held) this.keep(this.held, back);
      this.held = null;
    }
  }

  /** A caption from now until the next. */
  caption(text: string) {
    this.captions.push({ at: Date.now(), text });
  }

  /** The poster is the frame on screen now. */
  poster() {
    this.posterAt = Date.now();
  }

  async stop() {
    this.end = Date.now();
    await this.cdp?.send("Page.stopScreencast").catch(() => undefined);
    await Promise.all(this.writes);
    await this.cdp?.detach().catch(() => undefined);
  }

  private recording(): Recording {
    // Frames arrive in paint order; a held one may land before a late one.
    const frames = [...this.frames].sort((a, b) => a.at - b.at);
    this.frames = frames;
    return {
      start: this.start,
      end: this.end,
      frames: frames.map((frame) => frame.at),
      pauses: this.pauses,
      maxIdle: this.maxIdle,
    };
  }

  /**
   * The clip's files in `out`, named by `files`; returns its length in
   * seconds. The frames are deleted after.
   */
  async encode(
    out: string,
    files: { video: string; webm: string; poster: string; captions: string },
  ) {
    const recording = this.recording();
    if (!this.frames.length) throw new Error("No frames were recorded");
    const { shown, duration } = frameDurations(recording);
    const list = join(this.dir, "frames.ffconcat");
    const lines = ["ffconcat version 1.0"];
    for (const { index, seconds } of shown) {
      lines.push(`file '${this.frames[index]?.file}'`);
      lines.push(`duration ${seconds.toFixed(6)}`);
    }
    // The concat demuxer needs the last file again for its duration to count.
    const last = shown.at(-1);
    if (last) lines.push(`file '${this.frames[last.index]?.file}'`);
    await writeFile(list, `${lines.join("\n")}\n`);

    const scale = `scale=${clipSize.width}:${clipSize.height}:flags=lanczos`;
    const source = ["-f", "concat", "-safe", "0", "-i", list];
    // Cut at the recording's length: newer ffmpeg (9) plays the repeated
    // last file for the last duration again, so the clip ran on that long.
    const common = [
      "-an",
      "-vf",
      `fps=30,${scale},format=yuv420p`,
      "-t",
      duration.toFixed(3),
    ];
    await ffmpeg([
      ...source,
      ...common,
      "-c:v",
      "libx264",
      "-preset",
      "slow",
      "-crf",
      "20",
      "-profile:v",
      "high",
      "-movflags",
      "+faststart",
      join(out, files.video),
    ]);
    await ffmpeg([
      ...source,
      ...common,
      "-c:v",
      "libvpx-vp9",
      "-crf",
      "34",
      "-b:v",
      "0",
      "-row-mt",
      "1",
      "-deadline",
      "good",
      "-cpu-used",
      "3",
      join(out, files.webm),
    ]);

    // The poster: the frame on screen at its mark, else two fifths in.
    const clock = clipClock(recording);
    const target =
      this.posterAt !== null ? clock(this.posterAt) : duration * 400;
    const times = recording.frames.map(clock);
    let pick = 0;
    times.forEach((time, index) => {
      if (time <= target) pick = index;
    });
    await ffmpeg([
      "-i",
      this.frames[pick]?.file ?? "",
      "-vf",
      scale,
      "-q:v",
      "3",
      "-frames:v",
      "1",
      join(out, files.poster),
    ]);
    await writeFile(
      join(out, files.captions),
      captionsVtt(this.captions, recording),
    );
    await rm(this.dir, { recursive: true, force: true });
    return Math.round(duration * 1000) / 1000;
  }
}

async function ffmpeg(args: string[]) {
  try {
    await run("ffmpeg", ["-y", "-loglevel", "error", ...args], {
      maxBuffer: 16 * 1024 * 1024,
    });
  } catch (error) {
    const detail =
      error && typeof error === "object" && "stderr" in error
        ? String(error.stderr).trim()
        : String(error);
    throw new Error(`ffmpeg failed: ${detail}`);
  }
}
