/*
 * A review board (PRD 112, part A): `/admin/design/boards/<id>`. Each
 * change's before and after at a laptop's, a tablet's or a phone's width,
 * from the screenshots the board keeps (or drawn live where it has none),
 * each opening where it's compared or edited; the brief; the code changes
 * an agent made, which live in its branch; the notes resolved; and every
 * decision. Admins approve or ask for changes on the version they're
 * looking at, update the board when a draft moves, and publish. The server
 * decides all of it again: an approval holds only for its version, while
 * every draft is as that version showed it. Part B: a board with code
 * changes asks the admin's agent for a pull request and shows its link,
 * and a site that publishes only approved boards keeps Publish off until
 * this version's approved.
 */
import {
  designTaskStatusLabels,
  isOpenDesignTask,
  isReadOnly,
  type ReviewBoard,
  type ReviewChange,
  readOnlyMessage,
  reviewBoardStateLabels,
  reviewChangeMoved,
  type ShipWidth,
  shipChangeLinks,
  shipKindLabels,
  shipLimits,
  shipWidths,
} from "@repo/contracts";
import {
  Alert,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Feedback,
  Field,
  Input,
  Segmented,
  SegmentedItem,
  Textarea,
  toast,
} from "@repo/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Link,
  useNavigate,
  useParams,
  useSearch,
} from "@tanstack/react-router";
import {
  ArrowLeft,
  Check,
  GitPullRequest,
  MessageSquareWarning,
  Send,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { relativeTime } from "../../account/shared";
import { sessionOptions } from "../../auth/queries";
import { PathLink } from "../annotate/panel";
import { plural } from "../layout";
import { Problem } from "../shell";
import { PullRequestDialog, PullRequestStatus } from "./pull-request";
import {
  decideReviewBoard,
  reviewBoardOptions,
  shipPublish,
  shipSettingsOptions,
  updateReviewBoard,
} from "./queries";
import { type ReviewBoardSearch, reviewBoardPagePath } from "./search";
import { ShotTaker } from "./shot-taker";
import { ShipSides } from "./sides";
import {
  boardStateBadge,
  message,
  scheduledNote,
  toastPublished,
} from "./state";

const changeStatusBadge: Record<
  Exclude<ReviewChange["status"], "same">,
  { label: string; variant: "warning" | "tint" | "destructive" }
> = {
  changed: { label: "Changed since this version", variant: "warning" },
  published: { label: "Published", variant: "tint" },
  gone: { label: "Deleted", variant: "destructive" },
};

const moved = (change: ReviewChange) => reviewChangeMoved(change.status);

const defaultWidth: ShipWidth = 1280;

// The return type is written out: inferring it reads the router's types,
// which include this page.
export default function ReviewBoardPage(): ReactNode {
  const { boardId } = useParams({ from: reviewBoardPagePath });
  const board = useQuery(reviewBoardOptions(boardId));
  if (board.isPending) return <Loading />;
  if (board.isError)
    return (
      <Problem>
        <QueryError error={board.error} retry={() => board.refetch()} />
      </Problem>
    );
  return <Board board={board.data} />;
}

type Action =
  | "approve"
  | "request"
  | "publish"
  | "edit"
  | "pull-request"
  | null;

function Board({ board }: { board: ReviewBoard }) {
  const search = useSearch({ from: reviewBoardPagePath });
  const navigate = useNavigate({ from: reviewBoardPagePath });
  const queryClient = useQueryClient();
  const session = useQuery(sessionOptions);
  const settings = useQuery(shipSettingsOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  const [action, setAction] = useState<Action>(null);
  const [updating, setUpdating] = useState(false);
  const width = search.width ?? defaultWidth;
  const mode = search.mode ?? "side";
  const set = (next: Partial<ReviewBoardSearch>) =>
    void navigate({
      search: (prev) => ({ ...prev, ...next }),
      replace: true,
    });

  const published = board.state === "published";
  const open = !published && board.review;
  const anyMoved = board.changes.some(moved);
  const canAct = !readOnly && !published;
  // The server refuses it too (PRD 112, part B).
  const needsApproval =
    settings.data?.requireApproval === true && board.state !== "approved";

  const update = async () => {
    setUpdating(true);
    try {
      const saved = await updateReviewBoard(queryClient, board.id, {});
      toast.success(`Version ${saved.version} shows the drafts as they are`, {
        id: "review-board",
        description: "It needs approving again.",
      });
      set({ shoot: true });
    } catch (cause) {
      toast.error(message(cause, "The board wasn't updated"), {
        id: "review-board",
      });
    } finally {
      setUpdating(false);
    }
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2.5 border-border border-b px-2.5 py-2.5 sm:min-h-12.75 sm:py-1.5">
        <Button
          asChild
          variant="ghost"
          size="icon"
          aria-label="Back to reviews"
        >
          <Link to="/admin/design" search={{ view: "reviews" }}>
            <ArrowLeft />
          </Link>
        </Button>
        <div className="flex min-w-0 flex-[1_1_12rem] items-center gap-2">
          <h1 className="truncate font-[550] text-[13px] text-foreground">
            {board.title}
          </h1>
          <Badge
            variant={boardStateBadge[board.state]}
            data-board-state={board.state}
          >
            {reviewBoardStateLabels[board.state]}
          </Badge>
          {board.review && (
            <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
              Version {board.version}
            </span>
          )}
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2 max-sm:w-full">
          <Segmented
            type="single"
            aria-label="Width"
            value={String(width)}
            className="w-auto"
            onValueChange={(value) =>
              value &&
              set({
                width:
                  Number(value) === defaultWidth
                    ? undefined
                    : (Number(value) as ShipWidth),
              })
            }
          >
            {shipWidths.map((value) => (
              <SegmentedItem
                key={value}
                value={String(value)}
                className="px-2 tabular-nums"
              >
                {value}
              </SegmentedItem>
            ))}
          </Segmented>
          <Segmented
            type="single"
            aria-label="Show"
            value={mode}
            className="w-auto"
            onValueChange={(value) =>
              value && set({ mode: value === "slider" ? "slider" : undefined })
            }
          >
            <SegmentedItem value="side" className="px-2.5">
              Side by side
            </SegmentedItem>
            <SegmentedItem value="slider" className="px-2.5">
              Slider
            </SegmentedItem>
          </Segmented>
          {canAct && (
            <>
              {open && board.state !== "approved" && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={anyMoved}
                  title={
                    anyMoved
                      ? "A draft moved since this version: update the board first"
                      : undefined
                  }
                  onClick={() => setAction("approve")}
                >
                  <Check />
                  Approve
                </Button>
              )}
              {open && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setAction("request")}
                >
                  <MessageSquareWarning />
                  Request changes
                </Button>
              )}
              <Button
                size="sm"
                disabled={needsApproval}
                title={
                  needsApproval
                    ? `This site publishes only approved reviews: approve version ${board.version} first`
                    : undefined
                }
                onClick={() => setAction("publish")}
              >
                <Send />
                Publish
              </Button>
            </>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto bg-canvas">
        <div className="mx-auto grid w-full max-w-300 gap-4 p-4 sm:p-6">
          <p className="text-[12px] text-muted-foreground">
            {board.review
              ? `Submitted${board.createdBy ? ` by ${board.createdBy.name}` : ""} ${relativeTime(board.createdAt)}`
              : "Published from Ship without a review."}
            {` · ${plural(board.changes.length, "change")}`}
          </p>

          {readOnly && (
            <Alert tone="neutral">
              {`${readOnlyMessage}. You can look at this board, not approve it, ask for changes or publish.`}
            </Alert>
          )}

          {/* Said in words too: a disabled button's title never shows on a phone. */}
          {canAct && needsApproval && !anyMoved && (
            <Alert tone="neutral" data-board-banner="approval">
              {`This site publishes only approved reviews: Publish turns on once version ${board.version} is approved.`}
            </Alert>
          )}

          {open && anyMoved && (
            <Alert
              tone="warning"
              data-board-banner="changed"
              title={reviewBoardStateLabels.changed}
              action={
                canAct ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={updating}
                    onClick={() => void update()}
                  >
                    Update board
                  </Button>
                ) : undefined
              }
            >
              {`${board.changes
                .filter(moved)
                .map((change) => change.label)
                .join(
                  ", ",
                )} moved since version ${board.version}. Update the board to show the drafts as they are now; that version needs approving again.`}
            </Alert>
          )}

          {board.published && <PublishedResult board={board} />}

          {board.review && (
            <section
              aria-labelledby="board-brief"
              className="grid gap-2 rounded-lg bg-panel p-3 shadow-card"
            >
              <div className="flex items-center gap-2">
                <h2
                  id="board-brief"
                  className="flex-1 font-[550] text-[13px] text-foreground"
                >
                  Brief
                </h2>
                {canAct && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setAction("edit")}
                  >
                    Edit
                  </Button>
                )}
              </div>
              <p className="whitespace-pre-wrap text-foreground">
                {board.brief || (
                  <span className="text-muted-foreground">No brief.</span>
                )}
              </p>
            </section>
          )}

          {canAct && board.review && (
            <ShotTaker
              board={board}
              auto={search.shoot === true}
              onAutoDone={() => set({ shoot: undefined })}
            />
          )}

          <ul aria-label="Changes" className="grid gap-4">
            {board.changes.map((change) => (
              <li key={change.ref}>
                <ChangeCard change={change} width={width} mode={mode} />
              </li>
            ))}
          </ul>

          <CodeChanges
            board={board}
            canAsk={!readOnly}
            onAsk={() => setAction("pull-request")}
          />
          <ResolvedNotes notes={board.notes} />
          {board.decisions.length > 0 && <History board={board} />}
        </div>
      </div>

      {action === "approve" || action === "request" ? (
        <DecisionDialog
          board={board}
          decision={action === "approve" ? "approve" : "request-changes"}
          onClose={() => setAction(null)}
        />
      ) : action === "publish" ? (
        <PublishDialog board={board} onClose={() => setAction(null)} />
      ) : action === "pull-request" ? (
        <PullRequestDialog
          board={board.id}
          code={board.code.length}
          onClose={() => setAction(null)}
        />
      ) : action === "edit" ? (
        <BriefDialog
          board={board}
          onClose={() => setAction(null)}
          onSaved={() => set({ shoot: true })}
        />
      ) : null}
    </div>
  );
}

function ChangeCard({
  change,
  width,
  mode,
}: {
  change: ReviewChange;
  width: ShipWidth;
  mode: "side" | "slider";
}) {
  const links = shipChangeLinks(change);
  const status =
    change.status === "same" ? null : changeStatusBadge[change.status];
  return (
    <section
      aria-label={change.label}
      data-change={change.ref}
      data-status={change.status}
      className="grid gap-3 rounded-lg bg-panel p-3 shadow-card"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={change.kind === "component" ? "component" : "neutral"}>
          {shipKindLabels[change.kind]}
        </Badge>
        <h2 className="min-w-0 truncate font-[550] text-[13px] text-foreground">
          {links.open ? (
            <PathLink href={links.open} className="hover:underline">
              {change.label}
            </PathLink>
          ) : (
            change.label
          )}
        </h2>
        <span className="min-w-0 truncate text-[11px] text-muted-foreground">
          {change.detail}
        </span>
        {status && <Badge variant={status.variant}>{status.label}</Badge>}
        <span className="flex-1" />
        {links.compare && (
          <Button asChild size="sm" variant="ghost">
            <PathLink href={links.compare}>Compare</PathLink>
          </Button>
        )}
        {links.open && (
          <Button asChild size="sm" variant="ghost">
            <PathLink href={links.open}>
              {change.kind === "component" ? "Open" : "Edit"}
            </PathLink>
          </Button>
        )}
      </div>
      {change.scheduledAt && change.status !== "published" && (
        <p className="text-[11px] text-muted-foreground">
          {`Scheduled to publish ${relativeTime(change.scheduledAt)}: publishing from here takes its place.`}
        </p>
      )}
      {change.status === "gone" ? (
        <p className="text-muted-foreground">
          It was deleted, so there's nothing to show or publish.
        </p>
      ) : (
        <ShipSides
          change={change}
          width={width}
          // A moved draft's screenshots aren't kept: it's drawn live.
          shots={change.shots}
          mode={mode}
        />
      )}
    </section>
  );
}

function PublishedResult({ board }: { board: ReviewBoard }) {
  const published = board.published;
  if (!published) return null;
  return (
    <section
      aria-label="Published"
      className="grid gap-1.5 rounded-lg bg-tint-dimmed p-3"
    >
      <p className="text-foreground">
        <span className="font-[550]">
          {plural(published.done.length, "change")} published
        </span>{" "}
        {relativeTime(published.at)}
        {published.by ? ` by ${published.by.name}` : ""}.
      </p>
      {published.failed.length > 0 && (
        <ul className="grid gap-1 text-[12px] text-destructive">
          {published.failed.map((each) => (
            <li key={each.ref}>
              {each.label}: {each.message}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function CodeChanges({
  board,
  canAsk,
  onAsk,
}: {
  board: ReviewBoard;
  canAsk: boolean;
  onAsk: () => void;
}) {
  const { code, pullRequest } = board;
  const asking = pullRequest && isOpenDesignTask(pullRequest.status);
  return (
    <section
      aria-labelledby="board-code"
      className="grid gap-2 rounded-lg bg-panel p-3 shadow-card"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2
          id="board-code"
          className="flex-1 font-[550] text-[13px] text-foreground"
        >
          Code changes
        </h2>
        {canAsk && code.length > 0 && !asking && (
          <Button size="sm" variant="secondary" onClick={onAsk}>
            <GitPullRequest />
            {pullRequest ? "Ask again" : "Open a pull request"}
          </Button>
        )}
      </div>
      <p className="text-[12px] text-muted-foreground">
        Files your agent wrote for design tasks. They live in its branch, not on
        the site: Publish doesn't send them. A pull request takes them, with
        this board's brief, screenshots and link.
      </p>
      {pullRequest && (
        <PullRequestStatus board={board.id} pullRequest={pullRequest} />
      )}
      {code.length === 0 ? (
        <p className="text-muted-foreground">None since the last ship.</p>
      ) : (
        <ul className="grid gap-2">
          {code.map((task) => (
            <li
              key={task.taskId}
              className="grid gap-1 rounded-md bg-input px-2.5 py-2"
            >
              <div className="flex flex-wrap items-center gap-2">
                {task.target ? (
                  <PathLink
                    href={`/admin/design/c/${encodeURIComponent(task.target)}?panel=explore`}
                    className="font-[550] text-foreground hover:underline"
                  >
                    {task.targetName}
                  </PathLink>
                ) : (
                  <span className="font-[550] text-foreground">
                    {task.targetName}
                  </span>
                )}
                <Badge variant="neutral">
                  {designTaskStatusLabels[task.status]}
                </Badge>
              </div>
              <ul className="grid gap-0.5 text-[12px]">
                {task.files.map((file) => (
                  <li key={file.path} className="min-w-0 truncate">
                    <code className="text-foreground">{file.path}</code>
                    {file.note && (
                      <span className="text-muted-foreground">
                        {` · ${file.note}`}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ResolvedNotes({ notes }: { notes: ReviewBoard["notes"] }) {
  return (
    <section
      aria-labelledby="board-notes"
      className="grid gap-2 rounded-lg bg-panel p-3 shadow-card"
    >
      <h2 id="board-notes" className="font-[550] text-[13px] text-foreground">
        Notes resolved
      </h2>
      {notes.length === 0 ? (
        <p className="text-muted-foreground">None since the last ship.</p>
      ) : (
        <ul className="grid gap-1.5">
          {notes.map((note) => (
            <li key={note.id}>
              <PathLink
                href={note.path}
                className="grid gap-0.5 rounded-md bg-input px-2.5 py-2 hover:bg-button"
              >
                <span className="text-[11px] text-muted-foreground">
                  {note.componentName} · {note.part} ·{" "}
                  {relativeTime(note.resolvedAt)}
                </span>
                <span className="line-clamp-3 text-foreground">
                  {note.text}
                </span>
              </PathLink>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function History({ board }: { board: ReviewBoard }) {
  return (
    <section
      aria-labelledby="board-history"
      className="grid gap-2 rounded-lg bg-panel p-3 shadow-card"
    >
      <h2 id="board-history" className="font-[550] text-[13px] text-foreground">
        Decisions
      </h2>
      <ol className="grid gap-1.5">
        {board.decisions.map((entry) => (
          <li
            key={entry.id}
            className="grid gap-0.5 rounded-md bg-input px-2.5 py-2"
          >
            <span className="flex flex-wrap items-center gap-1.5 text-[12px]">
              <Badge
                variant={entry.decision === "approved" ? "success" : "warning"}
              >
                {entry.decision === "approved"
                  ? "Approved"
                  : "Changes requested"}
              </Badge>
              <span className="text-muted-foreground">
                {`Version ${entry.version}${entry.by ? ` · ${entry.by.name}` : ""} · ${relativeTime(entry.createdAt)}`}
              </span>
            </span>
            {entry.comment && (
              <span className="whitespace-pre-wrap text-foreground">
                {entry.comment}
              </span>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

function DecisionDialog({
  board,
  decision,
  onClose,
}: {
  board: ReviewBoard;
  decision: "approve" | "request-changes";
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [comment, setComment] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const approve = decision === "approve";
  const submit = async () => {
    if (!approve && !comment.trim()) {
      setError("Say what should change");
      return;
    }
    setPending(true);
    setError(null);
    try {
      await decideReviewBoard(queryClient, board.id, decision, {
        version: board.version,
        comment: comment.trim(),
      });
      onClose();
      toast.success(
        approve ? `Version ${board.version} is approved` : "Changes requested",
        { id: "review-board" },
      );
    } catch (cause) {
      setError(message(cause, "That wasn't saved"));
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
      <DialogContent className="w-[min(460px,calc(100%-32px))] gap-4">
        <div className="grid gap-1">
          <DialogTitle>
            {approve ? `Approve version ${board.version}` : "Request changes"}
          </DialogTitle>
          <DialogDescription>
            {approve
              ? "The approval covers this version only, while every draft stays as it shows. Any later change reads Changed since approval."
              : "Say what should change. The board stays open: update it once the drafts are fixed."}
          </DialogDescription>
        </div>
        <Field label="Comment" optional={approve}>
          <Textarea
            value={comment}
            maxLength={shipLimits.comment}
            rows={4}
            onChange={(event) => setComment(event.target.value)}
          />
        </Field>
        {error && <Feedback error={error} />}
        <DialogFooter>
          <Button variant="secondary" disabled={pending} onClick={onClose}>
            Cancel
          </Button>
          <Button loading={pending} onClick={() => void submit()}>
            {approve ? "Approve" : "Request changes"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function BriefDialog({
  board,
  onClose,
  onSaved,
}: {
  board: ReviewBoard;
  onClose: () => void;
  onSaved: () => void;
}) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState(board.title);
  const [brief, setBrief] = useState(board.brief);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setPending(true);
    setError(null);
    try {
      const saved = await updateReviewBoard(queryClient, board.id, {
        title: title.trim(),
        brief: brief.trim(),
      });
      onClose();
      onSaved();
      toast.success(`Version ${saved.version} saved`, {
        id: "review-board",
        description: "It needs approving again.",
      });
    } catch (cause) {
      setError(message(cause, "The board wasn't saved"));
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
      <DialogContent className="w-[min(520px,calc(100%-32px))] gap-4">
        <div className="grid gap-1">
          <DialogTitle>Edit the brief</DialogTitle>
          <DialogDescription>
            Saving makes a new version, with the drafts as they are now. It
            needs approving again.
          </DialogDescription>
        </div>
        <Field label="Title">
          <Input
            value={title}
            maxLength={shipLimits.title}
            onChange={(event) => setTitle(event.target.value)}
          />
        </Field>
        <Field label="Brief" optional>
          <Textarea
            value={brief}
            rows={6}
            maxLength={shipLimits.brief}
            onChange={(event) => setBrief(event.target.value)}
          />
        </Field>
        {error && <Feedback error={error} />}
        <DialogFooter>
          <Button variant="secondary" disabled={pending} onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={pending}
            disabled={!title.trim()}
            onClick={() => void save()}
          >
            Save version {board.version + 1}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PublishDialog({
  board,
  onClose,
}: {
  board: ReviewBoard;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const going = board.changes.filter(
    (change) => change.status === "same" || change.status === "changed",
  );
  const movedCount = board.changes.filter(
    (change) => change.status === "changed",
  ).length;
  const scheduled = scheduledNote(going);
  const publish = async () => {
    setPending(true);
    setError(null);
    try {
      const result = await shipPublish(queryClient, {
        board: board.id,
        version: board.version,
      });
      onClose();
      toastPublished(result, "review-board");
    } catch (cause) {
      setError(message(cause, "Nothing was published"));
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
      <DialogContent className="w-[min(480px,calc(100%-32px))] gap-4">
        <div className="grid gap-1">
          <DialogTitle>Publish {board.title}</DialogTitle>
          <DialogDescription>
            Each change goes live through its own publish, with a version to
            restore.
          </DialogDescription>
        </div>
        <ul
          aria-label="Changes it publishes"
          className="grid max-h-48 gap-1 overflow-y-auto"
        >
          {going.map((change) => (
            <li
              key={change.ref}
              className="flex items-center gap-2 rounded-md bg-input px-2.5 py-1.5"
            >
              <span className="min-w-0 flex-1 truncate text-foreground">
                {change.label}
              </span>
              <span className="shrink-0 truncate text-(--fr-text-muted)">
                {shipKindLabels[change.kind]}
              </span>
            </li>
          ))}
        </ul>
        {board.review && board.state !== "approved" && (
          <Alert tone="warning">
            {`Version ${board.version} isn't approved. It can still be published: Reviews can make this site publish only approved boards.`}
          </Alert>
        )}
        {movedCount > 0 && (
          <Alert tone="warning">
            {`${plural(movedCount, "draft")} moved since this version: ${movedCount === 1 ? "it goes" : "they go"} live as ${movedCount === 1 ? "it is" : "they are"} now, not as the board shows.`}
          </Alert>
        )}
        {scheduled && (
          <p className="text-[12px] text-muted-foreground">{scheduled}</p>
        )}
        {error && <Feedback error={error} />}
        <DialogFooter>
          <Button variant="secondary" disabled={pending} onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={pending}
            disabled={going.length === 0}
            onClick={() => void publish()}
          >
            Publish {plural(going.length, "change")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
