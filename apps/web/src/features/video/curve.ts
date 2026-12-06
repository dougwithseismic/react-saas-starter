/*
 * Drawing a video's curves (PRD 132): the player's most-replayed strip,
 * and the retention, replay and skip curves the inline insights and Admin
 * → Analytics → Videos draw (each in its own styles) from the same detail.
 */
import {
  normaliseCurve,
  type VideoDetail,
  videoAnalyticsLimits,
} from "@repo/contracts";
import { useMemo } from "react";

/**
 * The rewatch rate drawn at the top of a most-replayed curve: a video that
 * under a tenth of views went back to draws below it, so a little
 * rewatching doesn't look like a lot (`normaliseCurve`'s floor).
 */
export const replayFloor = 0.1;

/**
 * A curve of values from 0 to 1 as an SVG area path across `width` by
 * `height` (y grows down), smoothed so a hundred points read as a hill
 * rather than a staircase: the shape YouTube's most-replayed graph has.
 */
export function areaPath(values: readonly number[], width = 100, height = 24) {
  if (!values.length) return "";
  const step = width / values.length;
  const points = values.map((value, index) => {
    const y = height - Math.max(0, Math.min(1, value)) * height;
    return [index * step + step / 2, y] as const;
  });
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return "";
  let path = `M0 ${height} L0 ${first[1].toFixed(2)} L${first[0].toFixed(2)} ${first[1].toFixed(2)}`;
  for (let index = 1; index < points.length; index++) {
    const previous = points[index - 1];
    const point = points[index];
    if (!previous || !point) continue;
    const middle = (previous[0] + point[0]) / 2;
    path += ` C${middle.toFixed(2)} ${previous[1].toFixed(2)} ${middle.toFixed(2)} ${point[1].toFixed(2)} ${point[0].toFixed(2)} ${point[1].toFixed(2)}`;
  }
  path += ` L${width} ${last[1].toFixed(2)} L${width} ${height} Z`;
  return path;
}

/** The same curve as a line (no fill), for retention. */
export function linePath(values: readonly number[], width = 100, height = 24) {
  if (!values.length) return "";
  const step = values.length > 1 ? width / (values.length - 1) : width;
  return values
    .map((value, index) => {
      const y = height - Math.max(0, Math.min(1, value)) * height;
      return `${index ? "L" : "M"}${(index * step).toFixed(2)} ${y.toFixed(2)}`;
    })
    .join(" ");
}

/** The three curves as paths across a 100 by 100 box, made once per detail. */
export function useCurvePaths(detail: VideoDetail) {
  return useMemo(
    () => ({
      replays: areaPath(normaliseCurve(detail.replays, replayFloor), 100, 100),
      skipped: areaPath(detail.skipped, 100, 100),
      retention: linePath(detail.retention, 100, 100),
    }),
    [detail],
  );
}

/** Where the pointer is across the element it's over, 0 to 1. */
export function pointerShare(event: {
  clientX: number;
  currentTarget: Element;
}) {
  const box = event.currentTarget.getBoundingClientRect();
  if (!box.width) return 0;
  return Math.max(0, Math.min(1, (event.clientX - box.left) / box.width));
}

/** A second's place along `length` seconds, as a CSS percent. */
export const timeShare = (seconds: number, length: number) =>
  length > 0
    ? `${Math.max(0, Math.min(100, (seconds / length) * 100))}%`
    : "0%";

/** The hundredth a share of the video (0 to 1) falls in. */
export const sliceAt = (share: number) =>
  Math.min(
    videoAnalyticsLimits.buckets - 1,
    Math.floor(share * videoAnalyticsLimits.buckets),
  );

/** A milestone's name: its percent, or "Done" for finishing. */
export const milestoneLabel = (percent: number) =>
  percent >= videoAnalyticsLimits.completedAt ? "Done" : `${percent}%`;

/**
 * What the curves say in words: the biggest drop-off, the most-replayed
 * stretch, and the most views that skipped any part of the opening (the
 * first tenth), when that's at least 5% of them.
 */
export function notesOf(detail: VideoDetail) {
  const opening = Math.max(0, ...detail.skipped.slice(0, 10));
  return {
    drop: detail.drops[0] ?? null,
    peak: detail.peak,
    opening: detail.summary.views && opening >= 0.05 ? opening : null,
  };
}
