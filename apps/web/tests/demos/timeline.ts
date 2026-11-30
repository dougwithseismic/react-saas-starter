/*
 * A clip's timeline (PRD 89), from what the recorder saw in real time: the
 * frames the browser painted, the stretches spent off camera (a page
 * loading, a wait for the server) and the caption and poster marks. Time
 * off camera is cut, and any still stretch longer than `maxIdle` is
 * shortened to it, so a clip never sits on a frame where nothing happens.
 * Pure, so the cut is the same every time for the same input.
 */
import { formatVtt, type VttCue } from "@repo/contracts";

export type Recording = {
  /** When recording started and stopped, in ms. */
  start: number;
  end: number;
  /** When each kept frame was painted, ascending. */
  frames: number[];
  /** Stretches off camera, [from, to), not overlapping. */
  pauses: [from: number, to: number][];
  /** The longest a still frame is held. */
  maxIdle: number;
};

/** Real time to the clip's time, in ms from its start. */
export function clipClock({ start, end, frames, pauses, maxIdle }: Recording) {
  const offCamera = (at: number) =>
    pauses.reduce(
      (total, [from, to]) =>
        total + Math.max(0, Math.min(at, to) - Math.max(from, start)),
      0,
    );
  const onCamera = (at: number) =>
    Math.max(0, Math.min(at, end) - start - offCamera(at));
  // The still stretches between frames (and after the last), on camera.
  const points = [...frames.map(onCamera), onCamera(end)];
  const stills: [from: number, to: number][] = [];
  for (let index = 1; index < points.length; index++) {
    const from = points[index - 1] as number;
    const to = points[index] as number;
    if (to - from > maxIdle) stills.push([from, to]);
  }
  return (at: number) => {
    const time = onCamera(at);
    const cut = stills.reduce(
      (total, [from, to]) =>
        total +
        Math.min(Math.max(0, time - from - maxIdle), to - from - maxIdle),
      0,
    );
    return time - cut;
  };
}

/**
 * Each frame's time on screen, in seconds, for ffmpeg's concat list; the
 * last runs to the end. Frames that would show for no time are dropped.
 */
export function frameDurations(recording: Recording) {
  const clock = clipClock(recording);
  const times = recording.frames.map(clock);
  const duration = clock(recording.end);
  const shown: { index: number; seconds: number }[] = [];
  times.forEach((time, index) => {
    const next = times[index + 1] ?? duration;
    if (next - time > 0) shown.push({ index, seconds: (next - time) / 1000 });
  });
  return { shown, duration: duration / 1000 };
}

/**
 * The captions as WebVTT: each from its mark to the next (or the end), and
 * at least `least` seconds unless the clip ends first.
 */
export function captionsVtt(
  marks: { at: number; text: string }[],
  recording: Recording,
  least = 1.2,
) {
  const clock = clipClock(recording);
  const duration = clock(recording.end) / 1000;
  const times = marks
    .map((mark) => ({ start: clock(mark.at) / 1000, text: mark.text.trim() }))
    .filter((mark) => mark.text)
    .sort((a, b) => a.start - b.start);
  const cues: VttCue[] = times.map((mark, index) => {
    const next = times[index + 1]?.start ?? duration;
    const end = Math.min(duration, Math.max(next, mark.start + least));
    return { start: round(mark.start), end: round(end), text: mark.text };
  });
  return formatVtt(cues.filter((cue) => cue.end > cue.start));
}

const round = (seconds: number) => Math.round(seconds * 1000) / 1000;
