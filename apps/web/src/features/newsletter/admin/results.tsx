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
  Progress,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { QueryError } from "../../../components/query-state";
import { post } from "../../../lib/api";
import { Tile } from "../../admin/list";
import { postApi, postResultsOptions, refreshNewsletter } from "../queries";
import { count, money, percent, when } from "./shared";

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
  return (
    <section className="grid gap-2" aria-labelledby="post-subject-test">
      <h3 id="post-subject-test" className="font-[550] text-foreground">
        Subject test
      </h3>
      {test.skipped ? (
        <p className="text-muted-foreground">{test.skipped}</p>
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Subject</TableHead>
                <TableHead className="text-right">Sent</TableHead>
                <TableHead className="text-right">Clicked</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {test.arms.map((arm) => (
                <TableRow key={arm.variant}>
                  <TableCell className="max-w-0">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-foreground">
                        {arm.subject}
                      </span>
                      {test.winner === arm.variant && (
                        <Badge variant="success">Winner</Badge>
                      )}
                    </span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {count(arm.sent)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {count(arm.clickers)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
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
  const rows = [
    { label: "Last touch", touch: revenue.lastTouch },
    { label: "First touch", touch: revenue.firstTouch },
  ];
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
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead />
            <TableHead className="text-right">Sign-ups</TableHead>
            <TableHead className="text-right">Paid</TableHead>
            <TableHead className="text-right">Orders</TableHead>
            <TableHead className="text-right">Revenue</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(({ label, touch }) => (
            <TableRow key={label}>
              <TableCell className="text-foreground">{label}</TableCell>
              <TableCell className="text-right tabular-nums">
                {count(touch.signups)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {count(touch.paid)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {count(touch.orders)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {money(touch.revenue)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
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
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Answer</TableHead>
            <TableHead className="text-right">Votes</TableHead>
            <TableHead className="text-right">Share</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {tally.answers.map((answer) => (
            <TableRow key={answer.id}>
              <TableCell className="max-w-0">
                <span
                  className="block truncate text-foreground"
                  title={answer.label}
                >
                  {answer.label}
                </span>
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {count(answer.votes)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {pollShare(answer.votes, tally.voters)}%
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <p className="text-muted-foreground leading-[1.5]">
        Share is of the people who voted, so with several answers each it adds
        up to more than 100%. Each subscriber's vote counts once, however many
        times they click.
      </p>
    </section>
  );
}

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
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Link</TableHead>
                <TableHead className="text-right">Clicks</TableHead>
                <TableHead className="text-right">People</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.clicks.links.map((link) => (
                <TableRow key={link.url}>
                  <TableCell className="max-w-0">
                    <a
                      href={link.url}
                      target="_blank"
                      rel="noreferrer"
                      className="block truncate text-foreground"
                      title={link.url}
                    >
                      {link.url}
                    </a>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {count(link.total)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {count(link.unique)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>
    </div>
  );
}
