/*
 * The inline insights (PRD 132): the page provides the panel only for an
 * admin who isn't editing, loaded lazily so visitors never download it. A
 * Video block that has it gets a Stats switch on the video, which shows the
 * panel under the player, and its timeline draws every marker and the
 * most-replayed curve.
 */
import type { VideoKey } from "@repo/contracts";
import { type ComponentType, createContext, type RefObject } from "react";
import type { LessonMediaLike } from "../site/kit/lesson-media";

export type VideoInsightsProps = {
  /** The panel's element id, which the switch on the video controls. */
  id: string;
  video: VideoKey;
  title: string;
  /** The player, once it's there, for "add a marker here" and the live feed. */
  media: LessonMediaLike | null;
  /** The block's box, scrolled back into view when a time is played. */
  box: RefObject<HTMLElement | null>;
  /** Hides the panel, as the switch on the video does. */
  onClose: () => void;
};

export const VideoInsightsContext =
  createContext<ComponentType<VideoInsightsProps> | null>(null);
