/*
 * Admin → Newsletter (PRD 100, part A): every post with its status, where
 * it goes, its send and what it did, searched and filtered by status in
 * the URL, over the audience's size. A new post asks for a title and opens
 * in the editor.
 */
import {
  type AdminPostRow,
  adminPostSchema,
  newsletterLimits,
  newsletterPageSlugs,
  opensLabel,
  type PostCreate,
  type PostStatus,
  postDeliveryLabels,
  postStatuses,
  postStatusLabels,
  sendStatusLabels,
} from "@repo/contracts";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Field,
  Input,
  Segmented,
  SegmentedItem,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import {
  CalendarClock,
  LockKeyhole,
  Mail,
  Paintbrush,
  Plus,
} from "lucide-react";
import { useId, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { post } from "../../../lib/api";
import { ApiError } from "../../../lib/auth-client";
import { relativeTime } from "../../account/shared";
import { ClickableRow, EmptyRow, ListToolbar, Pager } from "../../admin/list";
import { pagesOptions } from "../../admin/queries";
import { DraftedByAgent } from "../../agent-tools/agent-handoff";
import { type ChosenTemplate, TemplateChooser } from "../../email/templates";
import {
  adminPostsOptions,
  newsletterApi,
  refreshNewsletter,
} from "../queries";
import {
  count,
  NewsletterPagesAlert,
  NewsletterTabs,
  PostStatusBadge,
  SendingAlert,
  useReadOnly,
  when,
} from "./shared";

/**
 * A new post: a title, and what it starts from (PRD 145 part B): blank, a
 * starting template or a saved one. The address and everything else are
 * edited after.
 */
function NewPostDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const navigate = useNavigate();
  const id = useId();
  const [title, setTitle] = useState("");
  const [start, setStart] = useState<ChosenTemplate | null>(null);
  const [error, setError] = useState<string | null>(null);
  const create = useMutation({
    mutationFn: () => {
      const input: PostCreate = {
        title: title.trim(),
        start: start
          ? {
              subject: start.subject,
              preheader: start.preheader,
              body: start.body,
              // A template built with blocks starts it with them (PRD 146).
              design: start.design ?? null,
            }
          : undefined,
      };
      return post(`${newsletterApi}/posts`, adminPostSchema, input);
    },
    onSuccess: (created) => {
      refreshNewsletter();
      onOpenChange(false);
      setTitle("");
      setStart(null);
      void navigate({
        to: "/admin/newsletter/$postId",
        params: { postId: created.id },
      });
    },
    onError: (failure) => {
      if (failure instanceof ApiError && failure.status < 500)
        setError(failure.message);
      else toast.error(failure.message);
    },
  });
  const reset = (next: boolean) => {
    if (!next) {
      setTitle("");
      setStart(null);
      setError(null);
    }
    onOpenChange(next);
  };
  return (
    <Dialog open={open} onOpenChange={reset}>
      <DialogContent className="w-[min(760px,calc(100%-32px))]">
        <form
          className="grid gap-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (!title.trim()) return setError("Give the post a title");
            create.mutate();
          }}
        >
          <div className="grid gap-1">
            <DialogTitle>New post</DialogTitle>
            <DialogDescription>
              It starts as a draft, so nobody sees it and nothing is sent until
              you publish it. Write it next.
            </DialogDescription>
          </div>
          <Field label="Title" htmlFor={id} error={error}>
            <Input
              id={id}
              autoFocus
              maxLength={newsletterLimits.title}
              value={title}
              aria-invalid={!!error || undefined}
              onChange={(event) => {
                setTitle(event.target.value);
                setError(null);
              }}
            />
          </Field>
          <div className="grid gap-2">
            <p className="font-[550] text-foreground">Start from</p>
            {open && (
              <TemplateChooser value={start?.id ?? null} onChange={setStart} />
            )}
          </div>
          <DialogFooter>
            <Button
              variant="secondary"
              type="button"
              onClick={() => reset(false)}
            >
              Cancel
            </Button>
            <Button type="submit" loading={create.isPending}>
              Create post
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EmptyState({
  onNew,
  readOnly,
}: {
  onNew: () => void;
  readOnly: boolean;
}) {
  return (
    <div className="mx-auto grid max-w-[440px] justify-items-center gap-3 px-5 py-16 text-center">
      <span className="grid size-10 place-content-center rounded-full bg-(--fr-input)">
        <Mail className="size-4 text-(--fr-component)" />
      </span>
      <h2 className="font-[550] text-[14px] text-foreground">
        Write your first post
      </h2>
      <p className="text-muted-foreground leading-[1.6]">
        A post is written once and goes out two ways: as a page at
        /newsletter/…, listed in the archive, and as an email to your confirmed
        subscribers. Add a paywall break and only paid members read past it.
      </p>
      {!readOnly && (
        <Button onClick={onNew}>
          <Plus />
          New post
        </Button>
      )}
    </div>
  );
}

/** The marks after a title: paid, an agent's draft, a time an agent asked for. */
function Marks({ row }: { row: AdminPostRow }) {
  return (
    <>
      {row.paid && (
        <Badge
          variant="tint"
          className="shrink-0 pr-[5px]"
          title="Has a part only paid subscribers read"
        >
          <LockKeyhole className="mr-1 size-3" aria-hidden />
          Paid
        </Badge>
      )}
      {row.agentDrafted && <DraftedByAgent short className="shrink-0" />}
      {row.scheduleRequested && (
        <Badge
          variant="warning"
          className="shrink-0"
          title="An agent asked for a time to send it. Confirm it in the editor."
        >
          <CalendarClock className="mr-1 size-3" aria-hidden />
          Schedule requested
        </Badge>
      )}
    </>
  );
}

const dash = <span className="text-(--fr-text-muted)">—</span>;

export default function AdminNewsletterPage() {
  const search = useSearch({ from: "/admin/newsletter" });
  const navigate = useNavigate({ from: "/admin/newsletter" });
  const readOnly = useReadOnly();
  const pages = useQuery(pagesOptions);
  const designPage = pages.data?.pages.find(
    (page) => page.slug === newsletterPageSlugs.post,
  );
  const [creating, setCreating] = useState(false);
  const page = search.page ?? 1;
  const query = useQuery(
    adminPostsOptions({ q: search.q, status: search.status, page }),
  );
  const data = query.data;
  const all = data
    ? postStatuses.reduce((sum, status) => sum + (data.counts[status] ?? 0), 0)
    : undefined;
  const filtered = !!(search.q || search.status);
  const empty = data && all === 0 && !search.q;
  const open = (row: AdminPostRow) =>
    void navigate({
      to: "/admin/newsletter/$postId",
      params: { postId: row.id },
    });
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ListToolbar
        title="Newsletter"
        total={all}
        search={search.q}
        searchLabel="Search posts"
        onSearch={
          empty
            ? undefined
            : (q) =>
                void navigate({
                  search: (prev) => ({
                    ...prev,
                    q: q || undefined,
                    page: undefined,
                  }),
                })
        }
        titleOnPhones={false}
      >
        <NewsletterTabs current="/admin/newsletter" />
        {designPage && (
          <Button asChild variant="secondary" className="shrink-0">
            <Link
              to="/admin/pages/$pageId/edit"
              params={{ pageId: designPage.id }}
            >
              <Paintbrush />
              <span className="max-md:sr-only">Design page</span>
            </Link>
          </Button>
        )}
        {!readOnly && (
          <Button
            data-find="new.post"
            onClick={() => setCreating(true)}
            aria-label="New post"
          >
            <Plus />
            <span className="max-sm:hidden">New post</span>
          </Button>
        )}
      </ListToolbar>
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="grid gap-3 px-5 pt-4 empty:hidden">
          <SendingAlert />
          <NewsletterPagesAlert />
        </div>
        {query.isError ? (
          <div className="p-5">
            <QueryError error={query.error} retry={() => query.refetch()} />
          </div>
        ) : !data ? (
          <div className="p-5">
            <Loading />
          </div>
        ) : (
          <>
            <p className="px-5 pt-4 text-muted-foreground">
              <span className="font-[550] text-foreground tabular-nums">
                {count(data.audience.confirmed)}
              </span>{" "}
              confirmed{" "}
              {data.audience.confirmed === 1 ? "subscriber" : "subscribers"}
              {" · "}
              <span className="tabular-nums">
                {count(data.audience.suppressed)}
              </span>{" "}
              suppressed for good (bounces, complaints, removed).{" "}
              <Link to="/admin/audience" className="font-[550]">
                See the audience
              </Link>
            </p>
            {empty ? (
              <EmptyState onNew={() => setCreating(true)} readOnly={readOnly} />
            ) : (
              <>
                <div className="overflow-x-auto px-5 pt-4 pb-1">
                  <Segmented
                    type="single"
                    aria-label="Show"
                    className="w-auto min-w-max"
                    value={search.status ?? "all"}
                    onValueChange={(value) =>
                      value &&
                      void navigate({
                        search: (prev) => ({
                          ...prev,
                          status:
                            value === "all" ? undefined : (value as PostStatus),
                          page: undefined,
                        }),
                      })
                    }
                  >
                    <SegmentedItem value="all" className="px-2.5">
                      All <span className="tabular-nums opacity-70">{all}</span>
                    </SegmentedItem>
                    {postStatuses.map((status) => (
                      <SegmentedItem
                        key={status}
                        value={status}
                        className="px-2.5"
                      >
                        {postStatusLabels[status]}{" "}
                        <span className="tabular-nums opacity-70">
                          {data.counts[status] ?? 0}
                        </span>
                      </SegmentedItem>
                    ))}
                  </Segmented>
                </div>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Post</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="max-md:hidden">Goes to</TableHead>
                      <TableHead className="text-right max-lg:hidden">
                        Recipients
                      </TableHead>
                      <TableHead
                        className="text-right max-xl:hidden"
                        title={opensLabel}
                      >
                        Opens
                        <span className="sr-only">
                          {" "}
                          (includes Apple Mail privacy opens)
                        </span>
                      </TableHead>
                      <TableHead
                        className="text-right max-lg:hidden"
                        title="People who clicked a link, scanners left out"
                      >
                        Clicks
                      </TableHead>
                      <TableHead className="text-right max-sm:hidden">
                        Last edited
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.posts.length === 0 ? (
                      <EmptyRow columns={7}>
                        {filtered ? "No post matches." : "No posts here yet."}
                      </EmptyRow>
                    ) : (
                      data.posts.map((row) => (
                        <ClickableRow key={row.id} onActivate={() => open(row)}>
                          <TableCell className="w-[40%] max-w-0">
                            <span className="grid min-w-0 gap-0.5">
                              <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                                <Link
                                  to="/admin/newsletter/$postId"
                                  params={{ postId: row.id }}
                                  className="truncate font-[550] text-foreground outline-none hover:underline focus-visible:underline"
                                >
                                  {row.title || "Untitled post"}
                                </Link>
                                <Marks row={row} />
                              </span>
                              <span className="truncate text-(--fr-text-muted) text-[11px]">
                                /newsletter/{row.slug}
                              </span>
                            </span>
                          </TableCell>
                          <TableCell>
                            <span className="grid justify-items-start gap-0.5">
                              <PostStatusBadge status={row.status} />
                              {row.status === "scheduled" &&
                                row.scheduledAt && (
                                  <span className="whitespace-nowrap text-(--fr-text-muted) text-[11px]">
                                    {when(row.scheduledAt)}
                                  </span>
                                )}
                            </span>
                          </TableCell>
                          <TableCell className="whitespace-nowrap max-md:hidden">
                            {postDeliveryLabels[row.delivery]}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-right tabular-nums max-lg:hidden">
                            {row.send ? (
                              <span className="grid justify-items-end">
                                {count(row.send.recipients)}
                                {row.send.status !== "sent" && (
                                  <span
                                    className={
                                      row.send.status === "paused"
                                        ? "text-(--fr-warning) text-[11px]"
                                        : "text-(--fr-text-muted) text-[11px]"
                                    }
                                  >
                                    {sendStatusLabels[row.send.status]}
                                  </span>
                                )}
                              </span>
                            ) : (
                              dash
                            )}
                          </TableCell>
                          <TableCell className="text-right tabular-nums max-xl:hidden">
                            {row.send ? count(row.opens) : dash}
                          </TableCell>
                          <TableCell className="text-right tabular-nums max-lg:hidden">
                            {row.send ? count(row.clicks) : dash}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-right text-muted-foreground max-sm:hidden">
                            {relativeTime(row.updatedAt)}
                          </TableCell>
                        </ClickableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </>
            )}
          </>
        )}
      </div>
      {data && (
        <Pager
          page={page}
          pageSize={newsletterLimits.pageSize}
          total={data.total}
          onPage={(next) =>
            void navigate({
              search: (prev) => ({
                ...prev,
                page: next > 1 ? next : undefined,
              }),
            })
          }
        />
      )}
      <NewPostDialog open={creating} onOpenChange={setCreating} />
    </div>
  );
}
