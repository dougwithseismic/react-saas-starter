/*
 * The notes panel (PRD 111): a component's notes, grouped by the part they
 * were pinned on (a Button, a Price card), each group saying when one of
 * its pins is on screen. Open and resolved counts and filters at the top;
 * each note with its number, when, what it says, Reply, Resolve, and Fix
 * with agent, which hands it to the admin's agent as a design task (PRD
 * 109). Once the agent has made something, Ready to review opens compare.
 * Only a person resolves a note. Clear resolved (part B) archives the
 * resolved ones: they leave the panel and its counts, and nothing is
 * deleted.
 */
import {
  type Annotation,
  type AnnotationFilter,
  type AnnotationStatus,
  annotationFilterLabels,
  annotationFilters,
  annotationFixable,
  annotationLimits,
  annotationReviewPath,
  annotationStatusLabels,
  annotationViewLabels,
  type CommentPerson,
  isAppRouteTarget,
  type PageComment,
} from "@repo/contracts";
import { Avatar, Badge, Button, Checkbox, cn, Kbd, toast } from "@repo/ui";
import { useRouter } from "@tanstack/react-router";
import {
  Archive,
  Check,
  MessageSquare,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import {
  type MouseEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { CommentBody, Composer } from "../../editor/comments/composer";
import { ago } from "../../editor/comments/thread";
import { plural } from "../layout";
import { pinTone } from "./layer";
import type { AnnotationActions } from "./queries";

/** Notes a filter shows; All is every note not resolved. */
function shows(
  filter: AnnotationFilter,
  note: Annotation,
  me: string | undefined,
) {
  switch (filter) {
    case "all":
      return note.status !== "resolved";
    case "mine":
      return note.status !== "resolved" && note.comments[0]?.author?.id === me;
    default:
      return note.status === filter;
  }
}

/** A path the server wrote, followed inside the app. */
export function PathLink({
  href,
  className,
  children,
  onFollow,
}: {
  href: string;
  className?: string;
  children: ReactNode;
  onFollow?: () => void;
}) {
  const router = useRouter();
  return (
    <a
      href={href}
      className={className}
      onClick={(event: MouseEvent) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.button)
          return;
        event.preventDefault();
        onFollow?.();
        void router.navigate({ href });
      }}
    >
      {children}
    </a>
  );
}

const failed = (what: string) => (error: Error) =>
  toast.error(`${what} didn't work: ${error.message}`);

export function NotesPanel({
  component,
  notes,
  counts,
  numbers,
  visible,
  openId,
  me,
  canWrite,
  people,
  actions,
  pending,
  annotating,
  onAnnotate,
  onOpen,
}: {
  /** Whose notes these are: Clear resolved archives its resolved ones. */
  component: string;
  notes: readonly Annotation[];
  counts: { open: number; resolved: number };
  numbers: ReadonlyMap<string, number>;
  /** Notes with a pin on screen now. */
  visible: ReadonlySet<string>;
  openId: string | undefined;
  me: { id: string } | null;
  canWrite: boolean;
  people: CommentPerson[];
  actions: AnnotationActions;
  pending: boolean;
  annotating: boolean;
  /** Turns annotate mode on and off; left out where pins can't be made. */
  onAnnotate?: (on: boolean) => void;
  onOpen: (note: Annotation) => void;
}) {
  const [filter, setFilter] = useState<AnnotationFilter>("all");
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const shown = useMemo(
    () => notes.filter((note) => shows(filter, note, me?.id)),
    [notes, filter, me?.id],
  );
  // Grouped by the part they're pinned on, in the order of their numbers.
  const groups = useMemo(() => {
    const byName = new Map<string, Annotation[]>();
    const ordered = [...shown].sort(
      (a, b) => (numbers.get(a.id) ?? 0) - (numbers.get(b.id) ?? 0),
    );
    for (const note of ordered) {
      const name = note.pin.element.name;
      byName.set(name, [...(byName.get(name) ?? []), note]);
    }
    return [...byName].map(([name, list]) => ({ name, notes: list }));
  }, [shown, numbers]);

  // A selection keeps only notes still there and not resolved.
  const live = new Set(
    notes.filter((note) => note.status !== "resolved").map((note) => note.id),
  );
  const picked = [...selected].filter((id) => live.has(id));
  // Fix all sends the notes picked, or else every note shown that the
  // agent hasn't been asked about, up to a batch. Notes on an app route's
  // screen don't go to the agent as tasks.
  const fixable = annotationFixable(component);
  // What the notes are pinned on, for the prompts.
  const noun = isAppRouteTarget(component) ? "screen" : "component";
  const sending = (
    picked.length
      ? picked
      : shown.filter((note) => note.status === "open").map((note) => note.id)
  ).slice(0, annotationLimits.fix);
  const fix = (ids: string[]) =>
    actions.fix.mutate(ids, {
      onSuccess: (result) => {
        setSelected(new Set());
        toast.success(
          result.tasks
            ? `Sent ${result.tasks === 1 ? "1 note" : `${result.tasks} notes`} to your agent`
            : "Your agent already has these notes",
        );
      },
      onError: failed("Sending to your agent"),
    });

  const tally = (each: AnnotationFilter) =>
    notes.filter((note) => shows(each, note, me?.id)).length;
  const clear = () =>
    actions.clear.mutate(component, {
      onSuccess: ({ cleared }) =>
        toast.success(
          cleared
            ? `Cleared ${plural(cleared, "resolved note")}`
            : "No resolved notes to clear",
        ),
      onError: failed("Clearing resolved notes"),
    });

  return (
    <div className="grid gap-3 pb-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-muted-foreground">
          <span className="text-foreground tabular-nums">{counts.open}</span>{" "}
          open ·{" "}
          <span
            data-testid="resolved-count"
            className="text-foreground tabular-nums"
          >
            {counts.resolved}
          </span>{" "}
          resolved
        </p>
        {canWrite && counts.resolved > 0 && (
          <Button
            size="sm"
            variant="ghost"
            disabled={actions.clear.isPending}
            title="Archive the resolved notes: nothing is deleted"
            onClick={clear}
          >
            <Archive />
            Clear resolved
          </Button>
        )}
        {canWrite && fixable && (
          <Button
            size="sm"
            className="ml-auto"
            disabled={!sending.length || actions.fix.isPending}
            onClick={() => fix(sending)}
          >
            <Sparkles />
            Fix all with agent
            {picked.length > 0 && (
              <span className="tabular-nums">· {picked.length}</span>
            )}
          </Button>
        )}
      </div>
      <fieldset className="flex flex-wrap gap-1">
        <legend className="sr-only">Show</legend>
        {annotationFilters.map((each) => (
          <Button
            key={each}
            size="sm"
            variant={filter === each ? "tinted" : "ghost"}
            aria-pressed={filter === each}
            onClick={() => setFilter(each)}
            className="h-8"
          >
            {annotationFilterLabels[each]}
            <span className="text-(--fr-text-muted) tabular-nums">
              {tally(each)}
            </span>
          </Button>
        ))}
      </fieldset>
      {onAnnotate && (
        <Button
          variant={annotating ? "tinted" : "secondary"}
          aria-pressed={annotating}
          onClick={() => onAnnotate(!annotating)}
          className="h-10 justify-start"
        >
          <MessageSquare />
          {annotating
            ? `Click the ${noun} to pin a note`
            : `Pin a note on the ${noun}`}
          <Kbd className="ml-auto">A</Kbd>
        </Button>
      )}
      {!pending && !groups.length && (
        <p className="py-4 text-center text-muted-foreground">
          {notes.length
            ? "No notes here."
            : canWrite
              ? `No notes yet. Pin one on any part of the ${noun}.`
              : "No notes yet."}
        </p>
      )}
      {groups.map((group) => {
        const onScreen = group.notes.some((note) => visible.has(note.id));
        return (
          <section
            key={group.name}
            data-note-group={group.name}
            aria-label={`${group.name}: ${group.notes.length} ${group.notes.length === 1 ? "note" : "notes"}`}
            className="grid gap-1"
          >
            <h3 className="flex items-center gap-2 px-1 font-[550] text-[12px]">
              <span className="truncate">{group.name}</span>
              {onScreen && <Badge variant="success">On screen</Badge>}
              <span className="ml-auto text-(--fr-text-muted) tabular-nums">
                {group.notes.length}
              </span>
            </h3>
            <ol className="grid gap-1">
              {group.notes.map((note) => (
                <NoteItem
                  key={note.id}
                  note={note}
                  number={numbers.get(note.id) ?? 0}
                  open={openId === note.id}
                  me={me}
                  canWrite={canWrite}
                  fixable={fixable}
                  people={people}
                  actions={actions}
                  selected={selected.has(note.id)}
                  onSelect={(on) =>
                    setSelected((now) => {
                      const next = new Set(now);
                      if (on) next.add(note.id);
                      else next.delete(note.id);
                      return next;
                    })
                  }
                  onOpen={() => onOpen(note)}
                  onFix={() => fix([note.id])}
                />
              ))}
            </ol>
          </section>
        );
      })}
    </div>
  );
}

/** A note's status as a badge, as Explore shows a task's. */
const statusBadge = {
  waiting: "warning",
  in_progress: "tint",
  ready: "success",
  resolved: "neutral",
} as const;

function StatusChip({ status }: { status: AnnotationStatus }) {
  if (status === "open") return null;
  return (
    <Badge
      data-status={status}
      variant={statusBadge[status]}
      className="font-[550] text-[10px]"
    >
      {annotationStatusLabels[status]}
    </Badge>
  );
}

function Byline({ comment }: { comment: PageComment }) {
  // Through the comment's own author, as a page's comments show it.
  const name = comment.author?.name ?? "Deleted account";
  return (
    <>
      <span aria-hidden className="flex">
        <Avatar name={name} src={comment.author?.image} size="sm" />
      </span>
      <span className="truncate font-[550]">{name}</span>
      <time
        dateTime={comment.createdAt}
        title={new Date(comment.createdAt).toLocaleString()}
        className="shrink-0 text-(--fr-text-muted)"
      >
        {ago(comment.createdAt)}
      </time>
    </>
  );
}

function NoteItem({
  note,
  number,
  open,
  me,
  canWrite,
  fixable,
  people,
  actions,
  selected,
  onSelect,
  onOpen,
  onFix,
}: {
  note: Annotation;
  number: number;
  open: boolean;
  me: { id: string } | null;
  canWrite: boolean;
  fixable: boolean;
  people: CommentPerson[];
  actions: AnnotationActions;
  selected: boolean;
  onSelect: (on: boolean) => void;
  onOpen: () => void;
  onFix: () => void;
}) {
  const [replying, setReplying] = useState(false);
  const item = useRef<HTMLLIElement>(null);
  const [first, ...replies] = note.comments;
  const resolved = note.status === "resolved";
  // The note opened from its pin, brought into view in the panel.
  useEffect(() => {
    if (open) item.current?.scrollIntoView({ block: "nearest" });
  }, [open]);
  if (!first) return null;
  const where = [
    note.pin.view === "map" || note.pin.view === "page"
      ? `on the ${annotationViewLabels[note.pin.view]}`
      : null,
    note.pin.state,
    note.pin.view === "map" ? null : `${note.pin.width} px`,
    note.pin.theme === "dark" ? "dark" : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <li
      ref={item}
      data-note={note.id}
      aria-current={open || undefined}
      className={cn(
        "grid gap-1.5 rounded-lg p-2 ring-1 ring-transparent",
        open ? "bg-tint-dimmed ring-tint" : "hover:bg-button",
        resolved && "opacity-75",
      )}
    >
      <div className="flex min-w-0 items-center gap-1.5">
        {canWrite && fixable && !resolved && (
          // A thumb's width to tap, around a small box.
          <span className="-my-2 -ml-1 grid size-9 shrink-0 place-items-center">
            <Checkbox
              aria-label={`Select note ${number}`}
              checked={selected}
              onCheckedChange={(value) => onSelect(value === true)}
              className="relative size-4 after:absolute after:-inset-2.5 after:content-['']"
            />
          </span>
        )}
        <button
          type="button"
          onClick={onOpen}
          aria-label={`Open note ${number}`}
          className="flex min-w-0 flex-1 items-center gap-1.5 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span
            className={cn(
              "grid size-5 shrink-0 place-items-center rounded-full font-[650] text-[10px] tabular-nums",
              pinTone[note.status],
            )}
          >
            {number}
          </span>
          <Byline comment={first} />
          {note.unread && (
            <span className="size-1.5 shrink-0 rounded-full bg-tint">
              <span className="sr-only">Unread</span>
            </span>
          )}
        </button>
        <StatusChip status={note.status} />
      </div>
      <div className="grid gap-1 pl-1">
        <CommentBody comment={first} />
        <span className="font-mono text-(--fr-text-muted) text-[10px]">
          {where}
          {note.variant ? " · variant" : ""}
        </span>
      </div>
      {replies.length > 0 &&
        (open ? (
          <ol className="grid gap-2 border-border border-l-2 pl-2.5">
            {replies.map((reply) => (
              <li key={reply.id} className="grid gap-0.5">
                <div className="flex min-w-0 items-center gap-1.5">
                  <Byline comment={reply} />
                </div>
                <CommentBody comment={reply} />
              </li>
            ))}
          </ol>
        ) : (
          <button
            type="button"
            onClick={onOpen}
            className="justify-self-start pl-1 text-(--fr-text-muted) hover:text-foreground"
          >
            {replies.length === 1 ? "1 reply" : `${replies.length} replies`}
          </button>
        ))}
      {note.status === "ready" && (
        <Button
          asChild
          size="sm"
          variant="tinted"
          className="justify-self-start"
        >
          <PathLink href={annotationReviewPath(note)}>Ready to review</PathLink>
        </Button>
      )}
      {canWrite && (
        <div className="flex flex-wrap items-center gap-1">
          {!resolved && (
            <Button
              size="sm"
              variant="ghost"
              aria-expanded={replying}
              onClick={() => setReplying(!replying)}
            >
              Reply
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            disabled={actions.resolve.isPending}
            aria-label={
              resolved ? `Reopen note ${number}` : `Resolve note ${number}`
            }
            onClick={() =>
              actions.resolve.mutate(
                { id: note.id, resolved: !resolved },
                { onError: failed(resolved ? "Reopening" : "Resolving") },
              )
            }
          >
            {resolved ? <RotateCcw /> : <Check />}
            {resolved ? "Reopen" : "Resolve"}
          </Button>
          {fixable && note.status === "open" && (
            <Button
              size="sm"
              variant="secondary"
              className="ml-auto"
              disabled={actions.fix.isPending}
              onClick={onFix}
            >
              <Sparkles />
              Fix with agent
            </Button>
          )}
        </div>
      )}
      {replying && (
        <Composer
          label={`Reply to note ${number}`}
          placeholder="Reply"
          people={people}
          me={me}
          autoFocus
          submitLabel="Send reply"
          onSubmit={(body) =>
            actions.reply
              .mutateAsync({ id: note.id, body })
              .then(() => setReplying(false))
              .catch((error: Error) => {
                failed("The reply")(error);
                throw error;
              })
          }
          onCancel={() => setReplying(false)}
        />
      )}
    </li>
  );
}
