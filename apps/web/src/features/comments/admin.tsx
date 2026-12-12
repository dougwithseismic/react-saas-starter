/*
 * Admin → Comments (PRD 101, part B): the queue of held and reported
 * comments on lessons and posts, longest waiting first; every comment with
 * filters, newest first; and how comments run. Each comment's actions are
 * one key away once it has focus (A approve, H hide or show, L leave it up,
 * P pin, D delete, J and K to move), and mutes are the community's own,
 * everywhere. The server audits every action.
 */
import {
  type AdminComment,
  type CommentAction,
  type CommentSettings,
  commentHoldLabels,
  type commentPostAudiences,
  communityReportReasonLabels,
  memberCommentLimits,
} from "@repo/contracts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Field,
  Input,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsCard,
  SettingsPage,
  Switch,
  toast,
} from "@repo/ui";
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { ChevronDown } from "lucide-react";
import { type KeyboardEvent, useId, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { ListToolbar } from "../admin/list";
import { TagInput, useReadOnly } from "../store/admin/shared";
import {
  adminCommentsOptions,
  commentSettingsOptions,
  moderateComment,
  muteCommenter,
  refreshComments,
  saveCommentSettings,
  unmuteCommenter,
} from "./queries";
import type { AdminCommentsSearch } from "./search";

const allFilter = "__all__";

const when = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});
const day = (at: string) =>
  new Date(at).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
  });

const stateLabels = {
  held: "Waiting for approval",
  published: "Published",
  hidden: "Hidden",
  deleted: "Deleted",
} as const;
const stateVariants = {
  held: "warning",
  published: "success",
  hidden: "destructive",
  deleted: "neutral",
} as const;
const actionDone: Record<CommentAction, string> = {
  approve: "Approved",
  hide: "Hidden",
  unhide: "Shown again",
  delete: "Deleted",
  dismiss: "Left up; its reports are closed",
  pin: "Pinned",
  unpin: "Unpinned",
};

export default function AdminCommentsPage() {
  const search = useSearch({ from: "/admin/comments" });
  const navigate = useNavigate({ from: "/admin/comments" });
  const view = search.view ?? "queue";
  const go = (next: Partial<AdminCommentsSearch>) =>
    void navigate({ search: (prev) => ({ ...prev, ...next }) });
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ListToolbar
        title="Comments"
        titleOnPhones={false}
        search={view === "all" ? search.q : undefined}
        searchLabel="Search comments"
        onSearch={view === "all" ? (q) => go({ q: q || undefined }) : undefined}
      >
        <Segmented
          type="single"
          aria-label="Show"
          className="w-auto"
          value={view}
          onValueChange={(value) =>
            value &&
            void navigate({
              search: {
                view: value === "queue" ? undefined : (value as "all"),
              },
            })
          }
        >
          <SegmentedItem value="queue" className="px-2.5">
            Queue
          </SegmentedItem>
          <SegmentedItem value="all" className="px-2.5">
            All
          </SegmentedItem>
          <SegmentedItem value="settings" className="px-2.5">
            Settings
          </SegmentedItem>
        </Segmented>
      </ListToolbar>
      <div className="min-h-0 flex-1 overflow-auto">
        {view === "settings" ? (
          <SettingsView />
        ) : (
          <ListView view={view} search={search} go={go} />
        )}
      </div>
    </div>
  );
}

function ListView({
  view,
  search,
  go,
}: {
  view: "queue" | "all";
  search: AdminCommentsSearch;
  go: (next: Partial<AdminCommentsSearch>) => void;
}) {
  const filters =
    view === "all"
      ? { view, state: search.state, kind: search.kind, q: search.q }
      : { view };
  const list = useInfiniteQuery(adminCommentsOptions(filters));
  const items = list.data?.pages.flatMap((page) => page.items) ?? [];
  const waiting = list.data?.pages[0]?.waiting;
  const filtered =
    view === "all" && !!(search.state || search.kind || search.q);
  return (
    <div className="mx-auto grid w-full max-w-200 gap-4 px-5 pt-5 pb-20 max-sm:px-3">
      {view === "queue" ? (
        <p className="text-muted-foreground leading-[1.6]">
          {waiting && waiting.held + waiting.reported > 0
            ? `${waiting.held} held for approval, ${waiting.reported} reported. `
            : ""}
          Focus a comment for its keys: A approve, H hide or show, L leave it
          up, P pin, D delete, J and K to move.
        </p>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Select
            value={search.state ?? allFilter}
            onValueChange={(value) =>
              go({
                state:
                  value === allFilter
                    ? undefined
                    : (value as AdminCommentsSearch["state"]),
              })
            }
          >
            <SelectTrigger aria-label="State" className="w-auto min-w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={allFilter}>Every state</SelectItem>
              <SelectItem value="reported">Reported</SelectItem>
              {(Object.keys(stateLabels) as (keyof typeof stateLabels)[]).map(
                (state) => (
                  <SelectItem key={state} value={state}>
                    {stateLabels[state]}
                  </SelectItem>
                ),
              )}
            </SelectContent>
          </Select>
          <Select
            value={search.kind ?? allFilter}
            onValueChange={(value) =>
              go({
                kind:
                  value === allFilter
                    ? undefined
                    : (value as AdminCommentsSearch["kind"]),
              })
            }
          >
            <SelectTrigger aria-label="Where" className="w-auto min-w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={allFilter}>Lessons and posts</SelectItem>
              <SelectItem value="lesson">Lessons</SelectItem>
              <SelectItem value="post">Posts</SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}
      {list.isPending ? (
        <Loading />
      ) : list.isError ? (
        <QueryError error={list.error} retry={() => list.refetch()} />
      ) : items.length === 0 ? (
        <p className="rounded-lg border border-border border-dashed p-6 text-center text-muted-foreground">
          {view === "queue"
            ? "Nothing waiting. Held and reported comments show here."
            : filtered
              ? "No comments match."
              : "No comments yet. They show here once members comment on a lesson or post."}
        </p>
      ) : (
        <ol className="grid gap-3" aria-label="Comments">
          {items.map((item) => (
            <li key={item.id}>
              <Row item={item} />
            </li>
          ))}
        </ol>
      )}
      {list.hasNextPage && (
        <Button
          variant="secondary"
          className="justify-self-center"
          loading={list.isFetchingNextPage}
          onClick={() => void list.fetchNextPage()}
        >
          Load more
        </Button>
      )}
    </div>
  );
}

/** Moves focus to the comment card before or after this one. */
function focusSibling(from: HTMLElement, step: 1 | -1) {
  const cards = [
    ...document.querySelectorAll<HTMLElement>("[data-admin-comment]"),
  ];
  cards[cards.indexOf(from) + step]?.focus();
}

function Row({ item }: { item: AdminComment }) {
  const client = useQueryClient();
  const readOnly = useReadOnly();
  const [deleting, setDeleting] = useState(false);
  const act = useMutation({
    mutationFn: (action: CommentAction) => moderateComment(item.id, action),
    onSuccess: (_, action) => {
      toast.success(actionDone[action]);
      refreshComments(client);
    },
    onError: (failure) => toast.error(failure.message),
  });
  const mute = useMutation({
    mutationFn: (days: number | null | "lift") =>
      days === "lift"
        ? unmuteCommenter(item.author.id)
        : muteCommenter(item.author.id, { days }),
    onSuccess: (_, days) => {
      toast.success(
        days === "lift"
          ? `${item.author.name} can comment again`
          : `${item.author.name} is muted ${days === null ? "for good" : days === 1 ? "for a day" : "for a week"}`,
      );
      refreshComments(client);
    },
    onError: (failure) => toast.error(failure.message),
  });
  const live = item.state !== "deleted";
  const can = {
    approve: item.state === "held",
    hide: live,
    dismiss: !!item.reports && live,
    pin: !item.parentId && item.state === "published",
    delete: live,
  };
  const busy = readOnly || act.isPending;
  const onKey = (event: KeyboardEvent<HTMLElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if ((event.target as HTMLElement).closest("input, textarea, select"))
      return;
    const key = event.key.toLowerCase();
    if (key === "j" || key === "k") {
      event.preventDefault();
      focusSibling(event.currentTarget, key === "j" ? 1 : -1);
      return;
    }
    if (busy) return;
    const action: CommentAction | null =
      key === "a" && can.approve
        ? "approve"
        : key === "h" && can.hide
          ? item.state === "hidden"
            ? "unhide"
            : "hide"
          : key === "l" && can.dismiss
            ? "dismiss"
            : key === "p" && can.pin
              ? item.pinned
                ? "unpin"
                : "pin"
              : null;
    if (action) {
      event.preventDefault();
      act.mutate(action);
    } else if (key === "d" && can.delete) {
      event.preventDefault();
      setDeleting(true);
    }
  };
  return (
    <article
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a card takes focus for its keys
      tabIndex={0}
      data-admin-comment=""
      aria-label={`${item.author.name} on ${item.target.title}`}
      onKeyDown={onKey}
      className="grid min-w-0 gap-2.5 rounded-lg border border-border bg-card p-3.5 outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-[550] text-foreground">{item.author.name}</span>
        <span className="min-w-0 break-all text-muted-foreground">
          {item.author.email}
        </span>
        {item.author.muted && (
          <Badge variant="warning">
            {item.author.muted.until
              ? `Muted until ${day(item.author.muted.until)}`
              : "Muted for good"}
          </Badge>
        )}
        <span className="text-muted-foreground">
          {when.format(new Date(item.createdAt))}
        </span>
      </div>
      <p className="text-muted-foreground">
        {item.parentId ? "A reply on the " : "On the "}
        {item.target.kind === "lesson" ? "lesson " : "post "}
        <a
          href={`${item.target.href}#comment-${item.id}`}
          target="_blank"
          rel="noreferrer"
          className="text-tint hover:underline"
        >
          {item.target.title}
        </a>
      </p>
      <div className="flex flex-wrap gap-1.5">
        <Badge variant={stateVariants[item.state]}>
          {stateLabels[item.state]}
        </Badge>
        {item.heldWhy && item.state === "held" && (
          <Badge variant="neutral">{commentHoldLabels[item.heldWhy]}</Badge>
        )}
        {item.pinned && <Badge variant="tint">Pinned</Badge>}
        {item.reports && (
          <Badge variant="destructive">
            {item.reports.count === 1
              ? "1 report"
              : `${item.reports.count} reports`}
            {": "}
            {item.reports.reasons
              .map((reason) => communityReportReasonLabels[reason])
              .join(", ")}
          </Badge>
        )}
      </div>
      {item.body && (
        <p className="whitespace-pre-wrap break-words text-foreground leading-[1.6]">
          {item.body}
        </p>
      )}
      {item.reports && item.reports.notes.length > 0 && (
        <ul className="grid gap-1 border-border border-l-2 pl-3 text-muted-foreground">
          {item.reports.notes.map((note, index) => (
            // Notes have no ids of their own, and never reorder.
            // biome-ignore lint/suspicious/noArrayIndexKey: see above
            <li key={index}>“{note}”</li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-1.5">
        {can.approve && (
          <Button
            variant="primary"
            disabled={busy}
            onClick={() => act.mutate("approve")}
          >
            Approve
          </Button>
        )}
        {can.hide && (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() =>
              act.mutate(item.state === "hidden" ? "unhide" : "hide")
            }
          >
            {item.state === "hidden" ? "Show" : "Hide"}
          </Button>
        )}
        {can.dismiss && (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => act.mutate("dismiss")}
          >
            Leave it up
          </Button>
        )}
        {can.pin && (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => act.mutate(item.pinned ? "unpin" : "pin")}
          >
            {item.pinned ? "Unpin" : "Pin"}
          </Button>
        )}
        {can.delete && (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => setDeleting(true)}
          >
            Delete
          </Button>
        )}
        {item.author.muted ? (
          <Button
            variant="secondary"
            disabled={readOnly || mute.isPending}
            onClick={() => mute.mutate("lift")}
          >
            Unmute
          </Button>
        ) : (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="secondary"
                className="gap-1"
                disabled={readOnly || mute.isPending}
              >
                Mute
                <ChevronDown className="size-2! text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem onSelect={() => mute.mutate(1)}>
                For a day
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => mute.mutate(7)}>
                For a week
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => mute.mutate(null)}>
                For good
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent>
          <AlertDialogTitle>Delete this comment?</AlertDialogTitle>
          <AlertDialogDescription>
            Nobody sees it again, its author included. Replies to it stay, under
            “Deleted”.
          </AlertDialogDescription>
          <div className="flex justify-end gap-2.5">
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction onClick={() => act.mutate("delete")}>
              Delete
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </article>
  );
}

/* Settings ---------------------------------------------------------------- */

function SettingsView() {
  const settings = useQuery(commentSettingsOptions);
  if (settings.isPending) return <Loading />;
  if (settings.isError)
    return (
      <div className="p-5">
        <QueryError error={settings.error} retry={() => settings.refetch()} />
      </div>
    );
  return <SettingsForm saved={settings.data} />;
}

const numberOr = (text: string, fallback: number) => {
  const value = Number(text);
  return text.trim() && Number.isInteger(value) ? value : fallback;
};

function SettingsForm({ saved }: { saved: CommentSettings }) {
  const client = useQueryClient();
  const readOnly = useReadOnly();
  const ids = {
    enabled: useId(),
    hold: useId(),
    words: useId(),
    days: useId(),
    count: useId(),
    minutes: useId(),
  };
  const [draft, setDraft] = useState(saved);
  const set = <K extends keyof CommentSettings>(
    key: K,
    value: CommentSettings[K],
  ) => setDraft((current) => ({ ...current, [key]: value }));
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const save = useMutation({
    mutationFn: () => saveCommentSettings(draft),
    onSuccess: (next) => {
      client.setQueryData(commentSettingsOptions.queryKey, next);
      setDraft(next);
      refreshComments(client);
      toast.success("Saved");
    },
    onError: (failure) => toast.error(failure.message),
  });
  return (
    <SettingsPage
      title="Comment settings"
      description="Members comment under course lessons and newsletter posts. Each course and post has its own switch too, in its settings."
    >
      <form
        className="grid gap-7.5"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <fieldset disabled={readOnly} className="contents">
          <legend className="sr-only">Comment settings</legend>
          <SettingsCard find="comment.enabled" title="Who comments">
            <span className="flex items-center gap-2.5">
              <Switch
                id={ids.enabled}
                checked={draft.enabled}
                onCheckedChange={(on) => set("enabled", on)}
              />
              <label htmlFor={ids.enabled} className="text-foreground">
                Comments on lessons and posts
              </label>
            </span>
            <div className="grid gap-2">
              <span className="text-foreground">On posts</span>
              <Segmented
                type="single"
                aria-label="Who comments on posts"
                value={draft.posts}
                onValueChange={(value) =>
                  value &&
                  set("posts", value as (typeof commentPostAudiences)[number])
                }
              >
                <SegmentedItem value="members">Anyone signed in</SegmentedItem>
                <SegmentedItem value="paid">
                  Members on a paid plan
                </SegmentedItem>
              </Segmented>
              <p className="text-[12px] text-muted-foreground">
                On lessons, whoever can open the lesson. Everyone needs a
                confirmed email address.
              </p>
            </div>
          </SettingsCard>
          <SettingsCard
            find="comment.moderation"
            title="Moderation"
            description="Held comments wait in the queue, seen only by their author and admins, and admins hear about each one in their alerts."
          >
            <span className="flex items-center gap-2.5">
              <Switch
                id={ids.hold}
                checked={draft.holdFirst}
                onCheckedChange={(on) => set("holdFirst", on)}
              />
              <label htmlFor={ids.hold} className="text-foreground">
                Hold a member's first comment for approval
              </label>
            </span>
            <Field
              find="comment.blockedWords"
              label="Blocked words"
              htmlFor={ids.words}
              optional
              hint="A comment with one of these, as a whole word, waits for approval. Press Enter or a comma after each."
            >
              <TagInput
                id={ids.words}
                values={draft.blockedWords}
                onChange={(words) => set("blockedWords", words)}
                label="word"
                placeholder="Add a word"
                max={memberCommentLimits.blockedWords}
                maxLength={memberCommentLimits.blockedWord}
                disabled={readOnly}
              />
            </Field>
            <Field
              find="comment.linkHoldDays"
              label="Hold links from accounts younger than"
              htmlFor={ids.days}
              hint="Days. 0 never holds a comment for its links."
            >
              <Input
                id={ids.days}
                type="number"
                inputMode="numeric"
                min={0}
                max={memberCommentLimits.linkHoldDays}
                className="max-w-30"
                value={String(draft.linkHoldDays)}
                onChange={(event) =>
                  set(
                    "linkHoldDays",
                    numberOr(event.target.value, draft.linkHoldDays),
                  )
                }
              />
            </Field>
            <div data-find="comment.rate" className="grid gap-2">
              <span className="text-foreground">Slow down busy commenters</span>
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor={ids.count} className="sr-only">
                  Comments
                </label>
                <Input
                  id={ids.count}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={memberCommentLimits.rateCount}
                  className="w-20"
                  value={String(draft.rateCount)}
                  onChange={(event) =>
                    set(
                      "rateCount",
                      numberOr(event.target.value, draft.rateCount),
                    )
                  }
                />
                <span className="text-muted-foreground">comments in</span>
                <label htmlFor={ids.minutes} className="sr-only">
                  Minutes
                </label>
                <Input
                  id={ids.minutes}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={memberCommentLimits.rateMinutes}
                  className="w-20"
                  value={String(draft.rateMinutes)}
                  onChange={(event) =>
                    set(
                      "rateMinutes",
                      numberOr(event.target.value, draft.rateMinutes),
                    )
                  }
                />
                <span className="text-muted-foreground">minutes</span>
              </div>
              <p className="text-[12px] text-muted-foreground">
                The most one member posts in that time; admins, teachers and
                authors aren't limited.
              </p>
            </div>
          </SettingsCard>
        </fieldset>
        {!readOnly && (
          <div className="flex justify-end gap-2.5">
            <Button
              type="button"
              variant="secondary"
              disabled={!dirty || save.isPending}
              onClick={() => setDraft(saved)}
            >
              Undo changes
            </Button>
            <Button type="submit" disabled={!dirty} loading={save.isPending}>
              Save
            </Button>
          </div>
        )}
      </form>
    </SettingsPage>
  );
}
