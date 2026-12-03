/*
 * Ship's remote data (PRD 112): what's changed since the last ship, the
 * review boards, Ship's settings, and the writes. A publish changes pages,
 * components and styles, so it refreshes everything under the admin key.
 */
import {
  designTaskSchema,
  isOpenDesignTask,
  type ReviewBoard,
  type ReviewBoardCreate,
  type ReviewBoardUpdate,
  reviewBoardListSchema,
  reviewBoardSchema,
  type ShipPublish,
  type ShipPullRequestCreate,
  type ShipSettings,
  type ShipSide,
  type ShipWidth,
  shipChangeSetSchema,
  shipPublishResultSchema,
  shipPullRequestResultSchema,
  shipSettingsSchema,
} from "@repo/contracts";
import { hashKey, type QueryClient, queryOptions } from "@tanstack/react-query";
import { api, post, postForm } from "../../../lib/api";
import { adminKey } from "../../admin/queries";
import { designTasksKey, waitingPoll } from "../explore/queries";

const shipKey = [...adminKey, "design", "ship"] as const;
const boardsKey = [...shipKey, "boards"] as const;

/** Content and code changed since the last ship, and the notes resolved. */
export const shipChangesOptions = queryOptions({
  queryKey: [...shipKey, "changes"],
  queryFn: ({ signal }) =>
    api("/api/admin/design/ship/changes", shipChangeSetSchema, signal),
});

export const reviewBoardsOptions = queryOptions({
  queryKey: [...boardsKey, "list"],
  queryFn: ({ signal }) =>
    api("/api/admin/design/boards", reviewBoardListSchema, signal),
});

const boardPath = (id: string) =>
  `/api/admin/design/boards/${encodeURIComponent(id)}`;

export const reviewBoardOptions = (id: string) =>
  queryOptions({
    queryKey: [...boardsKey, "board", id],
    queryFn: ({ signal }) => api(boardPath(id), reviewBoardSchema, signal),
    // Whether a change moved since the version is worked out on read.
    staleTime: 0,
  });

/**
 * A board's pull request task, asked again while the agent has it: one row,
 * not the whole board, until the agent reports.
 */
export const pullRequestTaskOptions = (taskId: string) =>
  queryOptions({
    queryKey: [...designTasksKey, "task", taskId],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/design/tasks/${encodeURIComponent(taskId)}`,
        designTaskSchema,
        signal,
      ),
    refetchInterval: (query) =>
      !query.state.data || isOpenDesignTask(query.state.data.status)
        ? waitingPoll
        : false,
  });

/** Ship's site settings (part B). */
export const shipSettingsOptions = queryOptions({
  queryKey: [...shipKey, "settings"],
  queryFn: ({ signal }) =>
    api("/api/admin/design/ship/settings", shipSettingsSchema, signal),
  // It changes rarely, and saving it here sets it.
  staleTime: 5 * 60_000,
});

export async function saveShipSettings(
  queryClient: QueryClient,
  input: ShipSettings,
) {
  const saved = await post(
    "/api/admin/design/ship/settings",
    shipSettingsSchema,
    input,
    "PUT",
  );
  queryClient.setQueryData(shipSettingsOptions.queryKey, saved);
  return saved;
}

/**
 * Open a pull request (part B): a ship task for the admin's agent, from a
 * board or the code changes since the last ship. `created` is false when
 * one was open already.
 */
export async function openPullRequest(
  queryClient: QueryClient,
  input: ShipPullRequestCreate,
) {
  const result = await post(
    "/api/admin/design/ship/pull-request",
    shipPullRequestResultSchema,
    input,
  );
  // Not waited for: the dialog closes as soon as it's sent.
  void queryClient.invalidateQueries({ queryKey: designTasksKey });
  if (input.board)
    void queryClient.invalidateQueries({
      queryKey: reviewBoardOptions(input.board).queryKey,
    });
  return result;
}

/** Keeps a board as the server sent it, and the list and change set fresh. */
async function keep(queryClient: QueryClient, board: ReviewBoard) {
  queryClient.setQueryData(reviewBoardOptions(board.id).queryKey, board);
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: reviewBoardsOptions.queryKey }),
    queryClient.invalidateQueries({ queryKey: shipChangesOptions.queryKey }),
  ]);
  return board;
}

/** Submit for review. */
export async function createReviewBoard(
  queryClient: QueryClient,
  input: ReviewBoardCreate,
) {
  return keep(
    queryClient,
    await post("/api/admin/design/boards", reviewBoardSchema, input),
  );
}

/** A new version: a new brief, other changes, or the drafts as they are. */
export async function updateReviewBoard(
  queryClient: QueryClient,
  id: string,
  input: ReviewBoardUpdate,
) {
  return keep(
    queryClient,
    await post(boardPath(id), reviewBoardSchema, input, "PATCH"),
  );
}

/** Approve, or ask for changes, on the version the reviewer looked at. */
export async function decideReviewBoard(
  queryClient: QueryClient,
  id: string,
  decision: "approve" | "request-changes",
  input: { version: number; comment: string },
) {
  return keep(
    queryClient,
    await post(`${boardPath(id)}/${decision}`, reviewBoardSchema, input),
  );
}

export type ReviewShotUpload = {
  side: ShipSide;
  width: ShipWidth;
  image: Blob;
};

/** One change's screenshots, for the version they were taken of. */
export async function uploadReviewShots(
  queryClient: QueryClient,
  id: string,
  index: number,
  version: number,
  shots: ReviewShotUpload[],
) {
  const form = new FormData();
  form.set(
    "shots",
    JSON.stringify(shots.map(({ side, width }) => ({ side, width }))),
  );
  for (const shot of shots)
    form.append("shot", shot.image, `${shot.side}-${shot.width}.webp`);
  const board = await postForm(
    `${boardPath(id)}/changes/${index}/shots?version=${version}`,
    reviewBoardSchema,
    form,
  );
  queryClient.setQueryData(reviewBoardOptions(board.id).queryKey, board);
  return board;
}

/**
 * Publish a board, or changes straight from the change set, through each
 * part's own publish.
 */
export async function shipPublish(
  queryClient: QueryClient,
  input: ShipPublish,
) {
  const result = await post(
    "/api/admin/design/ship/publish",
    shipPublishResultSchema,
    input,
  );
  const boardKey = reviewBoardOptions(result.board.id).queryKey;
  queryClient.setQueryData(boardKey, result.board);
  // Everything else a publish touched refreshes in the background; the
  // board is as the server just sent it.
  const kept = hashKey(boardKey);
  void queryClient.invalidateQueries({
    queryKey: adminKey,
    predicate: (query) => query.queryHash !== kept,
  });
  return result;
}
