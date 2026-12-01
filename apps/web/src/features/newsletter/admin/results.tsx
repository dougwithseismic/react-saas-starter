/*
 * What a sent post did (PRD 100, part A): its send as it goes, with Cancel
 * and Resume; then delivered, bounces, complaints against the ceiling,
 * unsubscribes, opens (labelled for what they are), clicks by link and the
 * subscribers it brought in. Reads again every few seconds while it sends.
 */
import {
  type AdminPost,
  adminPostSchema,
  complaintRates,
  opensLabel,
  type SendSummary,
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
import { count, percent, when } from "./shared";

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
    return (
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
