/*
 * Admin → Reviews (PRD 129): every review, newest first, by what it's of
 * and whether it shows; Hide with a reason its reviewer reads, and Show
 * again; and the settings (how long after an order a buyer is asked, how
 * long in the community before a member can review it, and whether the
 * ask is emailed). Nothing here edits a review. The server audits each
 * hide.
 */
import {
  type AdminReview,
  type AdminReviewState,
  adminReviewStateLabels,
  adminReviewStates,
  type ReviewKind,
  type ReviewSettings,
  ratingText,
  reviewKindLabels,
  reviewKinds,
  reviewLimits,
  reviewsBlockOf,
  reviewsBlockTarget,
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsCard,
  SettingsPage,
  Switch,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { BadgeCheck, Star } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { ListToolbar, Pager } from "../admin/list";
import { useReadOnly } from "../store/admin/shared";
import {
  adminReviewsChanged,
  adminReviewsOptions,
  hideReview,
  reviewSettingsOptions,
  saveReviewSettings,
  showReview,
} from "./queries";
import type { AdminReviewsSearch } from "./search";

const allFilter = "__all__";

const when = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

const stateBadge: Record<AdminReviewState, "tint" | "warning" | "neutral"> = {
  visible: "tint",
  hidden: "warning",
  unverified: "neutral",
};

export default function AdminReviewsPage() {
  const search = useSearch({ from: "/admin/reviews" });
  const navigate = useNavigate({ from: "/admin/reviews" });
  const view = search.view ?? "all";
  const go = (next: Partial<AdminReviewsSearch>) =>
    void navigate({
      search: (prev) => ({ ...prev, page: undefined, ...next }),
    });
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ListToolbar
        title="Reviews"
        titleOnPhones={false}
        search={view === "all" ? search.q : undefined}
        searchLabel="Search reviews"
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
                view: value === "settings" ? ("settings" as const) : undefined,
              },
            })
          }
        >
          <SegmentedItem value="all" className="px-2.5">
            All
          </SegmentedItem>
          <SegmentedItem value="settings" className="px-2.5">
            Settings
          </SegmentedItem>
        </Segmented>
      </ListToolbar>
      {view === "settings" ? (
        <div className="min-h-0 flex-1 overflow-auto">
          <SettingsView />
        </div>
      ) : (
        <ListView search={search} go={go} />
      )}
    </div>
  );
}

function ListView({
  search,
  go,
}: {
  search: AdminReviewsSearch;
  go: (next: Partial<AdminReviewsSearch>) => void;
}) {
  const of = reviewsBlockTarget(search.of ?? "");
  const kind = of?.kind ?? search.kind;
  const list = useQuery(
    adminReviewsOptions({
      kind,
      target: of && of.kind !== "community" ? of.id : undefined,
      state: search.state,
      q: search.q,
      page: search.page ?? 1,
    }),
  );
  const filtered = !!(kind || search.state || search.q);
  const counts = list.data?.counts;
  const targets = list.data?.targets ?? [];
  // One box picks a kind ("Every product") or one thing.
  const where = of ? reviewsBlockOf(of) : kind ? `kind:${kind}` : "";
  return (
    <>
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="mx-auto grid w-full max-w-200 gap-4 px-5 pt-5 pb-20 max-sm:px-3">
          <div className="flex flex-wrap gap-2">
            <Select
              value={where || allFilter}
              onValueChange={(value) => {
                if (value === allFilter) go({ kind: undefined, of: undefined });
                else if (value.startsWith("kind:"))
                  go({ kind: value.slice(5) as ReviewKind, of: undefined });
                else go({ kind: undefined, of: value });
              }}
            >
              <SelectTrigger
                aria-label="What it's of"
                className="w-auto min-w-40 max-w-full"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={allFilter}>Everything</SelectItem>
                {reviewKinds
                  .filter((each) => each !== "community")
                  .map((each) => (
                    <SelectItem key={each} value={`kind:${each}`}>
                      Every {reviewKindLabels[each].toLowerCase()}
                    </SelectItem>
                  ))}
                {/* A filter in the address for a thing with no reviews now. */}
                {of &&
                  of.kind !== "community" &&
                  where &&
                  !targets.some(
                    (target) => reviewsBlockOf(target) === where,
                  ) && (
                    <SelectItem value={where}>
                      One {reviewKindLabels[of.kind].toLowerCase()}
                    </SelectItem>
                  )}
                <SelectItem value="community">The community</SelectItem>
                {targets
                  .filter((target) => target.kind !== "community")
                  .map((target) => (
                    <SelectItem
                      key={reviewsBlockOf(target)}
                      value={reviewsBlockOf(target)}
                    >
                      {target.title} ({target.reviews})
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
            <Select
              value={search.state ?? allFilter}
              onValueChange={(value) =>
                go({
                  state:
                    value === allFilter
                      ? undefined
                      : (value as AdminReviewsSearch["state"]),
                })
              }
            >
              <SelectTrigger
                aria-label="State"
                className="w-auto min-w-36 max-w-full"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={allFilter}>Every state</SelectItem>
                {adminReviewStates.map((state) => (
                  <SelectItem key={state} value={state}>
                    {adminReviewStateLabels[state]}
                    {counts ? ` (${counts[state]})` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {list.isPending ? (
            <Loading />
          ) : list.isError ? (
            <QueryError error={list.error} retry={() => list.refetch()} />
          ) : list.data.reviews.length === 0 ? (
            <p className="rounded-lg border border-border border-dashed p-6 text-center text-muted-foreground">
              {filtered
                ? "No reviews match."
                : "No reviews yet. They show here once a buyer, a student who finished a course or a member writes one."}
            </p>
          ) : (
            <ol className="grid gap-3" aria-label="Reviews">
              {list.data.reviews.map((review) => (
                <li key={review.id}>
                  <Row review={review} />
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
      {list.data && (
        <Pager
          page={list.data.page}
          pageSize={list.data.pageSize}
          total={list.data.total}
          onPage={(page) => go({ page })}
        />
      )}
    </>
  );
}

function Rating({ value }: { value: number }) {
  return (
    <span
      className="inline-flex items-center gap-1 font-[550] text-foreground tabular-nums"
      role="img"
      aria-label={`${value} out of 5`}
    >
      <Star size={14} className="fill-current" aria-hidden="true" />
      {ratingText(value)}
    </span>
  );
}

function Row({ review }: { review: AdminReview }) {
  const client = useQueryClient();
  const readOnly = useReadOnly();
  const [hiding, setHiding] = useState(false);
  const show = useMutation({
    mutationFn: () => showReview(review.id),
    onSuccess: async () => {
      toast.success("Showing again");
      await adminReviewsChanged(client);
    },
    onError: (failure) => toast.error(failure.message),
  });
  return (
    <article
      className="grid gap-2.5 rounded-lg border border-border p-4"
      data-admin-review={review.id}
    >
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Rating value={review.rating} />
        <span className="min-w-0 font-[550] text-foreground [overflow-wrap:anywhere]">
          {review.author.name}
        </span>
        {review.author.email && (
          <span className="min-w-0 text-muted-foreground [overflow-wrap:anywhere]">
            {review.author.email}
          </span>
        )}
        <span className="flex-1" />
        <Badge variant={stateBadge[review.state]}>
          {adminReviewStateLabels[review.state]}
        </Badge>
      </header>
      <p className="whitespace-pre-line text-foreground leading-[1.6] [overflow-wrap:anywhere]">
        {review.body}
      </p>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted-foreground">
        <span>
          {reviewKindLabels[review.target.kind]}:{" "}
          {review.target.path ? (
            <a
              href={review.target.path}
              target="_blank"
              rel="noreferrer"
              className="text-foreground underline underline-offset-2"
            >
              {review.target.title}
            </a>
          ) : (
            <span className="text-foreground">{review.target.title}</span>
          )}
        </span>
        <span className="inline-flex items-center gap-1">
          <BadgeCheck size={12} aria-hidden="true" />
          {review.verified.reason}
        </span>
        <time dateTime={review.createdAt}>
          {when.format(new Date(review.createdAt))}
        </time>
      </p>
      {review.hidden && (
        <p className="rounded-md bg-muted px-3 py-2 text-[12px] text-muted-foreground leading-[1.6] [overflow-wrap:anywhere]">
          Hidden{review.hidden.by ? ` by ${review.hidden.by}` : ""} on{" "}
          {when.format(new Date(review.hidden.at))}:{" "}
          <span className="text-foreground">{review.hidden.reason}</span>
        </p>
      )}
      {review.state === "unverified" && (
        <p className="rounded-md bg-muted px-3 py-2 text-[12px] text-muted-foreground leading-[1.6]">
          Not on the site or in the rating: what verified it has ended (the
          order was refunded or cancelled, or the member was banned). It comes
          back by itself if that's undone.
        </p>
      )}
      {!readOnly && (
        <div className="flex flex-wrap gap-2">
          {review.hidden ? (
            <Button
              variant="secondary"
              size="sm"
              loading={show.isPending}
              onClick={() => show.mutate()}
            >
              Show again
            </Button>
          ) : (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setHiding(true)}
            >
              Hide
            </Button>
          )}
        </div>
      )}
      <HideDialog review={review} open={hiding} onOpenChange={setHiding} />
    </article>
  );
}

function HideDialog({
  review,
  open,
  onOpenChange,
}: {
  review: AdminReview;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  const client = useQueryClient();
  const [reason, setReason] = useState("");
  const hide = useMutation({
    mutationFn: () => hideReview(review.id, reason.trim()),
    onSuccess: async () => {
      toast.success("Hidden. The reviewer is told why.");
      onOpenChange(false);
      setReason("");
      await adminReviewsChanged(client);
    },
  });
  const short = reason.trim().length < 3;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!short) hide.mutate();
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle>Hide this review?</DialogTitle>
        <DialogDescription>
          It leaves the site and the rating at once. {review.author.name} is
          told, with your reason, in their members' home and by email. The
          review isn't changed, and you can show it again.
        </DialogDescription>
        <form className="grid gap-4" onSubmit={submit}>
          <Field
            label="Reason"
            htmlFor={id}
            hint="The reviewer reads this."
            error={hide.isError ? hide.error.message : null}
          >
            <Textarea
              id={id}
              value={reason}
              rows={3}
              maxLength={reviewLimits.reason}
              placeholder="Names another customer, for example"
              autoFocus
              onChange={(event) => setReason(event.target.value)}
            />
          </Field>
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => onOpenChange(false)}
            >
              Keep it
            </Button>
            <Button type="submit" disabled={short} loading={hide.isPending}>
              Hide review
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* Settings ---------------------------------------------------------------- */

function SettingsView() {
  const settings = useQuery(reviewSettingsOptions);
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

function SettingsForm({ saved }: { saved: ReviewSettings }) {
  const client = useQueryClient();
  const readOnly = useReadOnly();
  const ids = { ask: useId(), member: useId(), email: useId() };
  const [draft, setDraft] = useState(saved);
  const set = <K extends keyof ReviewSettings>(
    key: K,
    value: ReviewSettings[K],
  ) => setDraft((current) => ({ ...current, [key]: value }));
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const save = useMutation({
    mutationFn: () => saveReviewSettings(draft),
    onSuccess: (next) => {
      client.setQueryData(reviewSettingsOptions.queryKey, next);
      setDraft(next);
      toast.success("Saved");
    },
    onError: (failure) => toast.error(failure.message),
  });
  return (
    <SettingsPage
      title="Review settings"
      description="Only a buyer of a product, a student who finished a course or a member of the community can review it, once. These set when they're asked."
    >
      <form
        className="grid gap-7.5"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <fieldset disabled={readOnly} className="contents">
          <legend className="sr-only">Review settings</legend>
          <SettingsCard
            find="review.asking"
            title="Asking"
            description="A student is asked when they finish a course's last lesson. Everyone is asked once per thing, in their members' home."
          >
            <Field
              find="review.askAfterDays"
              label="Ask a buyer this many days after their order is paid"
              htmlFor={ids.ask}
              hint="Days. 0 asks as soon as the order is paid."
            >
              <Input
                id={ids.ask}
                type="number"
                inputMode="numeric"
                min={0}
                max={reviewLimits.askAfterDays}
                className="max-w-30"
                value={String(draft.askAfterDays)}
                onChange={(event) =>
                  set(
                    "askAfterDays",
                    numberOr(event.target.value, draft.askAfterDays),
                  )
                }
              />
            </Field>
            <span className="flex items-center gap-2.5">
              <Switch
                id={ids.email}
                checked={draft.askByEmail}
                onCheckedChange={(on) => set("askByEmail", on)}
              />
              <label htmlFor={ids.email} className="text-foreground">
                Also ask by email
              </label>
            </span>
            <p className="text-[12px] text-muted-foreground">
              One email per person per thing, with a link that stops them.
              Nobody who unsubscribed from your emails gets one, and nothing is
              sent until email is set up.
            </p>
          </SettingsCard>
          <SettingsCard
            find="review.community"
            title="The community"
            description="A member's review says how long they'd been in it: “Member for 3 months”."
          >
            <Field
              find="review.memberDays"
              label="A member can review the community after this many days in it"
              htmlFor={ids.member}
              hint="Days since their first visit to the community."
            >
              <Input
                id={ids.member}
                type="number"
                inputMode="numeric"
                min={1}
                max={reviewLimits.memberDays}
                className="max-w-30"
                value={String(draft.memberDays)}
                onChange={(event) =>
                  set(
                    "memberDays",
                    numberOr(event.target.value, draft.memberDays),
                  )
                }
              />
            </Field>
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
