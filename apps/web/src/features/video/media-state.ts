/*
 * A player's state as it reports it (PRD 132), from anything that reads
 * like a media element (a <video>, or EmbedMedia for YouTube and Vimeo):
 * the site's player controls draw it, and the inline insights and Admin →
 * Analytics → Videos draw the playhead on their curves.
 */
import { useEffect, useState } from "react";
import type { LessonMediaLike } from "../site/kit/lesson-media";

export type MediaState = {
  time: number;
  /** NaN until the media knows it. */
  length: number;
  paused: boolean;
  muted: boolean;
  /** It has played at least once. */
  begun: boolean;
  /** Playing, but stalled for data. */
  waiting: boolean;
};

const keys = [
  "time",
  "length",
  "paused",
  "muted",
  "begun",
  "waiting",
] as const satisfies readonly (keyof MediaState)[];

/** Read from the media on each of its events; unchanged reads don't render. */
export function useMediaState(media: LessonMediaLike | null) {
  const [state, setState] = useState<MediaState>({
    time: 0,
    length: Number.NaN,
    paused: true,
    muted: false,
    begun: false,
    waiting: false,
  });
  useEffect(() => {
    if (!media) return;
    const read = (begun?: boolean, waiting?: boolean) =>
      setState((before) => {
        const next: MediaState = {
          time: media.currentTime,
          length: media.duration,
          paused: media.paused,
          muted: media.muted,
          begun: begun ?? before.begun,
          waiting: waiting ?? (media.paused ? false : before.waiting),
        };
        return keys.every((key) => Object.is(next[key], before[key]))
          ? before
          : next;
      });
    const plain = () => read();
    const played = () => read(true, false);
    const moving = () => read(undefined, false);
    const stalled = () => read(undefined, true);
    const kinds: [string, () => void][] = [
      ["timeupdate", moving],
      ["durationchange", plain],
      ["loadedmetadata", plain],
      ["play", played],
      ["playing", moving],
      ["pause", plain],
      ["ended", plain],
      ["volumechange", plain],
      ["waiting", stalled],
      ["seeked", plain],
    ];
    for (const [kind, listener] of kinds)
      media.addEventListener(kind, listener);
    read(!media.paused || undefined);
    return () => {
      for (const [kind, listener] of kinds)
        media.removeEventListener(kind, listener);
    };
  }, [media]);
  return state;
}

/** The media's length once it knows it, else `fallback` (the stored one). */
export const lengthOr = (length: number, fallback: number | null) =>
  Number.isFinite(length) && length > 0 ? length : (fallback ?? 0);

/** Plays from a second, loading an embedded player first when it must. */
export function playFrom(media: LessonMediaLike | null, seconds: number) {
  if (!media) return;
  media.currentTime = seconds;
  if (media.paused) void media.play();
}
