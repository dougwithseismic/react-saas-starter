import {
  type CommentAnchor,
  decodeMentions,
  type PageComment,
  type PageCommentThread,
} from "@repo/contracts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Avatar,
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Tooltip,
  toast,
} from "@repo/ui";
import { Check, MoreHorizontal, RotateCcw, X } from "lucide-react";
import { type CSSProperties, type Ref, useState } from "react";
import { createPortal } from "react-dom";
import { CommentBody, Composer } from "./composer";
import type { CommentsState, ComposerText } from "./state";

const minute = 60_000;

/** "now", "5m", "3h", "2d", then the date. */
export function ago(iso: string, now = Date.now()) {
  const elapsed = now - Date.parse(iso);
  if (elapsed < minute) return "now";
  if (elapsed < 60 * minute) return `${Math.floor(elapsed / minute)}m`;
  if (elapsed < 24 * 60 * minute)
    return `${Math.floor(elapsed / (60 * minute))}h`;
  if (elapsed < 7 * 24 * 60 * minute)
    return `${Math.floor(elapsed / (24 * 60 * minute))}d`;
  return new Date(iso).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
  });
}

const failed = (what: string) => (error: Error) =>
  toast.error(`${what} didn't save: ${error.message}`);

/** The floating card (a bottom sheet on phones) a thread or new pin opens in. */
function Card({
  label,
  cardRef,
  style,
  sheet,
  onClose,
  children,
}: {
  label: string;
  cardRef?: Ref<HTMLDivElement>;
  style?: CSSProperties;
  sheet: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const card = (
    <div
      ref={cardRef}
      role="dialog"
      aria-label={label}
      style={style}
      data-comment-card=""
      // Focusable, so Escape in a box with text hands the focus here.
      tabIndex={-1}
      className={cn(
        "pointer-events-auto flex flex-col bg-(--fr-popover) text-foreground shadow-popover outline-none",
        sheet
          ? "fixed inset-x-0 bottom-0 z-40 max-h-[70dvh] animate-in-rise rounded-t-2xl pb-[env(safe-area-inset-bottom)]"
          : "absolute top-0 left-0 z-20 max-h-[min(480px,calc(100%-82px))] w-75 animate-in-pop rounded-xl",
      )}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      {children}
    </div>
  );
  // A sheet goes over the whole editor, the canvas toolbar too.
  return sheet ? createPortal(card, document.body) : card;
}

function CommentRow({
  state,
  thread,
  comment,
  first,
}: {
  state: CommentsState;
  thread: PageCommentThread;
  comment: PageComment;
  first: boolean;
}) {
  // The edit box's text while it's open: the comment's, or an edit that
  // didn't save, put back.
  const [editing, setEditing] = useState<ComposerText | null>(null);
  const [confirming, setConfirming] = useState(false);
  const mine = !!state.me && comment.author?.id === state.me.id;
  const pending = comment.id.startsWith("pending-");
  const name = comment.author?.name ?? "Deleted account";
  const replies = thread.comments.length - 1;
  // Mentions of people who are no longer admins come back as words.
  const decode = (body: string) =>
    decodeMentions(
      body,
      [
        ...comment.mentions.filter((entry) => entry.mentionable),
        ...state.people,
      ],
      comment.mentions.filter((entry) => !entry.mentionable),
    );
  // Any admin may delete a resolved thread, or one whose author can't
  // answer any more (the server decides; this only offers it).
  const author = comment.author;
  const orphaned =
    !author ||
    (state.peopleLoaded &&
      !state.people.some((person) => person.id === author.id));
  const othersThread = first && !mine && (!!thread.resolvedAt || orphaned);
  const deleteIt = () =>
    state.actions.remove.mutate(
      { threadId: thread.id, commentId: comment.id },
      {
        onError: failed("The delete"),
        onSuccess: () => {
          if (first) state.openThread(null);
        },
      },
    );
  return (
    <li className={cn("group grid gap-1 px-3 py-2.5", pending && "opacity-60")}>
      <div className="flex items-center gap-2">
        <span aria-hidden className="flex">
          <Avatar name={name} src={comment.author?.image} size="sm" />
        </span>
        <span className="truncate font-[550]">{name}</span>
        <time
          dateTime={comment.createdAt}
          title={new Date(comment.createdAt).toLocaleString()}
          className="shrink-0 text-(--fr-text-muted)"
        >
          {pending ? "Sending…" : ago(comment.createdAt)}
          {comment.editedAt && !pending ? " · edited" : ""}
        </time>
        {(mine || othersThread) && !pending && state.canWrite && !editing && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Comment options"
                className="ml-auto opacity-0 focus-visible:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100 max-md:opacity-100"
              >
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {mine && (
                <DropdownMenuItem
                  onSelect={() => setEditing(decode(comment.body))}
                >
                  Edit
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                className="text-destructive"
                onSelect={() =>
                  first && (replies > 0 || !mine)
                    ? setConfirming(true)
                    : deleteIt()
                }
              >
                {first ? "Delete thread" : "Delete"}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {editing ? (
        <Composer
          label="Edit comment"
          placeholder="Edit your comment"
          people={state.people}
          me={state.me}
          initial={editing}
          saved={decode(comment.body).text}
          submitLabel="Save"
          autoFocus
          onCancel={() => setEditing(null)}
          onSubmit={(body) => {
            setEditing(null);
            if (body !== comment.body)
              state.actions.edit
                .mutateAsync({
                  threadId: thread.id,
                  commentId: comment.id,
                  body,
                })
                .catch((error: Error) => {
                  failed("The edit")(error);
                  // The box opens again with what didn't save.
                  setEditing(decode(body));
                });
          }}
        />
      ) : (
        <div className="pl-7">
          <CommentBody comment={comment} />
        </div>
      )}
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogTitle>Delete this thread?</AlertDialogTitle>
          <AlertDialogDescription>
            {mine ? "The comment" : `${name}'s comment`}
            {replies > 0
              ? ` and its ${replies === 1 ? "reply" : `${replies} replies`} are`
              : " is"}{" "}
            deleted for everyone. This can't be undone.
          </AlertDialogDescription>
          <div className="flex justify-end gap-2.5">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={deleteIt}>
              Delete thread
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}

/** An open thread: its comments, a reply box, resolve and close. */
export function ThreadCard({
  state,
  thread,
  removed,
  sheet,
  cardRef,
  style,
}: {
  state: CommentsState;
  thread: PageCommentThread;
  removed: boolean;
  sheet: boolean;
  cardRef?: Ref<HTMLDivElement>;
  style?: CSSProperties;
}) {
  const close = () => state.openThread(null);
  const resolved = !!thread.resolvedAt;
  const pending = thread.id.startsWith("pending-");
  return (
    <Card
      label={`Comment by ${thread.comments[0]?.author?.name ?? "a deleted account"}`}
      cardRef={cardRef}
      style={style}
      sheet={sheet}
      onClose={close}
    >
      <div className="flex h-10 shrink-0 items-center gap-1 border-border border-b pr-1.5 pl-3">
        <span className="font-[550]">Comment</span>
        {removed && (
          <span className="truncate rounded-sm bg-warning-dimmed px-1.25 text-[11px] text-foreground leading-[18px]">
            on a removed block
          </span>
        )}
        <span className="ml-auto" />
        {state.canWrite && !pending && (
          <Tooltip content={resolved ? "Reopen" : "Resolve"}>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={resolved ? "Reopen" : "Resolve"}
              onClick={() => {
                state.actions.resolve.mutate(
                  { threadId: thread.id, resolved: !resolved },
                  { onError: failed(resolved ? "Reopening" : "Resolving") },
                );
                // A resolved thread leaves the canvas unless they're shown.
                if (!resolved && !state.showResolved) close();
              }}
            >
              {resolved ? <RotateCcw /> : <Check />}
            </Button>
          </Tooltip>
        )}
        <Tooltip content="Close (Esc)">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Close comment"
            onClick={close}
          >
            <X />
          </Button>
        </Tooltip>
      </div>
      {resolved && (
        <p className="border-border border-b bg-(--fr-tint-dimmed) px-3 py-1.5 text-(--fr-text-muted)">
          Resolved{thread.resolvedBy ? ` by ${thread.resolvedBy.name}` : ""}.
        </p>
      )}
      <ul className="min-h-0 flex-1 divide-y divide-border overflow-y-auto overscroll-contain">
        {thread.comments.map((comment, index) => (
          <CommentRow
            key={comment.id}
            state={state}
            thread={thread}
            comment={comment}
            first={index === 0}
          />
        ))}
      </ul>
      {state.canWrite ? (
        <div className="shrink-0 border-border border-t p-2">
          <Composer
            key={thread.id}
            label="Reply"
            placeholder="Reply… (@ to mention)"
            people={state.people}
            me={state.me}
            autoFocus={!sheet}
            onCancel={close}
            onSubmit={(body) => {
              if (pending) return false;
              // A reply that didn't save goes back in the box.
              return state.actions.reply
                .mutateAsync({ threadId: thread.id, body })
                .catch((error: Error) => {
                  failed("The reply")(error);
                  throw error;
                });
            }}
          />
        </div>
      ) : (
        <p className="shrink-0 border-border border-t px-3 py-2 text-(--fr-text-muted)">
          Viewers can read comments. Only admins can reply.
        </p>
      )}
    </Card>
  );
}

/** A pin just dropped: the first comment of a new thread. */
export function DraftCard({
  state,
  anchor,
  sheet,
  cardRef,
  style,
}: {
  state: CommentsState;
  anchor: CommentAnchor;
  sheet: boolean;
  cardRef?: Ref<HTMLDivElement>;
  style?: CSSProperties;
}) {
  const close = () => state.setDraft(null);
  return (
    <Card
      label="New comment"
      cardRef={cardRef}
      style={style}
      sheet={sheet}
      onClose={close}
    >
      <div className="p-2">
        <Composer
          label="Comment"
          placeholder="Add a comment… (@ to mention)"
          people={state.people}
          me={state.me}
          initial={state.draftInitial ?? undefined}
          autoFocus
          onCancel={close}
          onTextChange={(text) => {
            state.draftDirty.current = !!text.trim();
          }}
          onSubmit={(body) => {
            const tempId = `pending-${crypto.randomUUID()}`;
            state.setDraft(null);
            state.openThread({
              id: tempId,
              pageId: state.pageId,
              anchor,
              comments: [],
              resolvedAt: null,
              resolvedBy: null,
              unread: false,
              createdAt: "",
              lastActivityAt: "",
            });
            state.actions.create.mutateAsync({ body, anchor, tempId }).then(
              (thread) => state.saved(tempId, thread),
              (error: Error) => {
                failed("The comment")(error);
                state.openThread(null);
                // The pin comes back with what didn't save.
                state.setDraft(anchor, decodeMentions(body, state.people));
              },
            );
          }}
        />
      </div>
    </Card>
  );
}
