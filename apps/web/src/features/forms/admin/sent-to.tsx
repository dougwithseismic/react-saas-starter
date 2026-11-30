/*
 * Where one answer went (PRD 74), in its inbox drawer: each destination and
 * webhook with what happened, and Retry for one that failed or was skipped.
 */
import {
  type FormDelivery,
  isReadOnly,
  type Submission,
} from "@repo/contracts";
import { Badge, Button, Tooltip, toast } from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { RotateCcw } from "lucide-react";
import { relativeTime } from "../../account/shared";
import { sessionOptions } from "../../auth/queries";
import { deliveriesOptions, retryDelivery } from "../api";
import { destinationIcons } from "./connect";

const statusBadge = {
  sent: { label: "Sent", variant: "success" },
  pending: { label: "Sending", variant: "warning" },
  failed: { label: "Failed", variant: "destructive" },
  skipped: { label: "Skipped", variant: "neutral" },
} as const;

function Line({
  formId,
  submissionId,
  delivery,
  readOnly,
}: {
  formId: string;
  submissionId: string;
  delivery: FormDelivery;
  readOnly: boolean;
}) {
  const queryClient = useQueryClient();
  const retry = useMutation({
    mutationFn: () => retryDelivery(formId, submissionId, delivery.id),
    onSuccess: (next) => {
      queryClient.setQueryData(
        deliveriesOptions(formId, submissionId).queryKey,
        next,
      );
      toast.success("Sending it again");
    },
    onError: (error) => toast.error(error.message),
  });
  const Icon = destinationIcons[delivery.kind];
  const badge =
    delivery.status === "pending" && delivery.error
      ? { label: "Retrying", variant: "warning" as const }
      : statusBadge[delivery.status];
  const detail = [
    delivery.error,
    delivery.attempts > 1 ? `${delivery.attempts} tries` : null,
    relativeTime(delivery.at),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <li className="grid gap-0.5 px-2.5 py-1.5">
      <span className="flex min-h-6 items-center gap-2">
        <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate text-foreground">
          {delivery.label}
        </span>
        <Badge variant={badge.variant}>{badge.label}</Badge>
        {delivery.retryable && !readOnly && (
          <Tooltip content="Send it again">
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Retry ${delivery.label}`}
              loading={retry.isPending}
              onClick={() => retry.mutate()}
            >
              <RotateCcw />
            </Button>
          </Tooltip>
        )}
      </span>
      <span className="pl-6 text-(--fr-text-muted) leading-[1.5]">
        {detail}
      </span>
    </li>
  );
}

export function SentTo({
  formId,
  submission,
}: {
  formId: string;
  submission: Submission;
}) {
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  const typed = Boolean(submission.context.addedBy);
  const spam = submission.status === "spam";
  const query = useQuery({
    ...deliveriesOptions(formId, submission.id),
    enabled: !typed,
  });
  const deliveries = query.data?.deliveries ?? [];
  const note = typed
    ? "Typed in by hand, so it wasn't sent anywhere."
    : spam && !deliveries.length
      ? "Spam isn't sent anywhere. Restore it and it goes once."
      : query.isSuccess && !deliveries.length
        ? null
        : undefined;
  return (
    <>
      <h3 className="border-border border-t px-2.5 pt-3 pb-1 font-[550] text-foreground">
        Sent to
      </h3>
      {query.isError ? (
        <p className="px-2.5 py-1.5 text-destructive">{query.error.message}</p>
      ) : note ? (
        <p className="px-2.5 py-1.5 text-(--fr-text-muted)">{note}</p>
      ) : note === null ? (
        <p className="px-2.5 py-1.5 text-(--fr-text-muted)">
          Not sent anywhere.{" "}
          <Link
            to="/admin/forms/$formId"
            params={{ formId }}
            search={{ tab: "connect" }}
            className="text-tint hover:underline"
          >
            Connect
          </Link>{" "}
          sets where new answers go: email, Slack, the newsletter or a webhook.
        </p>
      ) : (
        <ul className="grid">
          {deliveries.map((delivery) => (
            <Line
              key={delivery.id}
              formId={formId}
              submissionId={submission.id}
              delivery={delivery}
              readOnly={readOnly}
            />
          ))}
        </ul>
      )}
    </>
  );
}
