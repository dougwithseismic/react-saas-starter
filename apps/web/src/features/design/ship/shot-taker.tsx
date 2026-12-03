/*
 * Taking a board's screenshots (PRD 112, part A), on the board itself: the
 * side being drawn shows in a small box as it's drawn, with how far along
 * it is. A new board, or a new version, takes the ones it's missing as it
 * opens (`?shoot`); an admin can take them again at any time. The demo
 * viewer never sees this: it can't keep anything.
 */
import type { ReviewBoard } from "@repo/contracts";
import { Button, Progress, toast } from "@repo/ui";
import { useQueryClient } from "@tanstack/react-query";
import { Camera } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { type ShotProgress, shootBoard, shotsWanted } from "./capture";
import { message } from "./state";

/** A change whose draft is as this version showed it, short of screenshots. */
export const missingShots = (change: ReviewBoard["changes"][number]) =>
  change.status === "same" && change.shots.length < shotsWanted(change);

export function ShotTaker({
  board,
  auto,
  onAutoDone,
}: {
  board: ReviewBoard;
  /** Take the missing ones now, as a new board or version opens. */
  auto: boolean;
  onAutoDone: () => void;
}) {
  const queryClient = useQueryClient();
  const host = useRef<HTMLDivElement>(null);
  const running = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState<ShotProgress | null>(null);
  const missing = board.changes.filter(missingShots).length;
  const current = board.changes.filter((each) => each.status === "same");

  /** A run, in place of any before it. Resolves true once it finished. */
  const take = async (
    pick: (change: ReviewBoard["changes"][number]) => boolean,
    controller = new AbortController(),
  ) => {
    const element = host.current;
    if (!element) return false;
    running.current?.abort();
    running.current = controller;
    const mine = () => running.current === controller;
    setProgress({ done: 0, total: 1, label: "" });
    try {
      const { kept, missed } = await shootBoard(
        queryClient,
        board,
        element,
        pick,
        controller.signal,
        (next) => mine() && setProgress(next),
      );
      if (controller.signal.aborted) return false;
      if (missed.length)
        toast.warning(
          `No screenshots of ${missed.join(", ")}: it's drawn live instead`,
          { id: "review-shots" },
        );
      else if (kept)
        toast.success("Screenshots kept on the board", { id: "review-shots" });
      return true;
    } catch (cause) {
      if (!controller.signal.aborted)
        toast.error(message(cause, "The screenshots weren't kept"), {
          id: "review-shots",
        });
      return !controller.signal.aborted;
    } finally {
      if (mine()) {
        running.current = null;
        setProgress(null);
      }
    }
  };

  // A new board, or a new version, takes what it lacks as it opens. The
  // address keeps asking until the run is over, so a run cut short (React
  // mounting twice in development, or the page left) is started again.
  const key = `${board.id}:${board.version}`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per version, not per screenshot kept
  useEffect(() => {
    if (!auto) return;
    if (!board.changes.some(missingShots)) {
      onAutoDone();
      return;
    }
    const controller = new AbortController();
    void take(missingShots, controller).then((finished) => {
      if (finished) onAutoDone();
    });
    return () => controller.abort();
  }, [auto, key]);

  // One started with the button stops when the board is left.
  useEffect(() => () => running.current?.abort(), []);

  const percent = progress
    ? Math.round((progress.done / Math.max(1, progress.total)) * 100)
    : 0;
  return (
    <>
      <div
        data-shot-taker={progress ? "running" : "idle"}
        className="flex flex-wrap items-center gap-2 rounded-lg bg-panel p-3 shadow-card"
      >
        <Camera className="size-3.5 text-(--fr-text-muted)" aria-hidden />
        <p className="min-w-0 flex-1 text-muted-foreground">
          {progress
            ? "Taking screenshots at 1280, 768 and 390 wide…"
            : missing
              ? `${missing === 1 ? "A change has" : `${missing} changes have`} no screenshots yet, so ${missing === 1 ? "it's" : "they're"} drawn live below.`
              : "Screenshots at 1280, 768 and 390 wide, kept with this version."}
        </p>
        {progress ? (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => running.current?.abort()}
          >
            Stop
          </Button>
        ) : (
          current.length > 0 && (
            <Button
              variant={missing ? "primary" : "secondary"}
              size="sm"
              onClick={() =>
                void take(
                  missing ? missingShots : (change) => change.status === "same",
                )
              }
            >
              {missing ? "Take screenshots" : "Retake screenshots"}
            </Button>
          )
        )}
      </div>
      {/*
       * What's being drawn, small, in a corner: a frame has to be laid out
       * and on screen to be painted, wherever the board is scrolled to.
       */}
      <div
        role="status"
        aria-label="Screenshots"
        className={
          progress
            ? "fixed right-4 bottom-4 z-50 grid w-64 gap-2 rounded-lg bg-panel p-2.5 shadow-lg ring-1 ring-(--fr-card-border)"
            : "pointer-events-none fixed right-4 bottom-4 h-0 w-64 overflow-hidden opacity-0"
        }
      >
        {progress && (
          <>
            <p className="truncate text-[11px] text-muted-foreground">
              {progress.label || "Keeping them…"}
            </p>
            <Progress value={percent} label="Screenshots taken" />
          </>
        )}
        <div
          ref={host}
          aria-hidden
          className="relative h-36 w-full overflow-hidden rounded-md bg-canvas"
        />
      </div>
    </>
  );
}
