/*
 * Public roadmap & feature voting board (/roadmap, PRD 167).
 * Visitors browse, filter and search public items; signed-in members upvote,
 * request new features and join the discussion.
 */
import {
  publicRoadmapStatuses,
  type RoadmapCategory,
  type RoadmapItem,
  type RoadmapSort,
  type RoadmapStatus,
  roadmapCategories,
  roadmapCategoryLabels,
  roadmapStatusLabels,
} from "@repo/contracts";
import {
  Badge,
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  EmptyState,
  Field,
  Input,
  SearchField,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tabs,
  TabsList,
  TabsTrigger,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  ChevronUp,
  Map as MapIcon,
  MessageSquare,
  Pin,
  Plus,
  Send,
} from "lucide-react";
import { type FormEvent, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { problemOf } from "../../lib/api";
import { relativeTime } from "../account/shared";
import { sessionOptions } from "../auth/queries";
import {
  addRoadmapComment,
  publicRoadmapOptions,
  roadmapAdminKey,
  roadmapDetailKey,
  roadmapItemDetailOptions,
  roadmapPublicKey,
  submitRoadmapItem,
  toggleRoadmapVote,
} from "./queries";

const statusBadgeVariant: Record<
  RoadmapStatus,
  "neutral" | "tint" | "warning" | "success" | "destructive"
> = {
  under_review: "neutral",
  planned: "tint",
  in_progress: "warning",
  shipped: "success",
  declined: "destructive",
};

function StatusBadge({ status }: { status: RoadmapStatus }) {
  return (
    <Badge variant={statusBadgeVariant[status]}>
      {roadmapStatusLabels[status]}
    </Badge>
  );
}

function UpvoteButton({
  item,
  disabled,
  onVote,
}: {
  item: RoadmapItem;
  disabled?: boolean;
  onVote: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={item.votedByMe}
      aria-label={`${item.votedByMe ? "Remove upvote from" : "Upvote"} ${item.title} (${item.voteCount} ${item.voteCount === 1 ? "vote" : "votes"})`}
      onClick={onVote}
      className={cn(
        "flex h-14 w-13 shrink-0 flex-col items-center justify-center rounded-xl border text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
        item.votedByMe
          ? "border-tint bg-tint/10 text-tint"
          : "border-(--fr-card-border) bg-panel text-foreground hover:border-tint/50 hover:bg-tint/5",
      )}
    >
      <ChevronUp className="size-4" aria-hidden />
      <span className="font-[600] text-[13px] tabular-nums leading-tight">
        {item.voteCount}
      </span>
    </button>
  );
}

function RequestFeatureDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<RoadmapCategory>("feature");

  const mutation = useMutation({
    mutationFn: () => submitRoadmapItem({ title, description, category }),
    onSuccess: async () => {
      toast.success("Feature request submitted!");
      setTitle("");
      setDescription("");
      setCategory("feature");
      onOpenChange(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: roadmapPublicKey }),
        queryClient.invalidateQueries({ queryKey: roadmapAdminKey }),
      ]);
    },
    onError: (error) => toast.error(problemOf(error)),
  });

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (title.trim().length < 3) {
      toast.error("Enter a short title (at least 3 characters).");
      return;
    }
    mutation.mutate();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(480px,calc(100%-32px))]">
        <DialogTitle>Request a feature</DialogTitle>
        <DialogDescription>
          Share an idea, improvement or integration you would like to see on the
          roadmap. Your upvote is added automatically.
        </DialogDescription>
        <form onSubmit={handleSubmit} className="grid gap-4">
          <Field label="Title" htmlFor="roadmap-submit-title">
            <Input
              id="roadmap-submit-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="e.g. Weekly Slack digest for new sign-ups"
              maxLength={140}
              required
            />
          </Field>
          <Field label="Category" htmlFor="roadmap-submit-category">
            <Select
              value={category}
              onValueChange={(value) => setCategory(value as RoadmapCategory)}
            >
              <SelectTrigger id="roadmap-submit-category">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {roadmapCategories.map((cat) => (
                  <SelectItem key={cat} value={cat}>
                    {roadmapCategoryLabels[cat]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Details" htmlFor="roadmap-submit-description" optional>
            <Textarea
              id="roadmap-submit-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="What problem does this solve for your team?"
              rows={4}
              maxLength={4000}
            />
          </Field>
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? "Submitting…" : "Submit request"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ItemDetailDialog({
  itemId,
  signedIn,
  onClose,
  onVote,
}: {
  itemId: string | null;
  signedIn: boolean;
  onClose: () => void;
  onVote: (item: RoadmapItem) => void;
}) {
  const queryClient = useQueryClient();
  const [body, setBody] = useState("");
  const detail = useQuery({
    ...roadmapItemDetailOptions(itemId ?? ""),
    enabled: Boolean(itemId),
  });

  const commentMutation = useMutation({
    mutationFn: () => {
      if (!itemId) throw new Error("No item selected");
      return addRoadmapComment(itemId, { body });
    },
    onSuccess: async () => {
      setBody("");
      toast.success("Comment posted");
      if (itemId) {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: roadmapDetailKey(itemId) }),
          queryClient.invalidateQueries({ queryKey: roadmapPublicKey }),
        ]);
      }
    },
    onError: (error) => toast.error(problemOf(error)),
  });

  function submitComment(event: FormEvent) {
    event.preventDefault();
    if (!body.trim()) return;
    commentMutation.mutate();
  }

  return (
    <Dialog open={Boolean(itemId)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[min(560px,calc(100%-32px))]">
        {detail.isLoading ? (
          <Loading />
        ) : detail.isError ? (
          <QueryError error={detail.error} retry={() => detail.refetch()} />
        ) : detail.data ? (
          <div className="grid gap-4">
            <div className="flex items-start gap-3 pr-6">
              <UpvoteButton
                item={detail.data.item}
                onVote={() => onVote(detail.data.item)}
              />
              <div className="grid min-w-0 flex-1 gap-1.5">
                <DialogTitle className="text-[16px] leading-snug">
                  {detail.data.item.title}
                </DialogTitle>
                <div className="flex flex-wrap items-center gap-1.5">
                  <StatusBadge status={detail.data.item.status} />
                  <Badge variant="neutral">
                    {roadmapCategoryLabels[detail.data.item.category]}
                  </Badge>
                  {detail.data.item.isPinned && (
                    <Badge variant="tint">Pinned</Badge>
                  )}
                </div>
              </div>
            </div>

            {detail.data.item.description ? (
              <DialogDescription className="whitespace-pre-wrap text-[13px] text-foreground leading-[1.6]">
                {detail.data.item.description}
              </DialogDescription>
            ) : (
              <DialogDescription className="text-[13px] text-muted-foreground">
                No additional description provided yet.
              </DialogDescription>
            )}

            <div className="grid gap-3 border-border border-t pt-3">
              <h3 className="font-[550] text-[12px] text-foreground">
                Discussion ({detail.data.comments.length})
              </h3>
              {detail.data.comments.length === 0 ? (
                <p className="text-[12px] text-muted-foreground">
                  No comments yet. Share your use case below.
                </p>
              ) : (
                <ul className="grid max-h-60 gap-2.5 overflow-y-auto pr-1">
                  {detail.data.comments.map((comment) => (
                    <li
                      key={comment.id}
                      className={cn(
                        "grid gap-1 rounded-lg border p-3 text-[12px]",
                        comment.isOfficial
                          ? "border-tint/30 bg-tint/5"
                          : "border-(--fr-card-border) bg-panel",
                      )}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-[550] text-foreground">
                          {comment.authorName}
                        </span>
                        {comment.isOfficial && (
                          <Badge variant="tint">Official</Badge>
                        )}
                        <span className="text-[11px] text-muted-foreground">
                          {relativeTime(comment.createdAt)}
                        </span>
                      </div>
                      <p className="whitespace-pre-wrap text-foreground leading-[1.55]">
                        {comment.body}
                      </p>
                    </li>
                  ))}
                </ul>
              )}

              {signedIn ? (
                <form onSubmit={submitComment} className="grid gap-2">
                  <Textarea
                    value={body}
                    onChange={(event) => setBody(event.target.value)}
                    placeholder="Add a comment or share your workflow…"
                    aria-label="Add a comment"
                    rows={2}
                    maxLength={2000}
                  />
                  <div className="flex justify-end">
                    <Button
                      type="submit"
                      size="sm"
                      disabled={!body.trim() || commentMutation.isPending}
                    >
                      <Send />
                      {commentMutation.isPending ? "Posting…" : "Post comment"}
                    </Button>
                  </div>
                </form>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-panel px-3 py-2 text-[12px] text-muted-foreground">
                  <span>Sign in to upvote or join the discussion.</span>
                  <Button asChild size="sm" variant="secondary">
                    <Link to="/sign-in" search={{ redirect: "/roadmap" }}>
                      Sign in
                    </Link>
                  </Button>
                </div>
              )}
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export default function PublicRoadmapPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const session = useQuery(sessionOptions);
  const signedIn = Boolean(session.data?.user);

  const [status, setStatus] = useState<"all" | RoadmapStatus>("all");
  const [category, setCategory] = useState<"all" | RoadmapCategory>("all");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<RoadmapSort>("votes");
  const [requestOpen, setRequestOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const queryParams = {
    status: status === "all" ? undefined : status,
    category: category === "all" ? undefined : category,
    q: search.trim() || undefined,
    sort,
  };

  const list = useQuery(publicRoadmapOptions(queryParams));

  const voteMutation = useMutation({
    mutationFn: (id: string) => toggleRoadmapVote(id),
    onSuccess: async (result) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: roadmapPublicKey }),
        queryClient.invalidateQueries({
          queryKey: roadmapDetailKey(result.itemId),
        }),
        queryClient.invalidateQueries({ queryKey: roadmapAdminKey }),
      ]);
    },
    onError: (error) => toast.error(problemOf(error)),
  });

  function handleVote(item: RoadmapItem) {
    if (!signedIn) {
      toast.info("Sign in to upvote roadmap items.");
      void navigate({ to: "/sign-in", search: { redirect: "/roadmap" } });
      return;
    }
    voteMutation.mutate(item.id);
  }

  function handleOpenRequest() {
    if (!signedIn) {
      toast.info("Sign in to submit a feature request.");
      void navigate({ to: "/sign-in", search: { redirect: "/roadmap" } });
      return;
    }
    setRequestOpen(true);
  }

  const counts = list.data?.counts;
  const tabCount: Record<"all" | RoadmapStatus, number | undefined> = {
    all: counts?.total,
    under_review: counts?.underReview,
    planned: counts?.planned,
    in_progress: counts?.inProgress,
    shipped: counts?.shipped,
    declined: 0,
  };

  return (
    <div className="min-h-dvh bg-canvas text-foreground">
      <header className="border-border border-b bg-panel/80 backdrop-blur">
        <div className="mx-auto flex max-w-245 flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-8">
          <Link
            to={signedIn ? "/dashboard" : "/"}
            className="inline-flex items-center gap-1.5 text-[12px] text-muted-foreground no-underline hover:text-foreground"
          >
            <ArrowLeft className="size-3.5" aria-hidden />
            {signedIn ? "Back to dashboard" : "Back to home"}
          </Link>
          <div className="flex items-center gap-2">
            {!signedIn && (
              <Button asChild size="sm" variant="secondary">
                <Link to="/sign-in" search={{ redirect: "/roadmap" }}>
                  Sign in
                </Link>
              </Button>
            )}
            <Button size="sm" onClick={handleOpenRequest}>
              <Plus />
              Request a feature
            </Button>
          </div>
        </div>
      </header>

      <main
        id="main-content"
        className="mx-auto grid w-full max-w-245 content-start gap-6 px-4 pt-8 pb-20 sm:px-8"
      >
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="grid gap-1">
            <div className="inline-flex items-center gap-2 text-[12px] font-[550] text-tint">
              <MapIcon className="size-4" aria-hidden />
              Public roadmap
            </div>
            <h1 className="font-[600] text-[24px] tracking-[-0.015em] text-foreground">
              Product Roadmap
            </h1>
            <p className="max-w-150 text-[13px] text-muted-foreground leading-[1.55]">
              See what we&apos;re exploring, building, and shipping next. Upvote
              the ideas that matter most to your team or request something new.
            </p>
          </div>
        </div>

        <Tabs
          value={status}
          onValueChange={(value) => setStatus(value as "all" | RoadmapStatus)}
        >
          <TabsList className="flex w-full flex-wrap justify-start gap-1">
            <TabsTrigger value="all" className="gap-1.5">
              All
              {tabCount.all !== undefined && (
                <span className="text-[11px] tabular-nums opacity-70">
                  {tabCount.all}
                </span>
              )}
            </TabsTrigger>
            {publicRoadmapStatuses.map((key) => (
              <TabsTrigger key={key} value={key} className="gap-1.5">
                {roadmapStatusLabels[key]}
                {tabCount[key] !== undefined && (
                  <span className="text-[11px] tabular-nums opacity-70">
                    {tabCount[key]}
                  </span>
                )}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>

        <div className="flex flex-wrap items-center gap-2.5">
          <SearchField
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search roadmap…"
            aria-label="Search roadmap"
            className="min-w-48 flex-1 sm:max-w-72"
          />
          <Select
            value={category}
            onValueChange={(value) =>
              setCategory(value as "all" | RoadmapCategory)
            }
          >
            <SelectTrigger aria-label="Filter by category" className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All categories</SelectItem>
              {roadmapCategories.map((cat) => (
                <SelectItem key={cat} value={cat}>
                  {roadmapCategoryLabels[cat]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Segmented
            type="single"
            value={sort}
            onValueChange={(value) => {
              if (value) setSort(value as RoadmapSort);
            }}
            aria-label="Sort roadmap items"
          >
            <SegmentedItem value="votes">Most voted</SegmentedItem>
            <SegmentedItem value="newest">Newest</SegmentedItem>
          </Segmented>
        </div>

        {list.isLoading ? (
          <Loading />
        ) : list.isError ? (
          <QueryError error={list.error} retry={() => list.refetch()} />
        ) : list.data && list.data.items.length === 0 ? (
          <EmptyState
            icon={<MapIcon className="size-5" />}
            title={
              search || status !== "all" || category !== "all"
                ? "No matching roadmap items"
                : "No roadmap items yet"
            }
            description={
              search || status !== "all" || category !== "all"
                ? "Try clearing your search or status filter."
                : "Be the first to suggest a feature or improvement."
            }
            action={
              <Button onClick={handleOpenRequest}>
                <Plus />
                Request a feature
              </Button>
            }
          />
        ) : (
          <ul aria-label="Roadmap items" className="grid gap-3">
            {list.data?.items.map((item) => (
              <li
                key={item.id}
                className="flex items-start gap-3.5 rounded-xl border border-(--fr-card-border) bg-card p-4 shadow-card transition-colors hover:border-border"
              >
                <UpvoteButton
                  item={item}
                  disabled={
                    voteMutation.isPending && voteMutation.variables === item.id
                  }
                  onVote={() => handleVote(item)}
                />
                <div className="grid min-w-0 flex-1 gap-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedId(item.id)}
                      className="text-left font-[600] text-[15px] text-foreground hover:text-tint focus-visible:underline focus-visible:outline-none"
                    >
                      {item.title}
                    </button>
                    {item.isPinned && (
                      <span
                        className="inline-flex items-center gap-1 text-[11px] font-[550] text-tint"
                        title="Pinned"
                      >
                        <Pin className="size-3" aria-hidden />
                        Pinned
                      </span>
                    )}
                  </div>
                  {item.description && (
                    <p className="line-clamp-2 text-[13px] text-muted-foreground leading-[1.55]">
                      {item.description}
                    </p>
                  )}
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                    <StatusBadge status={item.status} />
                    <Badge variant="neutral">
                      {roadmapCategoryLabels[item.category]}
                    </Badge>
                    <button
                      type="button"
                      onClick={() => setSelectedId(item.id)}
                      className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
                    >
                      <MessageSquare className="size-3" aria-hidden />
                      <span className="tabular-nums">
                        {item.commentCount}{" "}
                        {item.commentCount === 1 ? "comment" : "comments"}
                      </span>
                    </button>
                    <span>· {relativeTime(item.createdAt)}</span>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </main>

      <RequestFeatureDialog open={requestOpen} onOpenChange={setRequestOpen} />
      <ItemDetailDialog
        itemId={selectedId}
        signedIn={signedIn}
        onClose={() => setSelectedId(null)}
        onVote={handleVote}
      />
    </div>
  );
}
