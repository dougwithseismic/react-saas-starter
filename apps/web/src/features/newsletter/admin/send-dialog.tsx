/*
 * Publishing a post (PRD 100, part A). A post that goes by email and
 * hasn't been published before is emailed when it publishes, once: the
 * send dialog shows exactly who gets it, the pre-send check, a test send,
 * and why a send would be refused. Scheduling picks a time in the future;
 * a post that's only on the web, or was published before, just publishes.
 */
import {
  type AdminPost,
  adminPostSchema,
  newsletterLimits,
  postPath,
  scheduleLeadMs,
  sendsEmail,
  showsOnWeb,
  testSendResultSchema,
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Field,
  Input,
  Progress,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Send } from "lucide-react";
import { useId, useState } from "react";
import { post } from "../../../lib/api";
import { ApiError } from "../../../lib/auth-client";
import { CampaignReach } from "../../email/campaigns/reach";
import { fromLocalInput, toLocalInput } from "../../experiments/schedule";
import {
  postApi,
  postAudienceOptions,
  presendCheckOptions,
  sendingOptions,
} from "../queries";
import { count, people, when } from "./shared";

/** It's emailed when it next publishes: by email, and never published. */
export const emailsOnPublish = (
  saved: Pick<AdminPost, "publishedAt" | "delivery">,
) => !saved.publishedAt && sendsEmail(saved.delivery);

const kb = (bytes: number) => `${Math.round(bytes / 1000)} KB`;

/** The exact recipients now, in one line with its split. */
export function AudienceLine({ postId }: { postId: string }) {
  const audience = useQuery(postAudienceOptions(postId));
  if (audience.isError)
    return <p className="text-destructive">{audience.error.message}</p>;
  if (!audience.data) return <p className="text-muted-foreground">Counting…</p>;
  const { total, free, paid, excluded } = audience.data;
  return (
    <div className="grid gap-0.5 rounded-md bg-(--fr-input) px-3 py-2.5">
      <span className="font-[650] text-[15px] text-foreground">
        {people(total)}
      </span>
      <span className="text-muted-foreground">
        {count(free)} free · {count(paid)} paid · {count(excluded)} left out
        (suppressed, or not in the post's segment)
      </span>
    </div>
  );
}

/**
 * Who it goes to: a post's split, or a campaign's reach with who it leaves
 * out and why (PRD 145, part C).
 */
function GoesTo({ saved }: { saved: AdminPost }) {
  return saved.kind === "campaign" ? (
    <CampaignReach campaignId={saved.id} />
  ) : (
    <AudienceLine postId={saved.id} />
  );
}

/** How a post's subject line test will split its send (part B). */
export function SubjectTestNote({ saved }: { saved: AdminPost }) {
  const test = saved.subjectTest;
  if (!test || !saved.subjectB) return null;
  return (
    <p className="text-muted-foreground leading-[1.5]">
      Subject test: “{saved.subject || saved.title}” and “{saved.subjectB}” each
      go to {test.sample / 2}% of them. After {test.waitHours}{" "}
      {test.waitHours === 1 ? "hour" : "hours"}, the one more people clicked
      goes to the rest.
    </p>
  );
}

/**
 * Publishes a saved post that goes by email for the first time: the
 * people it goes to, the check, a test, and the button that sends.
 */
export function SendDialog({
  saved,
  open,
  onOpenChange,
  onPublished,
}: {
  saved: AdminPost;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPublished: (published: AdminPost) => void;
}) {
  const sending = useQuery({ ...sendingOptions, enabled: open });
  const audience = useQuery({
    ...postAudienceOptions(saved.id),
    enabled: open,
  });
  const check = useQuery({ ...presendCheckOptions(saved.id), enabled: open });
  const [error, setError] = useState<string | null>(null);
  const test = useMutation({
    mutationFn: () => post(`${postApi(saved.id)}/test`, testSendResultSchema),
  });
  const publish = useMutation({
    mutationFn: () => post(`${postApi(saved.id)}/publish`, adminPostSchema),
    onSuccess: (published) => {
      onOpenChange(false);
      onPublished(published);
    },
    onError: (failure) => setError(failure.message),
  });
  const blocked = sending.data?.blocked ?? null;
  const paused = sending.data?.health.paused ?? null;
  const issues = check.data?.issues ?? [];
  const errors = issues.filter((issue) => issue.level === "error");
  const warnings = issues.filter((issue) => issue.level === "warning");
  const total = audience.data?.total;
  const bytes = check.data?.bytes ?? 0;
  // Fresh numbers only: a cached count from before a save isn't sent on.
  const ready =
    !!check.data &&
    !!audience.data &&
    !!sending.data &&
    !check.isFetching &&
    !audience.isFetching &&
    !sending.isFetching &&
    !errors.length &&
    !blocked;
  const close = (next: boolean) => {
    if (!next) {
      setError(null);
      test.reset();
    }
    onOpenChange(next);
  };
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <div className="grid gap-1">
          <DialogTitle>
            {saved.kind === "campaign"
              ? "Send the campaign"
              : "Publish and send"}
          </DialogTitle>
          <DialogDescription>
            {showsOnWeb(saved.delivery)
              ? `It goes on the site at ${postPath(saved.slug)} and to these people's inboxes, once. You can't unsend it.`
              : "It goes to these people's inboxes, once. You can't unsend it."}
          </DialogDescription>
        </div>

        <section className="grid gap-2" aria-labelledby="send-to">
          <h3 id="send-to" className="font-[550] text-foreground">
            Goes to
          </h3>
          <GoesTo saved={saved} />
          <SubjectTestNote saved={saved} />
          {total === 0 && (
            <p className="text-muted-foreground">
              Nobody in this segment can get it yet.{" "}
              {saved.kind === "campaign" ? "Sending" : "Publishing"} still
              counts as its one send, so people who join later won't get it.
            </p>
          )}
        </section>

        {blocked && (
          <Alert tone="warning" title="It can't send to subscribers yet">
            {blocked} Fix it in Sending, or send a test to your own list.
          </Alert>
        )}
        {paused && !blocked && (
          <Alert tone="danger" title="Sending is paused">
            {paused.reason} It's queued until you resume sending.
          </Alert>
        )}

        <section className="grid gap-2" aria-labelledby="send-check">
          <h3 id="send-check" className="font-[550] text-foreground">
            Before it goes
          </h3>
          {check.isError ? (
            <p className="text-destructive">{check.error.message}</p>
          ) : !check.data ? (
            <p className="text-muted-foreground">Checking the email…</p>
          ) : (
            <>
              {issues.length === 0 ? (
                <p className="text-foreground">
                  Nothing to fix: {count(check.data.links)} links and{" "}
                  {count(check.data.images)} images, all fine.
                </p>
              ) : (
                <ul className="grid gap-1.5">
                  {[...errors, ...warnings].map((issue) => (
                    <li
                      key={`${issue.kind}-${issue.message}`}
                      className="flex items-start gap-2"
                    >
                      <Badge
                        variant={
                          issue.level === "error" ? "destructive" : "warning"
                        }
                      >
                        {issue.level === "error" ? "Fix" : "Check"}
                      </Badge>
                      <span className="text-foreground leading-[1.5]">
                        {issue.message}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <div className="grid gap-1">
                <Progress
                  label="The email's size against Gmail's clip"
                  value={(bytes / newsletterLimits.clipBytes) * 100}
                  tone={
                    bytes >= newsletterLimits.clipBytes
                      ? "destructive"
                      : bytes >= newsletterLimits.clipWarnBytes
                        ? "warning"
                        : "success"
                  }
                />
                <span className="text-muted-foreground">
                  {kb(bytes)} of the {kb(newsletterLimits.clipBytes)} Gmail
                  shows before it clips the rest.
                </span>
              </div>
              {errors.length > 0 && (
                <p className="text-destructive">
                  Fix {errors.length === 1 ? "that" : "those"} first. Warnings
                  don't stop it.
                </p>
              )}
            </>
          )}
        </section>

        <section className="grid gap-2" aria-labelledby="send-test">
          <h3 id="send-test" className="font-[550] text-foreground">
            Send a test
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              loading={test.isPending}
              onClick={() => test.mutate()}
            >
              <Send />
              Send a test
            </Button>
            <span className="text-muted-foreground" aria-live="polite">
              {test.isError
                ? null
                : test.data
                  ? `Sent to ${test.data.sentTo.join(", ")}.`
                  : saved.subjectTest && saved.subjectB
                    ? "Goes to you and your test list once with each subject, with the free copy too when there's a paywall break."
                    : "Goes to you and your test list, with the free copy too when there's a paywall break."}
            </span>
          </div>
          {test.isError && (
            <p role="alert" className="text-destructive">
              {test.error.message}
            </p>
          )}
        </section>

        {error && (
          <Alert tone="danger" title="It didn't send">
            {error}
          </Alert>
        )}

        <DialogFooter>
          <Button variant="secondary" onClick={() => close(false)}>
            Cancel
          </Button>
          <Button
            disabled={!ready}
            loading={publish.isPending}
            onClick={() => {
              setError(null);
              publish.mutate();
            }}
          >
            {saved.kind === "campaign"
              ? total === undefined
                ? "Send"
                : `Send to ${people(total)}`
              : total === undefined
                ? "Publish and send"
                : `Publish and send to ${people(total)}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Publishes a saved post that isn't emailed: web only, or sent before. */
export function PublishDialog({
  saved,
  open,
  onOpenChange,
  onPublished,
}: {
  saved: AdminPost;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPublished: (published: AdminPost) => void;
}) {
  const publish = useMutation({
    mutationFn: () => post(`${postApi(saved.id)}/publish`, adminPostSchema),
    onSuccess: (published) => {
      onOpenChange(false);
      onPublished(published);
    },
  });
  const again = !!saved.publishedAt;
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) publish.reset();
        onOpenChange(next);
      }}
    >
      <AlertDialogContent>
        <AlertDialogTitle>
          {again ? "Publish it again?" : "Publish this post?"}
        </AlertDialogTitle>
        <AlertDialogDescription>
          {showsOnWeb(saved.delivery)
            ? `It goes on the site at ${postPath(saved.slug)} and in the archive.`
            : "It's marked published."}{" "}
          {again
            ? "It's been published before, so it isn't emailed again."
            : "It goes on the web only, so nobody is emailed."}
        </AlertDialogDescription>
        {publish.isError && (
          <p role="alert" className="text-destructive">
            {publish.error.message}
          </p>
        )}
        <div className="flex justify-end gap-2.5">
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="primary"
            disabled={publish.isPending}
            onClick={(event) => {
              event.preventDefault();
              publish.mutate();
            }}
          >
            {publish.isPending ? "Publishing…" : "Publish"}
          </AlertDialogAction>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}

const hour = 60 * 60 * 1000;
/** The top of the next hour, at least a few minutes away. */
const nextHour = () =>
  new Date(Math.ceil((Date.now() + 10 * 60_000) / hour) * hour).toISOString();

const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/**
 * Schedules a saved post: publishes (and, by email the first time, sends)
 * at a time in the future. `initial` fills the time: an agent's request.
 */
export function ScheduleDialog({
  saved,
  initial,
  open,
  onOpenChange,
  onScheduled,
}: {
  saved: AdminPost;
  initial?: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onScheduled: (scheduled: AdminPost) => void;
}) {
  const id = useId();
  const [value, setValue] = useState(() =>
    toLocalInput(
      initial && Date.parse(initial) > Date.now() + scheduleLeadMs
        ? initial
        : (saved.scheduledAt ?? nextHour()),
    ),
  );
  const [error, setError] = useState<string | null>(null);
  const emails = emailsOnPublish(saved);
  const sending = useQuery({ ...sendingOptions, enabled: open && emails });
  const blocked = emails ? (sending.data?.blocked ?? null) : null;
  const schedule = useMutation({
    mutationFn: (at: string) =>
      post(`${postApi(saved.id)}/schedule`, adminPostSchema, { at }),
    onSuccess: (scheduled) => {
      onOpenChange(false);
      onScheduled(scheduled);
    },
    onError: (failure) =>
      setError(
        failure instanceof ApiError && failure.code === "SENDING_BLOCKED"
          ? `${failure.message} Fix it in Sending first.`
          : failure.message,
      ),
  });
  const close = (next: boolean) => {
    if (!next) setError(null);
    onOpenChange(next);
  };
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <form
          className="grid gap-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            const at = fromLocalInput(value);
            if (!at) return setError("Pick a date and time");
            if (Date.parse(at) < Date.now() + scheduleLeadMs)
              return setError("Pick a time in the future");
            schedule.mutate(at);
          }}
        >
          <div className="grid gap-1">
            <DialogTitle>Schedule</DialogTitle>
            <DialogDescription>
              {saved.kind === "campaign"
                ? "It's emailed at this time, once. Until then it stays a draft."
                : emails
                  ? "It publishes and is emailed at this time, once. Until then it stays a draft nobody sees."
                  : "It publishes at this time. Until then nobody sees it."}
            </DialogDescription>
          </div>
          <Field
            label={saved.kind === "campaign" ? "Send at" : "Publish at"}
            htmlFor={id}
            hint={`Your time (${timeZone()}).`}
            error={error}
          >
            <Input
              id={id}
              type="datetime-local"
              value={value}
              aria-invalid={!!error || undefined}
              onChange={(event) => {
                setValue(event.target.value);
                setError(null);
              }}
            />
          </Field>
          {emails && (
            <div className="grid gap-1.5">
              <span className="text-foreground">Goes to, as of now</span>
              <GoesTo saved={saved} />
              <span className="text-muted-foreground">
                Counted again when it sends: people who join or leave by then
                are counted then.
              </span>
              <SubjectTestNote saved={saved} />
            </div>
          )}
          {blocked && (
            <Alert tone="warning" title="It can't send to subscribers yet">
              {blocked}
            </Alert>
          )}
          <DialogFooter>
            <Button
              variant="secondary"
              type="button"
              onClick={() => close(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!!blocked}
              loading={schedule.isPending}
            >
              Schedule
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** "Publishes Tue 2 Dec, 09:00", for the editor's header. */
export const scheduledLine = (
  saved: Pick<AdminPost, "scheduledAt" | "kind">,
) =>
  saved.scheduledAt
    ? `${saved.kind === "campaign" ? "Sends" : "Publishes"} ${when(saved.scheduledAt)}`
    : null;
