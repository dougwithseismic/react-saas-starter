/*
 * What every measured player shares (PRD 132): the Video block on a site
 * page and a ::video line in a doc, an answer or an article alike.
 *
 * - `useMeasuredVideo` starts the tracker on the player once it's there, and
 *   for an admin draws the Stats switch on the video and the insights it
 *   turns on.
 * - `VideoInsightsFor` gives the insights to what it wraps, loaded only when
 *   it's on (a hydrated admin who isn't editing), so visitors never
 *   download them.
 */
import type { VideoKey } from "@repo/contracts";
import { ChartNoAxesColumn } from "lucide-react";
import {
  lazy,
  type ReactNode,
  type RefObject,
  Suspense,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import type { LessonMediaLike } from "../site/kit/lesson-media";
import { VideoInsightsContext } from "./context";
import { trackMedia } from "./track";

const VideoInsights = lazy(() => import("./insights"));

export function VideoInsightsFor({
  on,
  children,
}: {
  on: boolean;
  children: ReactNode;
}) {
  return (
    <VideoInsightsContext.Provider value={on ? VideoInsights : null}>
      {children}
    </VideoInsightsContext.Provider>
  );
}

export function useMeasuredVideo({
  video,
  title,
  media,
  box,
  measured,
}: {
  video: VideoKey | null;
  /** What the video is called, if anything names it. */
  title: string;
  /** The player, once it's there. */
  media: LessonMediaLike | null;
  /** The video's box, which the insights scroll back to. */
  box: RefObject<HTMLElement | null>;
  /** On a live page, and not a muted clip. */
  measured: boolean;
}) {
  useEffect(() => {
    if (!media || !video || !measured) return;
    return trackMedia(media, { video, title: title || undefined });
  }, [media, video, measured, title]);
  const Insights = useContext(VideoInsightsContext);
  // An admin's stats are off until the switch on the video turns them on.
  const [stats, setStats] = useState(false);
  const statsId = useId();
  const statsButton = useRef<HTMLButtonElement | null>(null);
  if (!Insights || !video || !measured)
    return { statsSwitch: null, insights: null };
  const statsSwitch = (
    <button
      ref={statsButton}
      type="button"
      className="lp-video-stats"
      aria-pressed={stats}
      aria-controls={stats ? statsId : undefined}
      title={stats ? "Hide this video's stats" : "Show this video's stats"}
      onClick={() => setStats((on) => !on)}
    >
      <ChartNoAxesColumn aria-hidden="true" size={14} strokeWidth={2.25} />
      Stats
    </button>
  );
  const insights = stats ? (
    <Suspense fallback={null}>
      <Insights
        id={statsId}
        video={video}
        title={title || "Video"}
        media={media}
        box={box}
        onClose={() => {
          setStats(false);
          statsButton.current?.focus();
        }}
      />
    </Suspense>
  ) : null;
  return { statsSwitch, insights };
}
