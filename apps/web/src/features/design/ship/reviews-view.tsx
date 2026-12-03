/*
 * Admin → Design → Reviews (PRD 112, part A): every review board, newest
 * first, each shown by its draft as it was screenshot (or drawn live while
 * it has none), opening the board.
 */
import {
  type ReviewBoardSummary,
  reviewBoardPath,
  reviewBoardStateLabels,
  shipFrames,
} from "@repo/contracts";
import { Badge } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useRef } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { relativeTime } from "../../account/shared";
import { PathLink } from "../annotate/panel";
import { useRoom } from "../frames";
import { fitCards, plural } from "../layout";
import { PreviewFrame } from "../preview";
import { shipFrameSrc } from "./capture";
import { reviewBoardsOptions } from "./queries";
import { boardStateBadge } from "./state";

const gap = 16;
const least = 280;

export function ReviewsView() {
  const boards = useQuery(reviewBoardsOptions);
  const box = useRef<HTMLDivElement>(null);
  const room = useRoom(box);
  const { columns } = fitCards(room, { least, gap });
  const list = boards.data?.boards ?? [];
  return (
    <div className="min-h-0 min-w-0 flex-1 overflow-y-auto bg-canvas">
      <div ref={box} className="grid min-w-0 gap-4 p-4 sm:p-6">
        <div className="grid gap-1">
          <h2 className="font-[550] text-[13px] text-foreground">
            Review boards
          </h2>
          <p className="text-[12px] text-muted-foreground">
            Changes sent for review with Ship, and what was published from it.
            Open one to see each before and after, approve it or publish.
          </p>
        </div>
        {boards.isPending ? (
          <Loading />
        ) : boards.isError ? (
          <QueryError error={boards.error} retry={() => boards.refetch()} />
        ) : list.length === 0 ? (
          <p className="rounded-lg bg-panel p-4 text-muted-foreground shadow-card">
            No review boards yet. Use Ship, at the top right, to submit what's
            changed for review.
          </p>
        ) : (
          <ul
            aria-label="Review boards"
            className="grid items-start"
            style={{
              gap,
              gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
            }}
          >
            {list.map((board) => (
              <li key={board.id}>
                <BoardCard board={board} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function BoardCard({ board }: { board: ReviewBoardSummary }) {
  const cover = board.covers[0];
  // No screenshot yet: the first change that has a page to draw, live.
  const drawn = cover
    ? null
    : board.changes
        .map((change) => ({ change, frame: shipFrames(change).after }))
        .find((each) => each.frame !== null);
  return (
    <article
      data-board={board.id}
      className="relative grid min-w-0 content-start gap-2 rounded-lg bg-panel p-2 shadow-card ring-1 ring-(--fr-card-border) hover:ring-tint"
    >
      <div className="overflow-hidden rounded-md bg-canvas ring-1 ring-(--fr-card-border)">
        {cover ? (
          <img
            src={cover}
            alt={`${board.title}, after`}
            loading="lazy"
            decoding="async"
            className="aspect-[16/10] w-full bg-white object-cover object-top"
          />
        ) : drawn?.frame ? (
          <PreviewFrame
            src={shipFrameSrc(drawn.frame)}
            title={`${drawn.change.label}, draft`}
            ready="load"
          />
        ) : (
          <p className="grid aspect-[16/10] place-items-center p-4 text-center text-[12px] text-muted-foreground">
            {board.changes.map((change) => change.label).join(", ")}
          </p>
        )}
      </div>
      <div className="flex min-w-0 items-center gap-1.5">
        <PathLink
          href={reviewBoardPath(board.id)}
          className="min-w-0 truncate font-[550] text-foreground after:absolute after:inset-0 after:rounded-lg"
        >
          {board.title}
        </PathLink>
        <Badge variant={boardStateBadge[board.state]} className="shrink-0">
          {reviewBoardStateLabels[board.state]}
        </Badge>
      </div>
      <p className="truncate text-[11px] text-muted-foreground">
        {plural(board.changes.length, "change")}
        {" · "}
        {board.changes.map((change) => change.label).join(", ")}
      </p>
      <p className="text-[11px] text-muted-foreground">
        {board.publishedAt
          ? `Published ${relativeTime(board.publishedAt)}`
          : `Version ${board.version} · ${relativeTime(board.updatedAt)}`}
        {board.createdBy ? ` · ${board.createdBy.name}` : ""}
      </p>
    </article>
  );
}
