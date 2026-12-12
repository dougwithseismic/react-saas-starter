/*
 * Admin → Newsletter → Grow (PRD 100, part B): the welcome emails new
 * subscribers and paid upgrades get, each written in the rich text editor
 * with its delay, and referrals: on or off, the milestones and their
 * rewards, and totals; and recommendations of other newsletters (part
 * C2). Counts only: no subscriber's address is listed here,
 * so a viewer sees the same page without the controls.
 */
import {
  type GrowOverview,
  newsletterLimits,
  okSchema,
  type ReferralReward,
  type ReferralRewardInput,
  type ReferralRewardKind,
  referralLimits,
  referralRewardInputSchema,
  referralRewardKindLabels,
  referralRewardKinds,
  referralRewardSchema,
  referralSettingsInputSchema,
  testSendResultSchema,
  type WelcomeEmail,
  type WelcomeEmailInput,
  type WelcomeSequence,
  welcomeEmailInputSchema,
  welcomeEmailLabel,
  welcomeEmailSchema,
  welcomeMaxDelayDays,
  welcomeSequenceLabels,
  welcomeSequences,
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsCard,
  Switch,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { post, remove } from "../../../lib/api";
import { queryClient } from "../../../lib/query-client";
import { ListToolbar, Tile } from "../../admin/list";
import { MarkdownEditor } from "../../markdown/markdown-editor";
import { growOptions, newsletterApi, refreshNewsletter } from "../queries";
import { RecommendationsCard } from "./recommendations";
import { count, counter, NewsletterTabs, people, useReadOnly } from "./shared";

const after: Record<WelcomeSequence, string> = {
  welcome: "they confirm",
  paid: "they upgrade",
};

/** "Straight after they confirm", "2 days after they confirm". */
const delayLine = (email: Pick<WelcomeEmail, "sequence" | "delayDays">) =>
  email.delayDays === 0
    ? `Straight after ${after[email.sequence]}`
    : `${email.delayDays} ${email.delayDays === 1 ? "day" : "days"} after ${after[email.sequence]}`;

const inputOf = (email: WelcomeEmail): WelcomeEmailInput => ({
  enabled: email.enabled,
  delayDays: email.delayDays,
  subject: email.subject,
  preheader: email.preheader,
  body: email.body,
});

/* Welcome emails ---------------------------------------------------------- */

function WelcomeEditor({
  email,
  readOnly,
  onClose,
}: {
  email: WelcomeEmail;
  readOnly: boolean;
  onClose: () => void;
}) {
  const ids = {
    enabled: useId(),
    delay: useId(),
    subject: useId(),
    preheader: useId(),
    body: useId(),
  };
  const [saved, setSaved] = useState(() => inputOf(email));
  const [draft, setDraft] = useState(saved);
  const [attempted, setAttempted] = useState(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const parsed = welcomeEmailInputSchema.safeParse(draft);
  const issue = (key: keyof WelcomeEmailInput) =>
    attempted && !parsed.success
      ? (parsed.error.issues.find((each) => each.path[0] === key)?.message ??
        null)
      : null;
  const set = <K extends keyof WelcomeEmailInput>(
    key: K,
    value: WelcomeEmailInput[K],
  ) => setDraft((current) => ({ ...current, [key]: value }));
  const path = `${newsletterApi}/welcome/${encodeURIComponent(email.id)}`;
  const save = useMutation({
    mutationFn: (body: WelcomeEmailInput) =>
      post(path, welcomeEmailSchema, body, "PUT"),
    onSuccess: (next) => {
      const input = inputOf(next);
      setSaved(input);
      setDraft(input);
      setAttempted(false);
      refreshNewsletter();
      toast.success("Saved");
    },
    onError: (error) => toast.error(error.message),
  });
  const test = useMutation({
    mutationFn: () => post(`${path}/test`, testSendResultSchema),
    onSuccess: ({ sentTo }) => toast.success(`Sent to ${sentTo.join(", ")}`),
    onError: (error) => toast.error(error.message),
  });
  const written = Boolean(saved.subject && saved.body.trim());
  return (
    <form
      noValidate
      aria-label={`Edit ${welcomeEmailLabel(email.id).toLowerCase()}`}
      className="grid gap-4 border-border border-t pt-4"
      onSubmit={(event) => {
        event.preventDefault();
        setAttempted(true);
        if (!parsed.success) {
          toast.error("Check the marked fields before saving.");
          return;
        }
        save.mutate(parsed.data);
      }}
    >
      <fieldset disabled={readOnly} className="grid gap-4">
        <legend className="sr-only">Welcome email {email.step}</legend>
        <div className="flex items-start gap-2.5">
          <Switch
            id={ids.enabled}
            className="mt-px"
            checked={draft.enabled}
            onCheckedChange={(on) => set("enabled", on)}
          />
          <label htmlFor={ids.enabled} className="grid gap-0.5">
            <span className="text-foreground">Send this email</span>
            <span className="text-muted-foreground leading-[1.5]">
              Turning it off skips everyone still waiting for it.
            </span>
          </label>
        </div>
        {issue("enabled") && (
          <p role="alert" className="text-destructive">
            {issue("enabled")}
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-[10rem_minmax(0,1fr)]">
          <Field
            label="Days after"
            htmlFor={ids.delay}
            hint={`0 sends it straight away. Up to ${welcomeMaxDelayDays}.`}
            error={issue("delayDays")}
          >
            <Input
              id={ids.delay}
              type="number"
              inputMode="numeric"
              min={0}
              max={welcomeMaxDelayDays}
              value={String(draft.delayDays)}
              onChange={(event) =>
                set(
                  "delayDays",
                  Math.max(
                    0,
                    Math.min(
                      welcomeMaxDelayDays,
                      Math.trunc(Number(event.target.value) || 0),
                    ),
                  ),
                )
              }
            />
          </Field>
          <Field
            label="Subject"
            htmlFor={ids.subject}
            hint={counter(draft.subject, newsletterLimits.subject)}
            error={issue("subject")}
          >
            <Input
              id={ids.subject}
              value={draft.subject}
              maxLength={newsletterLimits.subject}
              onChange={(event) => set("subject", event.target.value)}
            />
          </Field>
        </div>
        <Field
          label="Preview line"
          htmlFor={ids.preheader}
          optional
          hint={`${counter(draft.preheader, newsletterLimits.preheader)}. The words inboxes show after the subject.`}
          error={issue("preheader")}
        >
          <Input
            id={ids.preheader}
            value={draft.preheader}
            maxLength={newsletterLimits.preheader}
            onChange={(event) => set("preheader", event.target.value)}
          />
        </Field>
      </fieldset>
      <Field label="Email" htmlFor={ids.body} error={issue("body")}>
        <MarkdownEditor
          id={ids.body}
          kind="newsletter-welcome-body"
          label="Email"
          value={draft.body}
          limit={newsletterLimits.body}
          outline="article"
          minHeight={220}
          readOnly={readOnly}
          placeholder="Say hello, and what they'll get…"
          onChange={(body) => set("body", body)}
        />
      </Field>
      <p className="text-muted-foreground leading-[1.5]">
        It carries the same footer as every issue: your address, Manage what you
        get, Unsubscribe, and Refer a friend while referrals are on.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {!readOnly && (
          <>
            <Button type="submit" size="sm" loading={save.isPending}>
              Save
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={dirty || !written}
              title={
                !written
                  ? "Write it and save it first"
                  : dirty
                    ? "Save it first: a test sends the saved email"
                    : undefined
              }
              loading={test.isPending}
              onClick={() => test.mutate()}
            >
              Send a test
            </Button>
          </>
        )}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="ml-auto"
          onClick={onClose}
        >
          {dirty && !readOnly ? "Close without saving" : "Close"}
        </Button>
      </div>
    </form>
  );
}

function WelcomeRow({
  email,
  open,
  readOnly,
  onOpen,
  onClose,
}: {
  email: WelcomeEmail;
  open: boolean;
  readOnly: boolean;
  onOpen: () => void;
  onClose: () => void;
}) {
  const { stats } = email;
  return (
    <li className="grid gap-3 rounded-md bg-(--fr-input) px-3 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="font-[550] text-foreground">Email {email.step}</span>
        <Badge variant={email.enabled ? "success" : "neutral"}>
          {email.enabled ? "On" : "Off"}
        </Badge>
        <span className="text-muted-foreground">{delayLine(email)}</span>
        {!open && (
          <Button
            size="sm"
            variant="secondary"
            className="ml-auto"
            onClick={onOpen}
          >
            {readOnly ? "View" : email.subject ? "Edit" : "Write it"}
          </Button>
        )}
      </div>
      <p className="truncate text-foreground">
        {email.subject || (
          <span className="text-muted-foreground">Not written yet</span>
        )}
      </p>
      <p className="text-muted-foreground tabular-nums">
        {count(stats.sent)} sent · {count(stats.waiting)} waiting ·{" "}
        {count(stats.clickers)} clicked · {count(stats.opens)} opened ·{" "}
        {count(stats.unsubscribes)} unsubscribed
      </p>
      {open && (
        <WelcomeEditor email={email} readOnly={readOnly} onClose={onClose} />
      )}
    </li>
  );
}

function WelcomeCard({
  data,
  readOnly,
}: {
  data: GrowOverview;
  readOnly: boolean;
}) {
  const { email: openId } = useSearch({ from: "/admin/newsletter/grow" });
  const navigate = useNavigate({ from: "/admin/newsletter/grow" });
  const show = (email: string | undefined) =>
    void navigate({ search: { email }, replace: true });
  return (
    <SettingsCard
      find="newsletter.welcome"
      title="Welcome emails"
      description="Up to three emails each, on their own delay. New subscribers get theirs once they confirm; members get the paid ones when they upgrade. They go through the same sending as posts, so suppressions, the warm-up and unsubscribes apply."
    >
      {welcomeSequences.map((sequence) => (
        <section
          key={sequence}
          aria-labelledby={`welcome-${sequence}`}
          className="grid gap-2"
        >
          <h3 id={`welcome-${sequence}`} className="font-[550] text-foreground">
            {welcomeSequenceLabels[sequence]}
          </h3>
          <ul className="grid gap-2">
            {data.welcome
              .filter((email) => email.sequence === sequence)
              .map((email) => (
                <WelcomeRow
                  key={`${email.id}-${email.updatedAt ?? ""}`}
                  email={email}
                  open={openId === email.id}
                  readOnly={readOnly}
                  onOpen={() => show(email.id)}
                  onClose={() => show(undefined)}
                />
              ))}
          </ul>
        </section>
      ))}
    </SettingsCard>
  );
}

/* Referrals --------------------------------------------------------------- */

function ReferralsCard({
  data,
  readOnly,
}: {
  data: GrowOverview;
  readOnly: boolean;
}) {
  const id = useId();
  const { referrals } = data;
  const toggle = useMutation({
    mutationFn: (on: boolean) =>
      post(
        `${newsletterApi}/referrals`,
        referralSettingsInputSchema,
        { on },
        "PUT",
      ),
    onSuccess: ({ on }) => {
      queryClient.setQueryData(growOptions.queryKey, (current) =>
        current
          ? { ...current, referrals: { ...current.referrals, on } }
          : current,
      );
      refreshNewsletter();
      toast.success(on ? "Referrals are on" : "Referrals are off");
    },
    onError: (error) => toast.error(error.message),
  });
  const { totals } = referrals;
  return (
    <SettingsCard
      find="referral"
      title="Referrals"
      description="Each subscriber gets their own link and a page with their count; no one sees anyone else's. A referral counts once the friend confirms their address. Signing up yourself again, or from a throwaway inbox, doesn't count. Referrals never earn affiliate commission."
    >
      <div className="flex items-start gap-2.5">
        <Switch
          id={id}
          className="mt-px"
          checked={referrals.on}
          disabled={readOnly || toggle.isPending}
          onCheckedChange={(on) => toggle.mutate(on)}
        />
        <label htmlFor={id} className="grid gap-0.5">
          <span className="text-foreground">Turn on referrals</span>
          <span className="text-muted-foreground leading-[1.5]">
            Adds “Refer a friend” to every email's footer. While off, links
            count nothing.
          </span>
        </label>
      </div>
      <div className="grid grid-cols-5 gap-2 max-lg:grid-cols-3 max-sm:grid-cols-2">
        <Tile
          label="Referrers"
          value={count(totals.referrers)}
          hint="With a confirmed referral"
        />
        <Tile label="Confirmed" value={count(totals.confirmed)} />
        <Tile
          label="Waiting"
          value={count(totals.pending)}
          hint="Not confirmed yet"
        />
        <Tile
          label="Refused"
          value={count(totals.refused)}
          hint="Self or throwaway"
        />
        <Tile label="Rewards granted" value={count(totals.granted)} />
      </div>
    </SettingsCard>
  );
}

type RewardDraft = {
  referrals: string;
  kind: ReferralRewardKind;
  title: string;
  message: string;
  downloadId: string | null;
  courseId: string | null;
  code: string;
  enabled: boolean;
};

const draftOf = (reward: ReferralReward | null): RewardDraft => ({
  referrals: reward ? String(reward.referrals) : "",
  kind: reward?.kind ?? "thanks",
  title: reward?.title ?? "",
  message: reward?.message ?? "",
  downloadId: reward?.downloadId ?? null,
  courseId: reward?.courseId ?? null,
  code: reward?.code ?? "",
  enabled: reward?.enabled ?? true,
});

const rewardInputOf = (draft: RewardDraft): ReferralRewardInput => ({
  referrals: Number(draft.referrals),
  kind: draft.kind,
  title: draft.title,
  message: draft.message,
  downloadId: draft.kind === "download" ? draft.downloadId : null,
  courseId: draft.kind === "course" ? draft.courseId : null,
  code: draft.kind === "coupon" ? draft.code : "",
  enabled: draft.enabled,
});

function RewardDialog({
  data,
  reward,
  onClose,
}: {
  data: GrowOverview;
  /** The milestone being changed, or null for a new one. */
  reward: ReferralReward | null;
  onClose: () => void;
}) {
  const ids = {
    referrals: useId(),
    kind: useId(),
    title: useId(),
    message: useId(),
    download: useId(),
    course: useId(),
    code: useId(),
    enabled: useId(),
  };
  const [draft, setDraft] = useState(() => draftOf(reward));
  const [attempted, setAttempted] = useState(false);
  const parsed = referralRewardInputSchema.safeParse(rewardInputOf(draft));
  const issue = (key: string) =>
    attempted && !parsed.success
      ? (parsed.error.issues.find((each) => each.path[0] === key)?.message ??
        null)
      : null;
  const set = <K extends keyof RewardDraft>(key: K, value: RewardDraft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));
  const save = useMutation({
    mutationFn: (body: ReferralRewardInput) =>
      reward
        ? post(
            `${newsletterApi}/rewards/${encodeURIComponent(reward.id)}`,
            referralRewardSchema,
            body,
            "PUT",
          )
        : post(`${newsletterApi}/rewards`, referralRewardSchema, body),
    onSuccess: () => {
      refreshNewsletter();
      toast.success(reward ? "Milestone saved" : "Milestone added");
      onClose();
    },
    onError: (error) => toast.error(error.message),
  });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-120">
        <DialogTitle>
          {reward ? "Change milestone" : "Add a milestone"}
        </DialogTitle>
        <DialogDescription>
          Unlocks once a subscriber's referrals reach the number. Each
          subscriber gets each reward once.
        </DialogDescription>
        <form
          noValidate
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            setAttempted(true);
            if (!parsed.success) return;
            save.mutate(parsed.data);
          }}
        >
          <div className="grid gap-4 sm:grid-cols-[8rem_minmax(0,1fr)]">
            <Field
              label="Referrals"
              htmlFor={ids.referrals}
              error={issue("referrals") && "A number from 1 to 1,000"}
            >
              <Input
                id={ids.referrals}
                type="number"
                inputMode="numeric"
                min={1}
                max={referralLimits.milestone}
                value={draft.referrals}
                onChange={(event) => set("referrals", event.target.value)}
              />
            </Field>
            <Field label="Reward" htmlFor={ids.kind}>
              <Select
                value={draft.kind}
                onValueChange={(next) =>
                  set("kind", next as ReferralRewardKind)
                }
              >
                <SelectTrigger id={ids.kind}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {referralRewardKinds.map((kind) => (
                    <SelectItem key={kind} value={kind}>
                      {referralRewardKindLabels[kind]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>
          <Field
            label="Name"
            htmlFor={ids.title}
            hint="What subscribers see, like “The pricing teardown”."
            error={issue("title")}
          >
            <Input
              id={ids.title}
              value={draft.title}
              maxLength={referralLimits.title}
              onChange={(event) => set("title", event.target.value)}
            />
          </Field>
          {draft.kind === "download" && (
            <Field
              label="Download"
              htmlFor={ids.download}
              hint={
                data.downloads.length === 0
                  ? "Add one in Admin → Audience → Downloads first."
                  : undefined
              }
              error={issue("downloadId")}
            >
              <Select
                value={draft.downloadId ?? ""}
                onValueChange={(next) => set("downloadId", next || null)}
              >
                <SelectTrigger id={ids.download}>
                  <SelectValue placeholder="Pick a download" />
                </SelectTrigger>
                <SelectContent>
                  {data.downloads.map((each) => (
                    <SelectItem key={each.id} value={each.id}>
                      {each.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
          {draft.kind === "course" && (
            <Field
              label="Course"
              htmlFor={ids.course}
              hint={
                data.courses.length === 0
                  ? "Add a course in Admin → Courses first."
                  : "They claim it from their page once they have a verified account with the same address."
              }
              error={issue("courseId")}
            >
              <Select
                value={draft.courseId ?? ""}
                onValueChange={(next) => set("courseId", next || null)}
              >
                <SelectTrigger id={ids.course}>
                  <SelectValue placeholder="Pick a course" />
                </SelectTrigger>
                <SelectContent>
                  {data.courses.map((each) => (
                    <SelectItem key={each.id} value={each.id}>
                      {each.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
          {draft.kind === "coupon" && (
            <Field
              label="Promotion code"
              htmlFor={ids.code}
              hint="Make the coupon and its promotion code in Stripe, then enter the code here. Everyone who unlocks it sees this code."
              error={issue("code")}
            >
              <Input
                id={ids.code}
                value={draft.code}
                maxLength={referralLimits.code}
                autoCapitalize="characters"
                onChange={(event) => set("code", event.target.value)}
              />
            </Field>
          )}
          <Field
            label="Message"
            htmlFor={ids.message}
            optional
            hint="Shown with the reward once it's unlocked."
            error={issue("message")}
          >
            <Textarea
              id={ids.message}
              rows={3}
              value={draft.message}
              maxLength={referralLimits.message}
              onChange={(event) => set("message", event.target.value)}
            />
          </Field>
          <div className="flex items-center gap-2.5">
            <Switch
              id={ids.enabled}
              checked={draft.enabled}
              onCheckedChange={(on) => set("enabled", on)}
            />
            <label htmlFor={ids.enabled} className="text-foreground">
              Can be unlocked
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending}>
              {reward ? "Save" : "Add milestone"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function rewardDetail(data: GrowOverview, reward: ReferralReward) {
  if (reward.kind === "download")
    return (
      data.downloads.find((each) => each.id === reward.downloadId)?.title ??
      "A deleted download"
    );
  if (reward.kind === "course")
    return (
      data.courses.find((each) => each.id === reward.courseId)?.title ??
      "A deleted course"
    );
  if (reward.kind === "coupon") return reward.code;
  return referralRewardKindLabels.thanks;
}

const rewardCol = createDataTableColumnHelper<ReferralReward>();

function MilestonesCard({
  data,
  readOnly,
}: {
  data: GrowOverview;
  readOnly: boolean;
}) {
  // The milestone in the dialog: null adds one, undefined is closed.
  const [editing, setEditing] = useState<ReferralReward | null | undefined>();
  const [deleting, setDeleting] = useState<ReferralReward | null>(null);
  const drop = useMutation({
    mutationFn: (reward: ReferralReward) =>
      remove(
        `${newsletterApi}/rewards/${encodeURIComponent(reward.id)}`,
        okSchema,
      ),
    onSuccess: () => {
      setDeleting(null);
      refreshNewsletter();
      toast.success("Milestone deleted");
    },
    onError: (error) => toast.error(error.message),
  });
  const { rewards } = data.referrals;
  const full = rewards.length >= referralLimits.milestones;
  const columns = useMemo(() => {
    const base = [
      rewardCol.accessor("referrals", {
        header: "Referrals",
        cell: (info) => (
          <span className="tabular-nums">{count(info.getValue())}</span>
        ),
      }),
      rewardCol.accessor("title", {
        header: "Reward",
        cell: ({ row }) => {
          const reward = row.original;
          return (
            <span className="flex max-w-64 items-center gap-2">
              <span className="truncate text-foreground">{reward.title}</span>
              {!reward.enabled && <Badge variant="neutral">Off</Badge>}
            </span>
          );
        },
      }),
      rewardCol.accessor((reward) => rewardDetail(data, reward), {
        id: "gives",
        header: "Gives",
        cell: (info) => (
          <span className="block max-w-56 truncate">{info.getValue()}</span>
        ),
      }),
      rewardCol.accessor("granted", {
        header: () => <span className="block text-right">Granted</span>,
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
    ];
    if (readOnly) return base;
    return [
      ...base,
      rewardCol.display({
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => {
          const reward = row.original;
          return (
            <div className="text-right">
              <span className="inline-flex gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setEditing(reward)}
                  aria-label={`Change ${reward.title}`}
                >
                  Change
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setDeleting(reward)}
                  aria-label={`Delete ${reward.title}`}
                >
                  Delete
                </Button>
              </span>
            </div>
          );
        },
      }),
    ];
  }, [data, readOnly]);
  return (
    <SettingsCard
      title="Milestones"
      description="What a subscriber unlocks at a number of confirmed referrals: a download, a course, a Stripe promotion code or a thank-you."
    >
      <DataTable
        data={rewards}
        columns={columns}
        getRowId={(reward) => reward.id}
        dense
        pageSize={10}
        hideFooterWhenSinglePage
        ariaLabel="Referral milestones"
        emptyState="No milestones yet. Referrals still count without one."
      />
      {!readOnly && (
        <div>
          <Button
            size="sm"
            variant="secondary"
            disabled={full}
            title={
              full ? `Up to ${referralLimits.milestones} milestones` : undefined
            }
            onClick={() => setEditing(null)}
          >
            <Plus />
            Add a milestone
          </Button>
        </div>
      )}
      {editing !== undefined && (
        <RewardDialog
          data={data}
          reward={editing}
          onClose={() => setEditing(undefined)}
        />
      )}
      <AlertDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
      >
        <AlertDialogContent>
          <AlertDialogTitle>Delete this milestone?</AlertDialogTitle>
          <AlertDialogDescription>
            {deleting && deleting.granted > 0
              ? `${people(deleting.granted)} unlocked “${deleting.title}”. They won't see it on their page any more.`
              : "No one has unlocked it yet."}
          </AlertDialogDescription>
          <div className="flex justify-end gap-2.5">
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                if (deleting) drop.mutate(deleting);
              }}
            >
              {drop.isPending ? "Deleting…" : "Delete milestone"}
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsCard>
  );
}

export default function AdminNewsletterGrowPage() {
  const readOnly = useReadOnly();
  const grow = useQuery(growOptions);
  const data = grow.data;
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ListToolbar title="Newsletter" titleOnPhones={false}>
        <NewsletterTabs current="/admin/newsletter/grow" />
      </ListToolbar>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {grow.isError && !data ? (
          <div className="p-5">
            <QueryError error={grow.error} retry={() => grow.refetch()} />
          </div>
        ) : !data ? (
          <div className="p-5">
            <Loading />
          </div>
        ) : (
          <div className="mx-auto grid w-full max-w-215 gap-7.5 px-5 pt-6 pb-10">
            {data.sendingBlock && (
              <Alert
                tone="warning"
                title="Welcome emails aren't sending"
                action={
                  <Button size="sm" variant="secondary" asChild>
                    <Link to="/admin/newsletter/sending">Open Sending</Link>
                  </Button>
                }
              >
                {data.sendingBlock} Until then, no one is queued for a welcome
                email, so turning one on now sends nothing. Tests still go to
                your test list once a provider is set.
              </Alert>
            )}
            <WelcomeCard data={data} readOnly={readOnly} />
            <ReferralsCard data={data} readOnly={readOnly} />
            <MilestonesCard data={data} readOnly={readOnly} />
            <RecommendationsCard readOnly={readOnly} />
          </div>
        )}
      </div>
    </div>
  );
}
