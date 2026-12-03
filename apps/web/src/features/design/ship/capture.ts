/*
 * A review board's screenshots (PRD 112, part A). Each side of a change is
 * drawn in compare's frame (PRD 110) at a laptop's, a tablet's and a
 * phone's width in turn, in a visible box so the browser lays it out and
 * paints it, and the frame sends back an image of what it drew. Only a
 * frame on this origin, answering for what it was asked, is listened to.
 * A side that doesn't draw, or a width that doesn't answer in time, is
 * left out; the board then draws that side live instead.
 */
import {
  type ReviewBoard,
  type ShipFrame,
  type ShipSide,
  type ShipWidth,
  shipFrames,
  shipLimits,
  shipSides,
  shipWidths,
} from "@repo/contracts";
import type { QueryClient } from "@tanstack/react-query";
import { sessionFromParent } from "../../../lib/frame-session";
import {
  type CompareCapturedMessage,
  type CompareCaptureMessage,
  type CompareFrameMessage,
  compareFrameSrc,
  isCompareMessage,
} from "../compare/search";
import { type ReviewShotUpload, uploadReviewShots } from "./queries";

/** Widest first: the frame draws once, then narrows. */
const widths: readonly ShipWidth[] = [...shipWidths].reverse();
const frameHeight = 900;
const drawWait = 20_000;
const captureWait = 15_000;
// After a width changes: room for the page to reflow and images to load.
const settle = 500;

const sideLabels: Record<ShipSide, string> = { before: "live", after: "draft" };

/** Where compare's frame draws a change's side, settled (no motion). */
export function shipFrameSrc(frame: ShipFrame) {
  return compareFrameSrc({
    ...("page" in frame
      ? { page: frame.page, side: frame.side }
      : { component: frame.component, live: frame.live }),
    still: true,
  });
}

/** The first message from `target` that `pick` takes, or null in time. */
function answer<T>(
  target: () => Window | null,
  pick: (data: unknown) => T | undefined,
  wait: number,
  signal: AbortSignal,
): Promise<T | null> {
  return new Promise((resolve) => {
    const done = (value: T | null) => {
      window.removeEventListener("message", onMessage);
      signal.removeEventListener("abort", onAbort);
      clearTimeout(timer);
      resolve(value);
    };
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (!target() || event.source !== target()) return;
      const value = pick(event.data);
      if (value !== undefined) done(value);
    };
    const onAbort = () => done(null);
    const timer = setTimeout(() => done(null), wait);
    window.addEventListener("message", onMessage);
    signal.addEventListener("abort", onAbort);
  });
}

const pause = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));
const nextFrame = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/** One side of a change, drawn at each width in `host`. */
async function shootSide(
  host: HTMLElement,
  frame: ShipFrame,
  side: ShipSide,
  signal: AbortSignal,
): Promise<ReviewShotUpload[]> {
  const iframe = document.createElement("iframe");
  iframe.setAttribute(sessionFromParent, "");
  iframe.setAttribute("aria-hidden", "true");
  iframe.tabIndex = -1;
  iframe.title = `Screenshot of the ${sideLabels[side]} side`;
  Object.assign(iframe.style, {
    position: "absolute",
    top: "0",
    left: "0",
    height: `${frameHeight}px`,
    border: "0",
    background: "white",
    transformOrigin: "top left",
    pointerEvents: "none",
  });
  // Scaled to the box's width; the box shows the top of it.
  const size = (width: number) => {
    iframe.style.width = `${width}px`;
    iframe.style.transform = `scale(${Math.min(1, host.clientWidth / width)})`;
  };
  const target = () => iframe.contentWindow;
  const shots: ReviewShotUpload[] = [];
  try {
    size(widths[0] ?? 1280);
    const drawn = answer(
      target,
      (data) =>
        isCompareMessage<CompareFrameMessage>(data) &&
        (data.type === "ready" || data.type === "error")
          ? data.type
          : undefined,
      drawWait,
      signal,
    );
    iframe.src = shipFrameSrc(frame);
    host.append(iframe);
    if ((await drawn) !== "ready") return shots;
    for (const [index, width] of widths.entries()) {
      if (signal.aborted) break;
      if (index > 0) size(width);
      await nextFrame();
      await nextFrame();
      await pause(settle);
      const id = `${side}-${width}-${Math.random().toString(36).slice(2, 10)}`;
      const image = answer(
        target,
        (data) =>
          isCompareMessage<CompareCapturedMessage>(data) &&
          data.type === "captured" &&
          data.id === id
            ? data.image
            : undefined,
        captureWait,
        signal,
      );
      target()?.postMessage(
        {
          source: "compare",
          type: "capture",
          id,
        } satisfies CompareCaptureMessage,
        window.location.origin,
      );
      const blob = await image;
      if (
        blob instanceof Blob &&
        blob.size > 0 &&
        blob.size <= shipLimits.shotBytes
      )
        shots.push({ side, width, image: blob });
    }
    return shots;
  } finally {
    iframe.remove();
  }
}

export type ShotProgress = {
  /** Sides drawn so far, of all there are to draw. */
  done: number;
  total: number;
  /** What's being drawn now. */
  label: string;
};

/**
 * Screenshots of the board's changes (each one `pick` takes), every side
 * at every width, kept change by change for the version the board is at.
 * Says which changes got none.
 */
export async function shootBoard(
  queryClient: QueryClient,
  board: ReviewBoard,
  host: HTMLElement,
  pick: (change: ReviewBoard["changes"][number]) => boolean,
  signal: AbortSignal,
  onProgress: (progress: ShotProgress) => void,
): Promise<{ kept: number; missed: string[] }> {
  const jobs = board.changes.flatMap((change, index) => {
    if (!pick(change)) return [];
    const frames = shipFrames(change);
    const sides = shipSides.filter((side) => frames[side] !== null);
    return sides.length ? [{ change, index, frames, sides }] : [];
  });
  const total = jobs.reduce((sum, job) => sum + job.sides.length, 0);
  let done = 0;
  let kept = 0;
  const missed: string[] = [];
  for (const job of jobs) {
    const shots: ReviewShotUpload[] = [];
    for (const side of job.sides) {
      if (signal.aborted) return { kept, missed };
      onProgress({
        done,
        total,
        label: `${job.change.label}, ${sideLabels[side]}`,
      });
      const frame = job.frames[side];
      if (frame) shots.push(...(await shootSide(host, frame, side, signal)));
      done += 1;
    }
    if (signal.aborted) return { kept, missed };
    if (!shots.length) {
      missed.push(job.change.label);
      continue;
    }
    await uploadReviewShots(
      queryClient,
      board.id,
      job.index,
      board.version,
      shots,
    );
    kept += shots.length;
  }
  onProgress({ done, total, label: "" });
  return { kept, missed };
}

/** How many screenshots a change can have: three widths a side drawn. */
export function shotsWanted(change: ReviewBoard["changes"][number]) {
  const frames = shipFrames(change);
  return (
    shipSides.filter((side) => frames[side] !== null).length * widths.length
  );
}
