import { commentText, type PageCommentThread } from "@repo/contracts";
import { Avatar, Button, cn, Kbd, SidePanel, Switch, Tooltip } from "@repo/ui";
import { MessageCircle, X } from "lucide-react";
import { useId, useState } from "react";
import { createPortal } from "react-dom";
import { viewports } from "../viewports";
import { type CommentsState, shownThreads } from "./state";
import { ago } from "./thread";

/** The comment tool beside Select in the canvas toolbar. */
export function CommentTool({ state }: { state: CommentsState }) {
  if (!state.enabled) return null;
  // Viewers can't read threads off, so they're never marked unread.
  const unread = state.canWrite
    ? state.threads.filter((thread) => thread.unread && !thread.resolvedAt)
        .length
    : 0;
  return (
    <Tooltip content="Comment (C)" side="top">
      <Button
        variant="ghost"
        size="icon"
        aria-label={unread ? `Comment, ${unread} unread` : "Comment"}
        aria-pressed={state.mode}
        data-state={state.mode ? "on" : undefined}
        onClick={() => state.setMode(!state.mode)}
      >
        <MessageCircle />
        {unread > 0 && (
          <span
            aria-hidden
            className="absolute top-1 right-1 size-1.5 rounded-full bg-tint"
          />
        )}
      </Button>
    </Tooltip>
  );
}

function ThreadRow({
  state,
  thread,
  onOpen,
}: {
  state: CommentsState;
  thread: PageCommentThread;
  onOpen?: () => void;
}) {
  const first = thread.comments[0];
  if (!first) return null;
  const name = first.author?.name ?? "Deleted account";
  const replies = thread.comments.length - 1;
  const elsewhere = thread.anchor.breakpoint !== state.viewportId;
  const breakpoint = viewports.find(
    (item) => item.id === thread.anchor.breakpoint,
  );
  const active = thread.id === state.openId;
  const text = commentText(
    first.body,
    new Map(first.mentions.map((entry) => [entry.id, entry.name])),
  );
  return (
    <li>
      <button
        type="button"
        aria-current={active || undefined}
        onClick={() => {
          state.openThread(thread, true);
          onOpen?.();
        }}
        className={cn(
          "grid w-full gap-1 rounded-lg px-2 py-2 text-left outline-none transition-colors hover:bg-button focus-visible:ring-2 focus-visible:ring-tint",
          active && "bg-button",
          thread.resolvedAt && "opacity-60",
        )}
      >
        <span className="flex items-center gap-2">
          <span aria-hidden className="flex">
            <Avatar name={name} src={first.author?.image} size="sm" />
          </span>
          <span className="truncate font-[550] text-foreground">{name}</span>
          <span className="shrink-0 text-(--fr-text-muted)">
            {ago(thread.lastActivityAt)}
          </span>
          {thread.unread && state.canWrite && (
            <span className="ml-auto size-2 shrink-0 rounded-full bg-tint">
              <span className="sr-only">Unread</span>
            </span>
          )}
        </span>
        <span className="line-clamp-2 pl-7 text-foreground leading-[1.5]">
          {text}
        </span>
        <span className="flex flex-wrap items-center gap-x-2 pl-7 text-(--fr-text-muted)">
          {replies > 0 && (
            <span>
              {replies} {replies === 1 ? "reply" : "replies"}
            </span>
          )}
          {elsewhere && breakpoint && <span>On {breakpoint.label}</span>}
          {thread.resolvedAt && <span>Resolved</span>}
        </span>
      </button>
    </li>
  );
}

function ThreadList({
  state,
  onOpen,
}: {
  state: CommentsState;
  onOpen?: () => void;
}) {
  const toggle = useId();
  const shown = shownThreads(state).sort((a, b) =>
    b.lastActivityAt.localeCompare(a.lastActivityAt),
  );
  const open = state.threads.filter((thread) => !thread.resolvedAt).length;
  const resolved = state.threads.length - open;
  return (
    <>
      <div className="flex items-center justify-between gap-2 px-1.25 pb-2">
        <label htmlFor={toggle} className="text-(--fr-text-muted)">
          Show resolved{resolved > 0 ? ` (${resolved})` : ""}
        </label>
        <Switch
          id={toggle}
          checked={state.showResolved}
          onCheckedChange={state.setShowResolved}
        />
      </div>
      {state.loading ? (
        <p className="px-1.25 text-(--fr-text-muted)">Loading comments…</p>
      ) : state.error ? (
        <p role="alert" className="px-1.25 text-destructive">
          Comments didn't load: {state.error.message}
        </p>
      ) : shown.length === 0 ? (
        <div className="grid gap-2 rounded-xl border border-(--fr-card-border) border-dashed px-3 py-5 text-center">
          <MessageCircle className="mx-auto size-4 text-(--fr-text-muted)" />
          {open === 0 && resolved > 0 ? (
            <p className="text-(--fr-text-muted) leading-[1.6]">
              Every comment is resolved. Turn on Show resolved to read them.
            </p>
          ) : state.canWrite ? (
            <p className="text-(--fr-text-muted) leading-[1.6]">
              No comments yet.{" "}
              {state.mode ? "Click" : "Turn on comments and click"} anywhere on
              the page to pin one to that spot. Type @ to mention a teammate;
              they get an email.
            </p>
          ) : (
            <p className="text-(--fr-text-muted) leading-[1.6]">
              No comments yet. Admins pin them on the page; you can read them
              here.
            </p>
          )}
        </div>
      ) : (
        <ul className="grid gap-0.5">
          {shown.map((thread) => (
            <ThreadRow
              key={thread.id}
              state={state}
              thread={thread}
              onOpen={onOpen}
            />
          ))}
        </ul>
      )}
    </>
  );
}

/** The right panel in comment mode: the page's threads. */
export function CommentsPanel({ state }: { state: CommentsState }) {
  return (
    <SidePanel
      side="right"
      aria-label="Comments"
      className="max-[1023px]:hidden"
    >
      <div className="flex h-12.75 shrink-0 items-center justify-between pl-1.25">
        <span className="font-[550] text-foreground">Comments</span>
        <Tooltip content="Leave comments (Esc)">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Leave comments"
            onClick={() => state.setMode(false)}
          >
            <X />
          </Button>
        </Tooltip>
      </div>
      <ThreadList state={state} />
      {state.canWrite && (
        <p className="mt-auto px-1.25 py-3 text-(--fr-text-muted) leading-[1.6]">
          <Kbd>C</Kbd> turns comments on and off; <Kbd>Esc</Kbd> closes a
          thread.
        </p>
      )}
    </SidePanel>
  );
}

/**
 * Narrower windows have no right panel: in comment mode, a button over the
 * canvas opens the threads in a sheet instead.
 */
export function CommentsSheet({ state }: { state: CommentsState }) {
  const [open, setOpen] = useState(false);
  if (!state.enabled || !state.mode || state.draft || state.openId) return null;
  const count = state.threads.filter((thread) => !thread.resolvedAt).length;
  return (
    <div className="min-[1024px]:hidden">
      <Button
        variant="outline"
        size="sm"
        className="pointer-events-auto absolute top-2.5 left-2.5 z-10"
        // Pins keep clear of it (layer.tsx).
        data-canvas-chrome=""
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <MessageCircle />
        {count === 1 ? "1 comment" : `${count} comments`}
      </Button>
      {open &&
        // Over the whole editor, the canvas toolbar too.
        createPortal(
          <div
            role="dialog"
            aria-label="Comments"
            className="pointer-events-auto fixed inset-x-0 bottom-0 z-40 flex max-h-[60dvh] animate-in-rise flex-col rounded-t-2xl bg-(--fr-popover) px-2.5 pb-[max(10px,env(safe-area-inset-bottom))] shadow-popover"
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.stopPropagation();
                setOpen(false);
              }
            }}
          >
            <div className="flex h-11 shrink-0 items-center justify-between pl-1.25">
              <span className="font-[550] text-foreground">Comments</span>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Close comments"
                onClick={() => setOpen(false)}
              >
                <X />
              </Button>
            </div>
            <div className="min-h-0 overflow-y-auto overscroll-contain">
              <ThreadList state={state} onOpen={() => setOpen(false)} />
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
