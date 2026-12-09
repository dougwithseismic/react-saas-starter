/*
 * The lesson player (player.tsx), loaded only for a course's lesson: the
 * site's loader starts it with the lesson's page, so the page draws it at
 * once, and every other page goes without its code.
 */
import { lazyRouteComponent } from "@tanstack/react-router";

export const LessonPlayer = lazyRouteComponent(
  () => import("./player"),
  "LessonPlayer",
);
