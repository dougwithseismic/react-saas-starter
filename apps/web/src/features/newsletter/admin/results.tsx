/*
 * What a sent post did (PRD 100, part A): its send as it goes, with Cancel
 * and Resume; then delivered, bounces, complaints against the ceiling,
 * unsubscribes, opens (labelled for what they are), clicks by link and the
 * subscribers it brought in. Reads again every few seconds while it sends.
 * Part B adds a subject test's two subjects and winner, and the visits,
 * sign-ups, payments and revenue its readers brought. A post's poll (PRD
 * 120) shows its counts per answer, on the site and from the email, sent
 * or not.
 */
import {
  type AdminPost,
  adminPostSchema,
  complaintRates,
  newsletterAttributionDays,
  opensLabel,
  type PollTally,
  type PostRevenue,
  pollClosingText,
  pollResultsLabels,
  pollShare,
  type SendSummary,
  type SubjectTestResults,
  sendStatusLabels,
} from "@repo/contracts";
import {
  Alert,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Badge,
  Button,
  createDataTableColumnHelper,
  DataTable,
  Progress,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { QueryError } from "../../../components/query-state";
import { post } from "../../../lib/api";
import { Tile } from "../../admin/list";
import { postApi, postResultsOptions, refreshNewsletter } from "../queries";
import { count, money, percent, when } from "./shared";

const subjectArmCol =
  createDataTableColumnHelper<SubjectTestResults["arms"][number]>();
type RevenueTouchRow = { label: string; touch: PostRevenue["lastTouch"] };
const revenueTouchCol = createDataTableColumnHelper<RevenueTouchRow>();
const pollAnswerCol =
  createDataTableColumnHelper<PollTally["answers"][number]>();
type ClickLinkRow = { url: string; total: number; unique: number };
const clickLinkCol = createDataTableColumnHelper<ClickLinkRow>();

const going = (send: SendSummary | null) =>
  send?.status === "queued" || send?.status === "sending";

/** The send: how far it's got, and Cancel or Resume while it can. */
function SendProgress({
  postId,
  send,
  readOnly,
  onChanged,
}: {
  postId: string;
  send: SendSummary;
  readOnly: boolean;
  onChanged: (saved: AdminPost) => void;
}) {
  const [cancelling, setCancelling] = useState(false);
  const act = useMutation({
    mutationFn: (kind: "cancel" | "resume") =>
      post(`${postApi(postId)}/send/${kind}`, adminPostSchema),
    onSuccess: (saved, kind) => {
      setCancelling(false);
      onChanged(saved);
      refreshNewsletter();
      toast.success(kind === "cancel" ? "Send cancelled" : "Send resumed");
    },
    onError: (failure) => toast.error(failure.message),
  });
  const done = send.sent + send.failed;
  const open = send.status !== "sent" && send.status !== "cancelled";
  return (
    <div className="grid gap-3 rounded-md bg-(--fr-input) px-3 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge
          variant={
            send.status === "sent"
              ? "success"
              : send.status === "paused"
                ? "warning"
                : send.status === "cancelled"
                  ? "outline"
                  : "tint"
          }
        >
          {sendStatusLabels[send.status]}
        </Badge>
        <span className="text-foreground tabular-nums">
          {count(send.sent)} of {count(send.recipients)} sent
          {send.failed > 0 && ` · ${count(send.failed)} failed`}
        </span>
        {!readOnly && open && (
          <span className="ml-auto flex gap-2">
            {send.status === "paused" && (
              <Button
                size="sm"
                loading={act.isPending && act.variables === "resume"}
                onClick={() => act.mutate("resume")}
              >
                Resume send
              </Button>
            )}
            <Button
              size="sm"
              variant="danger"
              onClick={() => setCancelling(true)}
            >
              Cancel send
            </Button>
          </span>
        )}
      </div>
      {open && (
        <Progress
          label="How much of the send has gone"
          value={send.recipients ? (done / send.recipients) * 100 : 0}
          tone={send.status === "paused" ? "warning" : "tint"}
        />
      )}
      {send.status === "paused" && send.pausedReason && (
        <p className="text-foreground leading-[1.5]">{send.pausedReason}</p>
      )}
      <p className="text-muted-foreground">
        {send.finishedAt
          ? `${send.status === "cancelled" ? "Stopped" : "Finished"} ${when(send.finishedAt)}.`
          : send.startedAt
            ? `Started ${when(send.startedAt)}.`
            : `Queued ${when(send.createdAt)}.`}
      </p>
      <AlertDialog open={cancelling} onOpenChange={setCancelling}>
        <AlertDialogContent>
          <AlertDialogTitle>Cancel this send?</AlertDialogTitle>
          <AlertDialogDescription>
            The {count(send.recipients - send.sent)} people it hasn't reached
            yet won't get it, and it can't be sent again. The {count(send.sent)}{" "}
            who have it keep it.
          </AlertDialogDescription>
          <div className="flex justify-end gap-2.5">
            <AlertDialogCancel>Keep sending</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                act.mutate("cancel");
              }}
            >
              {act.isPending && act.variables === "cancel"
                ? "Cancelling…"
                : "Cancel send"}
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** The two subjects, what each got and which won (part B). */
function SubjectTestSection({ test }: { test: SubjectTestResults }) {
  const columns = useMemo(
    () => [
      subjectArmCol.accessor("subject", {
        header: "Subject",
        cell: ({ row }) => {
          const arm = row.original;
          return (
            <span className="flex items-center gap-2">
              <span className="truncate text-foreground">{arm.subject}</span>
              {test.winner === arm.variant && (
                <Badge variant="success">Winner</Badge>
              )}
            </span>
          );
        },
      }),
      subjectArmCol.accessor("sent", {
        header: () => <span className="block text-right">Sent</span>,
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      subjectArmCol.accessor("clickers", {
        header: () => <span className="block text-right">Clicked</span>,
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
    ],
    [test.winner],
  );
  return (
    <section className="grid gap-2" aria-labelledby="post-subject-test">
      <h3 id="post-subject-test" className="font-[550] text-foreground">
        Subject test
      </h3>
      {test.skipped ? (
        <p className="text-muted-foreground">{test.skipped}</p>
      ) : (
        <>
          <DataTable
            data={test.arms}
            columns={columns}
            getRowId={(arm) => arm.variant}
            dense
            pageSize={10}
            hideFooterWhenSinglePage
            ariaLabel="Subject test"
          />
          <p className="text-muted-foreground leading-[1.5]">
            {test.winner && test.decidedAt
              ? `Picked by clicks ${when(test.decidedAt)}; the other ${count(test.held)} got the winner.`
              : test.decideAt
                ? `${count(test.held)} are waiting. The subject more people clicked goes to them ${when(test.decideAt)}.`
                : `${count(test.held)} are waiting for the winner.`}{" "}
            Opens don't decide it.
          </p>
        </>
      )}
    </section>
  );
}

/** What the post's readers went on to do, by touch (part B). */
function RevenueSection({ revenue }: { revenue: PostRevenue }) {
  const rows = useMemo<RevenueTouchRow[]>(
    () => [
      { label: "Last touch", touch: revenue.lastTouch },
      { label: "First touch", touch: revenue.firstTouch },
    ],
    [revenue.lastTouch, revenue.firstTouch],
  );
  const columns = useMemo(
    () => [
      revenueTouchCol.accessor("label", {
        header: "",
        enableSorting: false,
        cell: (info) => (
          <span className="text-foreground">{info.getValue()}</span>
        ),
      }),
      revenueTouchCol.accessor((row) => row.touch.signups, {
        id: "signups",
        header: () => <span className="block text-right">Sign-ups</span>,
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      revenueTouchCol.accessor((row) => row.touch.paid, {
        id: "paid",
        header: () => <span className="block text-right">Paid</span>,
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      revenueTouchCol.accessor((row) => row.touch.orders, {
        id: "orders",
        header: () => <span className="block text-right">Orders</span>,
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      revenueTouchCol.accessor((row) => row.touch.revenue, {
        id: "revenue",
        header: () => <span className="block text-right">Revenue</span>,
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {money(info.getValue())}
          </span>
        ),
      }),
    ],
    [],
  );
  return (
    <section className="grid gap-2" aria-labelledby="post-revenue">
      <h3 id="post-revenue" className="font-[550] text-foreground">
        What it brought
      </h3>
      <p className="text-muted-foreground tabular-nums">
        {count(revenue.visits)} visits to the site from its links, by{" "}
        {count(revenue.visitors)}{" "}
        {revenue.visitors === 1 ? "visitor" : "visitors"}.
      </p>
      <DataTable
        data={rows}
        columns={columns}
        getRowId={(row) => row.label}
        dense
        pageSize={10}
        hideFooterWhenSinglePage
        ariaLabel="What it brought"
      />
      <p className="text-muted-foreground leading-[1.5]">
        Last touch: this post was the newsletter visit nearest before the
        sign-up or payment, within {newsletterAttributionDays} days. First
        touch: the visitor's first visit came from it. Revenue is paid invoices
        before refunds, plus orders less refunds. Visits are counted only for
        visitors analytics counts.
      </p>
    </section>
  );
}

/** The poll's counts per answer, and where the votes came from. */
function PollSection({ tally }: { tally: PollTally }) {
  const closing = pollClosingText(tally.poll);
  const columns = useMemo(
    () => [
      pollAnswerCol.accessor("label", {
        header: "Answer",
        cell: (info) => (
          <span
            className="block max-w-64 truncate text-foreground"
            title={info.getValue()}
          >
            {info.getValue()}
          </span>
        ),
      }),
      pollAnswerCol.accessor("votes", {
        header: () => <span className="block text-right">Votes</span>,
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      pollAnswerCol.accessor((row) => pollShare(row.votes, tally.voters), {
        id: "share",
        header: () => <span className="block text-right">Share</span>,
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {info.getValue()}%
          </span>
        ),
      }),
    ],
    [tally.voters],
  );
  return (
    <section className="grid gap-2" aria-labelledby="post-poll">
      <h3 id="post-poll" className="font-[550] text-foreground">
        Poll: {tally.poll.question}
      </h3>
      <p className="text-muted-foreground tabular-nums">
        {count(tally.voters)} {tally.voters === 1 ? "person" : "people"} voted
        {tally.via
          ? ` (${count(tally.via.web)} on the site, ${count(tally.via.email)} from the email)`
          : ""}
        . {tally.poll.multiple ? "Several answers each." : "One answer each."}{" "}
        {closing ? `${closing}. ` : ""}
        Results show {pollResultsLabels[tally.poll.results].toLowerCase()}.
      </p>
      <DataTable
        data={tally.answers}
        columns={columns}
        getRowId={(answer) => answer.id}
        dense
        pageSize={10}
        hideFooterWhenSinglePage
        ariaLabel="Poll results"
      />
      <p className="text-muted-foreground leading-[1.5]">
        Share is of the people who voted, so with several answers each it adds
        up to more than 100%. Each subscriber's vote counts once, however many
        times they click.
      </p>
    </section>
  );
}

const clickLinkColumns = [
  clickLinkCol.accessor("url", {
    header: "Link",
    cell: (info) => (
      <a
        href={info.getValue()}
        target="_blank"
        rel="noreferrer"
        className="block max-w-64 truncate text-foreground"
        title={info.getValue()}
      >
        {info.getValue()}
      </a>
    ),
  }),
  clickLinkCol.accessor("total", {
    header: () => <span className="block text-right">Clicks</span>,
    cell: (info) => (
      <span className="block text-right tabular-nums">
        {count(info.getValue())}
      </span>
    ),
  }),
  clickLinkCol.accessor("unique", {
    header: () => <span className="block text-right">People</span>,
    cell: (info) => (
      <span className="block text-right tabular-nums">
        {count(info.getValue())}
      </span>
    ),
  }),
];

/** A post's send and what it did. */
export function PostResults({
  postId,
  readOnly,
  onChanged,
}: {
  postId: string;
  readOnly: boolean;
  onChanged: (saved: AdminPost) => void;
}) {
  const results = useQuery({
    ...postResultsOptions(postId),
    refetchInterval: (query) =>
      going(query.state.data?.send ?? null) ? 5000 : false,
  });
  if (results.isError)
    return <QueryError error={results.error} retry={() => results.refetch()} />;
  const data = results.data;
  if (!data) return <p className="text-muted-foreground">Loading results…</p>;
  if (!data.send)
    return data.poll ? (
      <div className="grid gap-6">
        <p className="text-muted-foreground">
          It hasn't been emailed. Its poll's votes from the site are below.
        </p>
        <PollSection tally={data.poll} />
      </div>
    ) : (
      <p className="text-muted-foreground">
        It hasn't been emailed, so there's nothing to show yet.
      </p>
    );
  const high = data.complaintRate >= complaintRates.ceiling;
  const watch = !high && data.complaintRate >= complaintRates.target;
  return (
    <div className="grid gap-4">
      <SendProgress
        postId={postId}
        send={data.send}
        readOnly={readOnly}
        onChanged={onChanged}
      />
      {high && (
        <Alert tone="danger" title="Too many complaints">
          {percent(data.complaintRate)} of the people it reached marked it as
          spam. Above {percent(complaintRates.ceiling)}, inboxes start to put
          your emails in spam. Sending pauses on its own if it stays there.
        </Alert>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Tile label="Delivered" value={count(data.delivered)} />
        <Tile
          label="Bounced"
          value={count(data.bounced)}
          hint="Addresses that bounce for good are suppressed."
        />
        <Tile
          label="Complaints"
          value={count(data.complaints)}
          hint={
            <span className={high ? "text-destructive" : undefined}>
              {percent(data.complaintRate)}
              {high
                ? `, over the ${percent(complaintRates.ceiling)} ceiling`
                : watch
                  ? `, over the ${percent(complaintRates.target)} target`
                  : `, under the ${percent(complaintRates.target)} target`}
            </span>
          }
        />
        <Tile label="Unsubscribes" value={count(data.unsubscribes)} />
        <Tile
          label={opensLabel}
          value={count(data.opens.total)}
          hint={`${count(data.opens.machine)} look like machine opens. Don't judge a post by opens.`}
        />
        <Tile
          label="Clicks"
          value={count(data.clicks.total)}
          hint={`${count(data.clicks.unique)} people clicked`}
        />
        <Tile
          label="New subscribers"
          value={count(data.newSubscribers)}
          hint="Signed up from a click in this post."
        />
      </div>
      {data.poll && <PollSection tally={data.poll} />}
      {data.subjectTest && <SubjectTestSection test={data.subjectTest} />}
      <RevenueSection revenue={data.revenue} />
      <section className="grid gap-2" aria-labelledby="post-links">
        <h3 id="post-links" className="font-[550] text-foreground">
          Clicks by link
        </h3>
        {data.clicks.links.length === 0 ? (
          <p className="text-muted-foreground">No clicks yet.</p>
        ) : (
          <DataTable
            data={data.clicks.links}
            columns={clickLinkColumns}
            getRowId={(link) => link.url}
            dense
            pageSize={10}
            hideFooterWhenSinglePage
            ariaLabel="Clicks by link"
          />
        )}
      </section>
    </div>
  );
}
