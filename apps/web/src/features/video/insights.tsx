/*
 * A video's insights, under it on a live page, for admins only (PRD 132):
 * page.tsx provides this component through VideoInsightsContext when the
 * visitor is an admin, and loads it on demand, so visitors never fetch it.
 * It shows when the admin turns on the Stats switch on the video
 * (primitives/embeds.tsx).
 *
 * It counts this page's views of the video, or every page's when the admin
 * switches to all pages (the switch shows once it has played elsewhere).
 * The head is one line of numbers for the last 30 days: views, viewers,
 * average time watched, completion and skip rate. Under it:
 *
 * - where they watch: audience retention (the share of views that saw each
 *   hundredth), the most-replayed curve and the parts skipped over, with
 *   the markers and the playhead; a click plays from there;
 * - how far they get: the share of views past 25, 50, 75 and 90% and
 *   completing, and in words where most views stop, the most-replayed
 *   part and how many skip part of the opening;
 * - this tab's events as they happen (an admin's own plays are never
 *   counted, so the feed is where to see the tracker work);
 * - the markers, to add at the playhead, rename, show to visitors or not,
 *   and delete.
 *
 * Its styles are in player.css, loaded with the player: the server-rendered
 * page links every stylesheet a site route can load anyway (the style
 * guard), so a stylesheet of its own would save visitors nothing.
 */
import {
  type VideoDetail,
  type VideoEvent,
  type VideoMarker,
  videoAnalyticsLimits,
  videoClock,
  videoMarkerSchema,
} from "@repo/contracts";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Eye, EyeOff, Trash2, X } from "lucide-react";
import { type FormEvent, useEffect, useId, useState } from "react";
import { post, problemOf, remove } from "../../lib/api";
import { count, percent } from "../experiments/queries";
import { readClock } from "./clock";
import type { VideoInsightsProps } from "./context";
import {
  milestoneLabel,
  notesOf,
  pointerShare,
  sliceAt,
  timeShare,
  useCurvePaths,
} from "./curve";
import { lengthOr, playFrom, useMediaState } from "./media-state";
import {
  adminVideoOptions,
  adminVideosKey,
  videoTimelineOptions,
} from "./queries";
import { videoEventName } from "./track";

/** A share as a whole percent, as the panel's chips read. */
const whole = (share: number) => percent(share, 0);

const days = 30;
const feedSize = 40;

/** This tab's events for one video, newest first. */
type Heard = VideoEvent & { n: number };
let heardCount = 0;

function useFeed(video: string) {
  const [events, setEvents] = useState<Heard[]>([]);
  useEffect(() => {
    const hear = (event: Event) => {
      const detail = (event as CustomEvent<VideoEvent>).detail;
      if (detail.video !== video) return;
      const heard = { ...detail, n: ++heardCount };
      setEvents((list) => [heard, ...list].slice(0, feedSize));
    };
    window.addEventListener(videoEventName, hear);
    return () => window.removeEventListener(videoEventName, hear);
  }, [video]);
  return events;
}

const eventWords = (event: VideoEvent) => {
  switch (event.type) {
    case "video.seek":
      return `seek ${videoClock(event.from ?? 0)} → ${videoClock(event.to ?? 0)}`;
    case "video.progress":
      return `progress ${event.milestone}%`;
    default:
      return event.type.slice("video.".length);
  }
};

function Chart({
  detail,
  length,
  time,
  onSeek,
}: {
  detail: VideoDetail;
  length: number;
  time: number;
  onSeek: (seconds: number) => void;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const paths = useCurvePaths(detail);
  const slice = hover === null ? null : sliceAt(hover);
  return (
    <>
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: a click on the chart is a pointer shortcut; the times in the notes and markers are buttons, and the player's timeline takes keys */}
      <div
        className="lp-insights-chart"
        role="img"
        aria-label={`Retention, replays and skips across ${videoClock(length)}. Click to play from a point.`}
        onPointerMove={(event) => setHover(pointerShare(event))}
        onPointerLeave={() => setHover(null)}
        onClick={(event) => onSeek(pointerShare(event) * length)}
      >
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <path className="lp-insights-replays" d={paths.replays} />
          <path className="lp-insights-skipped" d={paths.skipped} />
          <path className="lp-insights-retention" d={paths.retention} />
        </svg>
        {detail.markers.map((marker) => (
          <div
            key={marker.id}
            className="lp-insights-mark"
            data-private={!marker.public || undefined}
            style={{ left: timeShare(marker.at, length) }}
          >
            <span>{marker.label}</span>
          </div>
        ))}
        {time > 0 && (
          <div
            className="lp-insights-now"
            style={{ left: timeShare(time, length) }}
          />
        )}
        {slice !== null && hover !== null && (
          <div
            className="lp-insights-tip"
            style={{ left: `${Math.max(12, Math.min(88, hover * 100))}%` }}
          >
            {videoClock(hover * length)} · {whole(detail.retention[slice] ?? 0)}{" "}
            still watching · {whole(detail.replays[slice] ?? 0)} rewatched ·{" "}
            {whole(detail.skipped[slice] ?? 0)} skipped
          </div>
        )}
      </div>
      <div className="lp-insights-axis" aria-hidden>
        <span>0:00</span>
        <span>{videoClock(length / 2)}</span>
        <span>{videoClock(length)}</span>
      </div>
    </>
  );
}

function Funnel({ detail }: { detail: VideoDetail }) {
  return (
    <div className="lp-insights-funnel">
      {detail.milestones.map((step) => (
        <div key={step.percent} className="lp-insights-step">
          <span>{milestoneLabel(step.percent)}</span>
          <span className="lp-insights-bar">
            <i style={{ width: whole(step.share) }} />
          </span>
          <span>{whole(step.share)}</span>
        </div>
      ))}
    </div>
  );
}

function Notes({
  detail,
  onSeek,
}: {
  detail: VideoDetail;
  onSeek: (seconds: number) => void;
}) {
  const { drop, peak, opening } = notesOf(detail);
  if (!drop && !peak && opening === null) return null;
  const at = (seconds: number) => (
    <button
      type="button"
      className="lp-insights-link"
      onClick={() => onSeek(seconds)}
    >
      {videoClock(seconds)}
    </button>
  );
  return (
    <ul className="lp-insights-notes">
      {drop && (
        <li>
          The biggest drop-off is at {at(drop.at)}: {whole(drop.fall)} of views
          end around there.
        </li>
      )}
      {peak && (
        <li>
          Most replayed: {at(peak.from)}–{videoClock(peak.to)}.
        </li>
      )}
      {opening !== null && (
        <li>{whole(opening)} of views skip part of the opening.</li>
      )}
    </ul>
  );
}

function Feed({ events }: { events: Heard[] }) {
  if (!events.length)
    return (
      <p className="lp-insights-empty">
        Play the video: its events show here as they happen.
      </p>
    );
  return (
    <ol className="lp-insights-feed" aria-live="polite">
      {events.map((event) => (
        <li key={event.n}>
          <span>{eventWords(event)}</span>
          <span>
            {videoClock(event.position)} · {event.percentWatched}%
          </span>
        </li>
      ))}
    </ol>
  );
}

function Markers({
  video,
  markers,
  time,
  onSeek,
}: {
  video: VideoInsightsProps["video"];
  markers: VideoMarker[];
  time: number;
  onSeek: (seconds: number) => void;
}) {
  const client = useQueryClient();
  const id = useId();
  const [at, setAt] = useState("");
  const [label, setLabel] = useState("");
  const [visible, setVisible] = useState(false);
  const refresh = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: adminVideosKey(video) }),
      client.invalidateQueries({
        queryKey: videoTimelineOptions(video).queryKey,
      }),
    ]);
  const add = useMutation({
    mutationFn: (body: { at: number; label: string; public: boolean }) =>
      post(
        `/api/admin/videos/${encodeURIComponent(video)}/markers`,
        videoMarkerSchema,
        body,
      ),
    onSuccess: () => {
      setLabel("");
      setAt("");
      return refresh();
    },
  });
  const change = useMutation({
    mutationFn: (marker: { id: string; public: boolean }) =>
      post(
        `/api/admin/videos/markers/${encodeURIComponent(marker.id)}`,
        videoMarkerSchema,
        { public: marker.public },
        "PATCH",
      ),
    onSuccess: refresh,
  });
  const drop = useMutation({
    mutationFn: (marker: string) =>
      remove(`/api/admin/videos/markers/${encodeURIComponent(marker)}`),
    onSuccess: refresh,
  });
  const typed = at.trim() ? readClock(at) : time;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (typed === null || !label.trim()) return;
    add.mutate({ at: typed, label: label.trim(), public: visible });
  };
  const error = add.error ?? change.error ?? drop.error;
  const sorted = [...markers].sort((a, b) => a.at - b.at);
  return (
    <>
      {sorted.length ? (
        <ul className="lp-insights-markers">
          {sorted.map((marker) => (
            <li key={marker.id}>
              <button
                type="button"
                className="lp-insights-link"
                onClick={() => onSeek(marker.at)}
                aria-label={`Play from ${videoClock(marker.at)}`}
              >
                {videoClock(marker.at)}
              </button>
              <span title={marker.label}>{marker.label}</span>
              <button
                type="button"
                className="lp-insights-icon"
                aria-pressed={marker.public}
                aria-label={
                  marker.public
                    ? `Hide “${marker.label}” from visitors`
                    : `Show “${marker.label}” to visitors`
                }
                title={marker.public ? "Visitors see it" : "Admins only"}
                disabled={change.isPending}
                onClick={() =>
                  change.mutate({ id: marker.id, public: !marker.public })
                }
              >
                {marker.public ? <Eye aria-hidden /> : <EyeOff aria-hidden />}
              </button>
              <button
                type="button"
                className="lp-insights-icon"
                aria-label={`Delete “${marker.label}”`}
                disabled={drop.isPending}
                onClick={() => drop.mutate(marker.id)}
              >
                <Trash2 aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="lp-insights-empty">
          No markers yet. They show as ticks on the timeline.
        </p>
      )}
      <form className="lp-insights-form" onSubmit={submit}>
        <label className="sr-only" htmlFor={`${id}-at`}>
          At
        </label>
        <input
          id={`${id}-at`}
          className="lp-insights-input"
          data-time
          inputMode="numeric"
          placeholder={videoClock(time)}
          value={at}
          onChange={(event) => setAt(event.target.value)}
          aria-invalid={typed === null || undefined}
        />
        <label className="sr-only" htmlFor={`${id}-label`}>
          Label
        </label>
        <input
          id={`${id}-label`}
          className="lp-insights-input"
          placeholder="What happens here"
          maxLength={videoAnalyticsLimits.label}
          value={label}
          onChange={(event) => setLabel(event.target.value)}
        />
        <label className="lp-insights-check">
          <input
            type="checkbox"
            checked={visible}
            onChange={(event) => setVisible(event.target.checked)}
          />
          Visitors see it
        </label>
        <button
          type="submit"
          className="lp-insights-button"
          disabled={add.isPending || typed === null || !label.trim()}
        >
          Add marker
        </button>
      </form>
      {error ? (
        <p className="lp-insights-error" role="alert">
          {problemOf(error)}
        </p>
      ) : null}
    </>
  );
}

export default function VideoInsights({
  id,
  video,
  title,
  media,
  box,
  onClose,
}: VideoInsightsProps) {
  // This page's views by default; every page's on request.
  const [here] = useState(() => window.location.pathname);
  const [everywhere, setEverywhere] = useState(false);
  const query = useQuery({
    ...adminVideoOptions(video, days, everywhere ? null : here),
    placeholderData: keepPreviousData,
  });
  const playhead = useMediaState(media);
  const events = useFeed(video);
  const detail = query.data;
  const summary = detail?.summary;
  const elsewhere = detail?.pages.some((page) => page.path !== here) ?? false;
  const length = lengthOr(playhead.length, summary?.duration ?? null);
  const seek = (seconds: number) => {
    playFrom(media, seconds);
    box.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  };
  return (
    <section
      id={id}
      className="lp-insights"
      aria-label={`Stats: ${title}`}
      aria-busy={query.isPlaceholderData || undefined}
    >
      <div className="lp-insights-head">
        <span className="lp-insights-badge">Video stats</span>
        {query.isError ? (
          <span className="lp-insights-chip">Couldn't load the numbers</span>
        ) : !summary ? (
          <span className="lp-insights-chip">Loading…</span>
        ) : !summary.views ? (
          <span className="lp-insights-chip">
            No plays {everywhere ? "" : "on this page "}in the last {days} days
            yet
          </span>
        ) : (
          <>
            <span className="lp-insights-chip">
              <b>{count(summary.views)}</b> views
            </span>
            <span className="lp-insights-chip">
              <b>{count(summary.viewers)}</b> viewers
            </span>
            <span className="lp-insights-chip">
              <b>{videoClock(summary.averageWatched)}</b> watched (
              {whole(summary.averageDepth)} deep)
            </span>
            <span className="lp-insights-chip">
              <b>{whole(summary.completion)}</b> finish
            </span>
            <span className="lp-insights-chip">
              <b>{whole(summary.skipRate)}</b> skip ahead
            </span>
          </>
        )}
        <span className="lp-insights-tools">
          {(elsewhere || everywhere) && (
            <fieldset className="lp-insights-scope" aria-label="Whose views">
              <button
                type="button"
                aria-pressed={!everywhere}
                onClick={() => setEverywhere(false)}
              >
                This page
              </button>
              <button
                type="button"
                aria-pressed={everywhere}
                onClick={() => setEverywhere(true)}
              >
                All pages
              </button>
            </fieldset>
          )}
          <button
            type="button"
            className="lp-insights-close"
            aria-label="Hide video stats"
            title="Hide video stats"
            onClick={onClose}
          >
            <X size={16} aria-hidden />
          </button>
        </span>
      </div>
      <div className="lp-insights-body">
        {detail && (
          <div className="lp-insights-grid">
            <div className="lp-insights-card">
              <h4>
                Where they watch
                <span className="lp-insights-legend">
                  <span data-series="retention">Still watching</span>
                  <span data-series="replays">Replayed</span>
                  <span data-series="skipped">Skipped</span>
                </span>
              </h4>
              {(summary?.views ?? 0) > 0 && length > 0 ? (
                <Chart
                  detail={detail}
                  length={length}
                  time={playhead.time}
                  onSeek={seek}
                />
              ) : (
                <p className="lp-insights-empty">
                  The curves draw once visitors play it. Your own plays aren't
                  counted.
                </p>
              )}
            </div>
            <div className="lp-insights-card">
              <h4>How far they get</h4>
              <Funnel detail={detail} />
              <Notes detail={detail} onSeek={seek} />
            </div>
          </div>
        )}
        <div className="lp-insights-grid">
          <div className="lp-insights-card">
            <h4>Live, this tab</h4>
            <Feed events={events} />
          </div>
          <div className="lp-insights-card">
            <h4>Markers</h4>
            {detail ? (
              <Markers
                video={video}
                markers={detail.markers}
                time={playhead.time}
                onSeek={seek}
              />
            ) : (
              <p className="lp-insights-empty">Loading…</p>
            )}
          </div>
        </div>
        <div className="lp-insights-foot">
          <span>
            Last {days} days {everywhere ? "on every page" : "on this page"},
            visitors only: admins' plays aren't counted. Markers show wherever
            the video plays.
          </span>
          <Link
            to="/admin/analytics"
            search={{
              view: "videos",
              video,
              videoPage: everywhere ? undefined : here,
            }}
          >
            All videos in Analytics
          </Link>
        </div>
      </div>
    </section>
  );
}
