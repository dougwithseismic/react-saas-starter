/*
 * Open a pull request (PRD 112, part B): a ship task for the admin's own
 * agent, from Ship's menu (the code changes since the last ship) or a
 * board (with its brief, screenshots and link). The agent opens the pull
 * request from its branch with its own tools and reports the address,
 * which the board shows. The site never holds a GitHub token.
 */
import {
  designTaskStatusLabels,
  isOpenDesignTask,
  type ShipPullRequest,
  shipLimits,
} from "@repo/contracts";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Feedback,
  Field,
  Textarea,
  toast,
} from "@repo/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { ExternalLink, GitPullRequest } from "lucide-react";
import { useEffect, useState } from "react";
import { relativeTime } from "../../account/shared";
import { plural } from "../layout";
import {
  openPullRequest,
  pullRequestTaskOptions,
  reviewBoardOptions,
} from "./queries";
import { message } from "./state";

/** Explore's task list, where a pull request without a board shows. */
const tasksHref = "/admin/design?view=explore";

export function PullRequestDialog({
  board,
  code,
  onClose,
}: {
  /** The board's id; none for the code changes since the last ship. */
  board?: string;
  /** How many code changes it carries. */
  code: number;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const [note, setNote] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setPending(true);
    setError(null);
    try {
      const { created } = await openPullRequest(queryClient, {
        board,
        note: note.trim(),
      });
      onClose();
      toast.success(
        created ? "Sent to your agent" : "Your agent has it already",
        {
          id: "ship-pull-request",
          description: board
            ? "The pull request's link shows on this board when your agent opens it."
            : "It shows in Explore's tasks, with the link once your agent opens it.",
          action: board
            ? undefined
            : {
                label: "Tasks",
                onClick: () => void router.navigate({ href: tasksHref }),
              },
        },
      );
    } catch (cause) {
      setError(message(cause, "It wasn't sent"));
    } finally {
      setPending(false);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(opened) => {
        if (!opened && !pending) onClose();
      }}
    >
      <DialogContent
        data-pull-request-dialog
        className="w-[min(500px,calc(100%-32px))] gap-4"
      >
        <div className="grid gap-1">
          <DialogTitle>Open a pull request</DialogTitle>
          <DialogDescription>
            {`Your agent commits ${plural(code, "code change")} on its branch and opens the pull request with its own tools, with ${board ? "this board's brief, screenshots and link, and " : ""}the notes resolved. The site never holds a GitHub token.`}
          </DialogDescription>
        </div>
        <p className="rounded-md bg-input px-2.5 py-2 text-[12px] text-muted-foreground">
          It's a task your agent picks up where the code is, over MCP. On a live
          site with no repo beside it, it waits until your agent connects from
          your machine.
        </p>
        <Field label="Note for your agent" optional>
          <Textarea
            value={note}
            rows={3}
            maxLength={shipLimits.brief}
            placeholder="Branch, reviewers, anything the pull request needs"
            onChange={(event) => setNote(event.target.value)}
          />
        </Field>
        {error && <Feedback error={error} />}
        <DialogFooter>
          <Button variant="secondary" disabled={pending} onClick={onClose}>
            Cancel
          </Button>
          <Button loading={pending} onClick={() => void submit()}>
            <GitPullRequest />
            Send to your agent
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Where a board's pull request stands: not opened yet, or its link. While
 * the agent has it, its task is asked again (one row, not the board); the
 * board reloads once the task moves.
 */
export function PullRequestStatus({
  board,
  pullRequest,
}: {
  board: string;
  pullRequest: ShipPullRequest;
}) {
  const queryClient = useQueryClient();
  const waiting = isOpenDesignTask(pullRequest.status);
  const task = useQuery({
    ...pullRequestTaskOptions(pullRequest.taskId),
    enabled: waiting,
  });
  const moved =
    task.data !== undefined &&
    (task.data.status !== pullRequest.status ||
      task.data.updatedAt !== pullRequest.updatedAt);
  useEffect(() => {
    if (moved)
      void queryClient.invalidateQueries({
        queryKey: reviewBoardOptions(board).queryKey,
      });
  }, [moved, board, queryClient]);
  return (
    <div
      data-pull-request={pullRequest.status}
      className="grid gap-1 rounded-md bg-input px-2.5 py-2"
    >
      <div className="flex flex-wrap items-center gap-2">
        <GitPullRequest className="size-3.5 text-muted-foreground" />
        {pullRequest.url ? (
          <PullRequestLink url={pullRequest.url} />
        ) : (
          <span className="font-[550] text-foreground">
            {waiting ? "Not opened yet" : "No pull request reported"}
          </span>
        )}
        <Badge variant={waiting ? "tint" : "neutral"}>
          {designTaskStatusLabels[pullRequest.status]}
        </Badge>
        <span className="text-[11px] text-muted-foreground">
          {relativeTime(pullRequest.updatedAt)}
        </span>
      </div>
      {pullRequest.note && (
        <p className="whitespace-pre-wrap text-[12px] text-muted-foreground">
          {pullRequest.note}
        </p>
      )}
    </div>
  );
}

/** A pull request's link, opening in a new tab. */
export function PullRequestLink({ url }: { url: string }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer noopener"
      className="inline-flex min-w-0 items-center gap-1 font-[550] text-foreground hover:underline"
    >
      <span className="truncate">{pullRequestLabel(url)}</span>
      <ExternalLink className="size-3 shrink-0" />
    </a>
  );
}

/** A pull request's address as it reads: `acme/site#42` for GitHub's. */
function pullRequestLabel(url: string) {
  try {
    const { hostname, pathname } = new URL(url);
    const match = /^\/([^/]+)\/([^/]+)\/pull\/(\d+)/.exec(pathname);
    return match
      ? `${match[1]}/${match[2]}#${match[3]}`
      : `${hostname}${pathname}`;
  } catch {
    return url;
  }
}
