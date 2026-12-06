/*
 * Admin → Analytics → Videos (PRD 132): every video played on the site in
 * the window, most viewed first, and one video's curves when chosen: the
 * share of views still watching at each point, the parts replayed and the
 * parts skipped, how many reach each milestone, where most views stop, the
 * markers and the pages it played on. Choosing a page narrows the numbers
 * and curves to that page's views (`videoPage` in the URL). The same
 * numbers show under the video on its page for an admin
 * (features/video/insights.tsx), where the markers are edited. Admins' own
 * plays are never counted.
 */
import {
  type AnalyticsWindow,
  type VideoDetail,
  type VideoKey,
  type VideoSummary,
  videoAnalyticsLimits,
  videoClock,
  videoKeyParts,
  videoKeyProviders,
} from "@repo/contracts";
import {
  Badge,
  ChanceMeter,
  ChartLegend,
  cn,
  seriesColor,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@repo/ui";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { count, percent } from "../experiments/queries";
import type { LessonMediaLike } from "../site/kit/lesson-media";
import {
  milestoneLabel,
  notesOf,
  pointerShare,
  sliceAt,
  timeShare,
  useCurvePaths,
} from "../video/curve";
import { lengthOr, playFrom, useMediaState } from "../video/media-state";
import { adminVideoOptions, adminVideosOptions } from "../video/queries";
import { ClickableRow, EmptyRow, Tile } from "./list";
import { VideoPreview } from "./video-preview";

const nameOf = (video: VideoSummary) =>
  video.title ||
  `${videoKeyProviders[video.provider]} ${videoKeyParts(video.video).id}`;

// Each curve's series colour, in the legend's order.
const series = { retention: 0, replays: 1, skipped: 2 } as const;
const legend = [
  { id: "retention", name: "Still watching", index: series.retention },
  { id: "replays", name: "Replayed", index: series.replays },
  { id: "skipped", name: "Skipped", index: series.skipped },
];

function Heads() {
  return (
    <TableHeader>
      <TableRow>
        <TableHead className="w-full">Video</TableHead>
        <TableHead className="text-right">Views</TableHead>
        <TableHead className="text-right max-md:hidden">Viewers</TableHead>
        <TableHead className="text-right">Avg watched</TableHead>
        <TableHead className="text-right max-md:hidden">Depth</TableHead>
        <TableHead className="text-right">Finish</TableHead>
        <TableHead className="text-right max-md:hidden">Skip ahead</TableHead>
      </TableRow>
    </TableHeader>
  );
}

/** A time in the notes: plays the video from there. */
function At({
  seconds,
  onSeek,
}: {
  seconds: number;
  onSeek: (seconds: number) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onSeek(seconds)}
      className="text-foreground tabular-nums underline decoration-dotted underline-offset-2 hover:decoration-solid"
      title={`Play from ${videoClock(seconds)}`}
    >
      {videoClock(seconds)}
    </button>
  );
}

function Curves({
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
  const at = (seconds: number) => timeShare(seconds, length);
  return (
    <figure className="grid gap-1.5">
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: a click on the curves is a pointer shortcut; the times in the notes are buttons and the player takes keys */}
      <div
        className="relative h-40 cursor-pointer rounded-(--fr-radius) bg-(--fr-input)"
        role="img"
        aria-label={`Retention, replays and skips across ${videoClock(length)}. Click to play from a point.`}
        onPointerMove={(event) => setHover(pointerShare(event))}
        onPointerLeave={() => setHover(null)}
        onClick={(event) => onSeek(pointerShare(event) * length)}
      >
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="absolute inset-0 size-full overflow-visible"
          aria-hidden="true"
        >
          <path
            d={paths.replays}
            style={{ fill: seriesColor(series.replays), fillOpacity: 0.25 }}
          />
          <path
            d={paths.skipped}
            style={{ fill: seriesColor(series.skipped), fillOpacity: 0.25 }}
          />
          <path
            d={paths.retention}
            className="fill-none"
            style={{ stroke: seriesColor(series.retention) }}
            strokeWidth={1.6}
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {detail.markers.map((marker) => (
          <div
            key={marker.id}
            className="pointer-events-none absolute inset-y-0 border-foreground/40 border-l border-dashed"
            style={{ left: at(marker.at) }}
          >
            <span className="absolute top-1 left-1 max-w-32 truncate rounded bg-background/90 px-1 text-[11px] text-foreground">
              {marker.label}
            </span>
          </div>
        ))}
        {time > 0 && (
          <div
            className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-foreground"
            style={{ left: at(time) }}
          />
        )}
        {hover !== null && (
          <div
            className="pointer-events-none absolute inset-y-0 border-foreground/50 border-l"
            style={{ left: `${hover * 100}%` }}
          >
            <span
              className={`absolute bottom-1 whitespace-nowrap rounded bg-background/95 px-1.5 py-0.5 text-[11px] text-foreground tabular-nums shadow-sm ${hover > 0.6 ? "right-1" : "left-1"}`}
            >
              {videoClock(hover * length)} ·{" "}
              {percent(detail.retention[sliceAt(hover)] ?? 0)} still watching
            </span>
          </div>
        )}
      </div>
      <figcaption className="flex flex-wrap justify-between gap-x-4 text-(--fr-text-muted) tabular-nums">
        <span>0:00</span>
        <ChartLegend items={legend} />
        <span>{videoClock(length)}</span>
      </figcaption>
    </figure>
  );
}

function Detail({
  video,
  title,
  days,
  page,
  onPage,
}: {
  video: VideoKey;
  title: string;
  days: AnalyticsWindow;
  /** One page's views, by its path, or every page's. */
  page: string | undefined;
  onPage: (page: string | undefined) => void;
}) {
  const query = useQuery({
    ...adminVideoOptions(video, days, page ?? null),
    placeholderData: keepPreviousData,
  });
  // The video above the curves, whose playhead they follow.
  const [media, setMedia] = useState<LessonMediaLike | null>(null);
  const playhead = useMediaState(media);
  if (query.isError)
    return <QueryError error={query.error} retry={() => query.refetch()} />;
  const detail = query.data;
  if (!detail) return <Loading />;
  const { summary } = detail;
  const { drop, peak, opening } = notesOf(detail);
  const length = lengthOr(playhead.length, summary.duration);
  const seek = (seconds: number) => playFrom(media, seconds);
  // Switching pages keeps the last numbers, dimmed, until the next arrive.
  const dim = query.isPlaceholderData ? "opacity-60" : undefined;
  return (
    <div
      className="grid gap-5"
      aria-busy={query.isPlaceholderData || undefined}
    >
      <div className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-5 max-lg:grid-cols-1">
        <div className="grid content-start gap-3">
          <VideoPreview video={video} title={title} onMedia={setMedia} />
          {summary.views > 0 && length > 0 ? (
            <div className={dim}>
              <Curves
                detail={detail}
                length={length}
                time={playhead.time}
                onSeek={seek}
              />
            </div>
          ) : (
            <p className="text-(--fr-text-muted)">
              The curves draw once visitors play it
              {page ? " on this page" : ""}.
            </p>
          )}
        </div>
        <div className={cn("grid content-start gap-5", dim)}>
          <div className="grid grid-cols-2 gap-2.5 [&>:last-child]:col-span-2">
            <Tile label="Views" value={count(summary.views)} />
            <Tile label="Viewers" value={count(summary.viewers)} />
            <Tile
              label="Avg watched"
              value={videoClock(summary.averageWatched)}
              hint={`${percent(summary.averageCoverage)} of it seen`}
            />
            <Tile
              label="Finish"
              value={percent(summary.completion)}
              hint={`Reach ${videoAnalyticsLimits.completedAt}% or the end`}
            />
            <Tile
              label="Skip ahead"
              value={percent(summary.skipRate)}
              hint="Views that jumped forward"
            />
          </div>
          <section aria-label="How far they get" className="grid gap-2">
            <h3 className="font-[550] text-foreground">How far they get</h3>
            {detail.milestones.map((step) => (
              <div
                key={step.percent}
                className="grid grid-cols-[3rem_minmax(0,1fr)_3rem] items-center gap-2 tabular-nums"
              >
                <span className="text-(--fr-text-muted)">
                  {milestoneLabel(step.percent)}
                </span>
                <ChanceMeter
                  value={step.share}
                  index={series.retention}
                  label={`Views that reach ${milestoneLabel(step.percent)}`}
                />
                <span className="text-right">{percent(step.share)}</span>
              </div>
            ))}
            <ul className="grid gap-1 text-(--fr-text-muted)">
              {drop && (
                <li>
                  The biggest drop-off is at{" "}
                  <At seconds={drop.at} onSeek={seek} />: {percent(drop.fall)}{" "}
                  of views end around there.
                </li>
              )}
              {peak && (
                <li>
                  Most replayed: <At seconds={peak.from} onSeek={seek} />–
                  {videoClock(peak.to)}
                </li>
              )}
              {opening !== null && (
                <li>{percent(opening)} of views skip part of the opening.</li>
              )}
            </ul>
          </section>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-5 max-lg:grid-cols-1">
        <section aria-label="Pages" className="grid content-start gap-2">
          <h3 className="font-[550] text-foreground">Played on</h3>
          <p className="text-(--fr-text-muted)">
            {page
              ? "The numbers above are this page's views only."
              : "Choose a page to see its views only."}
          </p>
          <ul className="grid gap-0.5">
            {detail.pages.length > 1 && (
              <li className="flex items-center gap-1">
                <PageChoice
                  chosen={!page}
                  views={detail.pages.reduce(
                    (sum, each) => sum + each.views,
                    0,
                  )}
                  onChoose={() => onPage(undefined)}
                >
                  Every page
                </PageChoice>
                <span className="size-7 flex-none" />
              </li>
            )}
            {detail.pages.map((each) => (
              <li key={each.path} className="flex items-center gap-1">
                <PageChoice
                  chosen={page === each.path}
                  views={each.views}
                  onChoose={() =>
                    onPage(page === each.path ? undefined : each.path)
                  }
                >
                  <span className="truncate font-mono text-[11px]">
                    {each.path}
                  </span>
                </PageChoice>
                <a
                  href={each.path}
                  aria-label={`Open ${each.path}`}
                  title="Open the page"
                  className="grid size-7 flex-none place-items-center rounded-md text-(--fr-text-muted) hover:bg-(--fr-hover) hover:text-foreground"
                >
                  <ExternalLink aria-hidden className="size-3.5" />
                </a>
              </li>
            ))}
          </ul>
        </section>
        <section aria-label="Markers" className="grid content-start gap-2">
          <h3 className="font-[550] text-foreground">Markers</h3>
          {detail.markers.length ? (
            <ul className="grid gap-1">
              {detail.markers.map((marker) => (
                <li key={marker.id} className="flex items-center gap-2">
                  <span className="w-12 flex-none">
                    <At seconds={marker.at} onSeek={seek} />
                  </span>
                  <span className="min-w-0 truncate">{marker.label}</span>
                  {!marker.public && <Badge variant="outline">Admins</Badge>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-(--fr-text-muted)">
              None yet. Add them under the video on its page.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}

/** A page to narrow the curves to, or every page. */
function PageChoice({
  chosen,
  views,
  onChoose,
  children,
}: {
  chosen: boolean;
  views: number;
  onChoose: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={chosen}
      onClick={onChoose}
      className="flex min-w-0 flex-1 items-center justify-between gap-3 rounded-md px-2 py-1 text-left text-foreground hover:bg-(--fr-hover) aria-pressed:bg-(--fr-hover) aria-pressed:font-[550]"
    >
      <span className="flex min-w-0 items-center">{children}</span>
      <span className="tabular-nums">{count(views)}</span>
    </button>
  );
}

export function VideosView({
  days,
  video,
  page,
  onVideo,
  onPage,
}: {
  days: AnalyticsWindow;
  video: VideoKey | undefined;
  page: string | undefined;
  onVideo: (video: VideoKey | undefined) => void;
  onPage: (page: string | undefined) => void;
}) {
  const list = useQuery(adminVideosOptions(days));
  if (list.isError)
    return (
      <div className="p-5">
        <QueryError error={list.error} retry={() => list.refetch()} />
      </div>
    );
  const data = list.data;
  if (!data)
    return (
      <div className="p-5">
        <Loading />
      </div>
    );
  const open = video ? data.videos.find((each) => each.video === video) : null;
  return (
    <>
      <p className="px-5 pt-4 text-(--fr-text-muted)">
        Every library, YouTube and Vimeo video visitors played on the site.
        Depth is the furthest point reached by playing, never by skipping;
        admins' own plays aren't counted. Choose one for its curves.
      </p>
      <section aria-label="Videos" className="mt-3 border-border border-t">
        <Table>
          <Heads />
          <TableBody>
            {data.videos.length === 0 ? (
              <EmptyRow columns={7}>
                No video played in this window yet. Plays of a Video block on a
                live page count here.
              </EmptyRow>
            ) : (
              data.videos.map((row) => (
                <ClickableRow
                  key={row.video}
                  aria-selected={video === row.video}
                  className={
                    video === row.video ? "bg-(--fr-hover)" : undefined
                  }
                  onActivate={() =>
                    onVideo(video === row.video ? undefined : row.video)
                  }
                >
                  <TableCell className="max-w-0 truncate text-foreground max-sm:whitespace-normal">
                    {nameOf(row)}
                    <span className="text-(--fr-text-muted)">
                      {" "}
                      · {videoKeyProviders[row.provider]}
                      {row.duration ? ` · ${videoClock(row.duration)}` : ""}
                    </span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {count(row.views)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums max-md:hidden">
                    {count(row.viewers)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {videoClock(row.averageWatched)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums max-md:hidden">
                    {percent(row.averageDepth)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {percent(row.completion)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums max-md:hidden">
                    {percent(row.skipRate)}
                  </TableCell>
                </ClickableRow>
              ))
            )}
          </TableBody>
        </Table>
      </section>
      {video && (
        <section
          aria-label="The video"
          className="grid gap-4 border-border border-t p-5"
        >
          <h2 className="font-[550] text-foreground">
            {open ? nameOf(open) : "This video"}
          </h2>
          <Detail
            key={video}
            video={video}
            title={open ? nameOf(open) : "This video"}
            days={days}
            page={page}
            onPage={onPage}
          />
        </section>
      )}
    </>
  );
}
