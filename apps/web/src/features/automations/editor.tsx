/*
 * One automation for people (PRD 123), edited as a list: its name, the
 * trigger, conditions and steps (a branch holds two short lists), each step
 * with how many people are on it and what its emails earned; then who's in
 * it and what it did lately.
 * Changes are a draft until Save; Turn on needs it saved and complete
 * (flow.problem says what's missing), and Turn off asks whether the people
 * in it finish or leave. Viewers read everything; the server refuses their
 * changes, and the controls aren't shown.
 */
import {
  type Flow,
  type FlowDetail,
  type FlowInput,
  type FlowOptions,
  type FlowStep,
  flowAllSteps,
  flowInputSchema,
  flowLimits,
  flowSchema,
  flowTestResultSchema,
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
  DialogTitle,
  Field,
  Input,
  RadioCards,
  SettingsCard,
  SettingsPage,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Link,
  useBlocker,
  useNavigate,
  useParams,
  useSearch,
} from "@tanstack/react-router";
import { Bot, Power, PowerOff, Trash2 } from "lucide-react";
import { useId, useRef, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post, remove } from "../../lib/api";
import { ApiError } from "../../lib/auth-client";
import { relativeTime } from "../account/shared";
import { AutomationsTabs } from "../admin/automations-tabs";
import { useReadOnly } from "../admin/export-link";
import { ConditionsCard, type Issue, StepsCard, TriggerCard } from "./fields";
import { ActivityCard, PeopleCard } from "./people";
import {
  flowDetailOptions,
  flowListOptions,
  flowPath,
  flowsKey,
} from "./queries";
import type { FlowSearch } from "./search";
import {
  countsText,
  EmailNotice,
  emptyOptions,
  StatusBadge,
  triggerText,
} from "./shared";

const inputOf = (flow: Flow): FlowInput => ({
  name: flow.name,
  description: flow.description,
  trigger: flow.trigger,
  conditions: flow.conditions,
  steps: flow.steps,
  repeat: flow.repeat,
});

/** JSON with each object's keys in order, so a draft compares by value. */
const stable = (value: unknown) =>
  JSON.stringify(value, (_key, entry: unknown) =>
    entry && typeof entry === "object" && !Array.isArray(entry)
      ? Object.fromEntries(
          Object.entries(entry).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : entry,
  );

/**
 * "Step 2: Name the tag", or "Step 2's yes path, step 1: …", from where zod
 * found the problem.
 */
function issueText(path: PropertyKey[], message: string) {
  const [part, index, side, at] = path;
  if (part === "steps" && typeof index === "number") {
    const inner =
      (side === "yes" || side === "no") && typeof at === "number"
        ? `'s ${side} path, step ${at + 1}`
        : "";
    return `Step ${index + 1}${inner}: ${message}`;
  }
  if (part === "conditions" && typeof index === "number")
    return `Condition ${index + 1}: ${message}`;
  if (part === "trigger") return `Trigger: ${message}`;
  return message;
}

/** Tags to suggest: those in use, and those this draft names. */
function tagsOf(options: FlowOptions, steps: FlowStep[]) {
  const named = flowAllSteps(steps).flatMap((step) =>
    step.type === "tag" && step.tag ? [step.tag] : [],
  );
  return [...new Set([...options.tags, ...named])].sort();
}

function TurnOffDialog({
  flow,
  active,
  pending,
  onClose,
  onTurnOff,
}: {
  flow: Flow;
  active: number;
  pending: boolean;
  onClose: () => void;
  onTurnOff: (people: "finish" | "leave") => void;
}) {
  const [people, setPeople] = useState<"finish" | "leave">("finish");
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-120">
        <DialogTitle>Turn off “{flow.name}”?</DialogTitle>
        <DialogDescription>
          No one new starts it.{" "}
          {active === 1
            ? "What happens to the 1 person in it now?"
            : `What happens to the ${active.toLocaleString()} people in it now?`}
        </DialogDescription>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            onTurnOff(people);
          }}
        >
          <RadioCards
            aria-label="People in it now"
            columns={1}
            value={people}
            onValueChange={(value) => setPeople(value as "finish" | "leave")}
            options={[
              {
                value: "finish",
                label: "Let people in it finish",
                description:
                  "They go on through the rest of their steps as planned.",
              },
              {
                value: "leave",
                label: "Take everyone out now",
                description:
                  "They leave straight away, and nothing more is sent to them from it.",
              },
            ]}
          />
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={pending}>
              Turn off
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Editor({
  detail,
  options,
  readOnly,
  search,
}: {
  detail: FlowDetail;
  options: FlowOptions;
  readOnly: boolean;
  search: FlowSearch;
}) {
  const { flow } = detail;
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const ids = { name: useId(), description: useId(), tags: useId() };
  const saved = inputOf(flow);
  const savedKey = stable(saved);
  const [draft, setDraft] = useState(saved);
  // A change from elsewhere (an agent, another tab) shows at once unless
  // there's an edit here it would throw away.
  const [shownKey, setShownKey] = useState(savedKey);
  if (shownKey !== savedKey) {
    setShownKey(savedKey);
    if (stable(draft) === shownKey) setDraft(saved);
  }
  const dirty = stable(draft) !== savedKey;
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [turningOff, setTurningOff] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [sent, setSent] = useState<{ stepId: string; to: string } | null>(null);
  // Set before leaving a deleted automation: the blocker reads it, not
  // render state, since it holds the last render's closure.
  const leaving = useRef(false);

  const parsed = flowInputSchema.safeParse(draft);
  const issue: Issue = (path) => {
    if (!attempted || parsed.success) return null;
    const key = path.join(".");
    return (
      parsed.error.issues.find((each) => each.path.join(".") === key)
        ?.message ?? null
    );
  };
  const change = (next: Partial<FlowInput>) => {
    setDraft((current) => ({ ...current, ...next }));
    setSent(null);
  };

  const detailKey = flowDetailOptions(flow.id).queryKey;
  /** The automation as the server has it now, and every list refreshed. */
  const settle = (next: Flow) => {
    queryClient.setQueryData<FlowDetail>(detailKey, (current) =>
      current ? { ...current, flow: next } : current,
    );
    void queryClient.invalidateQueries({ queryKey: flowsKey });
  };
  const failed = (failure: Error) => {
    setError(failure.message);
    toast.error(failure.message);
  };

  const save = useMutation({
    mutationFn: (body: FlowInput) =>
      post(flowPath(flow.id), flowSchema, body, "PUT"),
    onMutate: () => setError(null),
    onSuccess: (next) => {
      setDraft(inputOf(next));
      setShownKey(stable(inputOf(next)));
      setAttempted(false);
      settle(next);
      toast.success("Saved");
    },
    onError: failed,
  });
  const turn = useMutation({
    mutationFn: (
      body:
        | { on: true; updatedAt: string }
        | { on: false; people: "finish" | "leave" },
    ) => post(`${flowPath(flow.id)}/turn`, flowSchema, body),
    onMutate: () => setError(null),
    onSuccess: (next) => {
      setTurningOff(false);
      settle(next);
      toast.success(
        next.status === "on" ? `${next.name} is on` : `${next.name} is off`,
      );
    },
    onError: failed,
  });
  const destroy = useMutation({
    mutationFn: () => remove(flowPath(flow.id)),
    onMutate: () => setError(null),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: flowListOptions.queryKey,
        exact: true,
      });
      toast.success(`Deleted ${flow.name}`);
      leaving.current = true;
      // Forgotten once the editor has gone, so it doesn't ask for it again.
      void navigate({ to: "/admin/automations/people" }).then(() =>
        queryClient.removeQueries({ queryKey: [...flowsKey, flow.id] }),
      );
    },
    onError: failed,
  });
  const test = useMutation({
    mutationFn: (stepId: string) =>
      post(`${flowPath(flow.id)}/test`, flowTestResultSchema, { stepId }),
    onMutate: () => {
      setError(null);
      setSent(null);
    },
    onSuccess: ({ sentTo }, stepId) => {
      setSent({ stepId, to: sentTo });
      toast.success(`Sent to ${sentTo}`);
    },
    onError: failed,
  });

  const blocker = useBlocker({
    shouldBlockFn: ({ current, next }) =>
      dirty &&
      !readOnly &&
      !leaving.current &&
      current.pathname !== next.pathname,
    enableBeforeUnload: () => dirty && !readOnly && !leaving.current,
    withResolver: true,
  });

  const submit = () => {
    setAttempted(true);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      setError(
        first
          ? `Check this before saving. ${issueText(first.path, first.message)}`
          : "Check the marked fields before saving.",
      );
      return;
    }
    save.mutate(parsed.data);
  };

  const on = flow.status === "on";
  // Turn on asks first when nothing on the site can set the trigger off.
  const [confirmingOn, setConfirmingOn] = useState(false);
  const turnOn = () => turn.mutate({ on: true, updatedAt: flow.updatedAt });
  const emailReason = detail.email.reason?.trim().replace(/[.\s]+$/, "");
  const blockedTest = (stepId: string) => {
    if (dirty) return "Save your changes first: a test sends the saved email.";
    const step = flowAllSteps(flow.steps).find((each) => each.id === stepId);
    if (step?.type !== "email")
      return "Save it first: a test sends the saved email.";
    if (!detail.email.ready)
      return `Emails can't be sent yet${emailReason ? `: ${emailReason}` : ""}.`;
    if (!step.subject || (!step.body.trim() && !step.design))
      return "Write a subject and words, and save, before testing.";
    return null;
  };
  const agent = flow.updatedBy?.agent || flow.createdBy?.agent;

  return (
    <>
      <SettingsPage
        className="pt-5"
        title={flow.name}
        description={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <StatusBadge status={flow.status} />
            {agent && (
              <Badge variant="tint">
                <Bot aria-hidden className="mr-1 size-3" />
                Drafted by an agent
              </Badge>
            )}
            <span>
              {triggerText(flow.trigger, options)} · {countsText(detail.counts)}
            </span>
          </span>
        }
      >
        <div className="grid gap-2.5">
          {!readOnly && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                disabled={!dirty}
                loading={save.isPending}
                onClick={submit}
              >
                Save
              </Button>
              {dirty && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setDraft(saved);
                    setAttempted(false);
                    setError(null);
                  }}
                >
                  Discard changes
                </Button>
              )}
              {on ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setTurningOff(true)}
                >
                  <PowerOff /> Turn off
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={Boolean(flow.problem) || dirty}
                  title={
                    flow.problem ??
                    (dirty
                      ? "Save your changes before turning it on"
                      : undefined)
                  }
                  loading={turn.isPending}
                  onClick={() =>
                    flow.cantFire ? setConfirmingOn(true) : turnOn()
                  }
                >
                  <Power /> Turn on
                </Button>
              )}
              {!on && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-destructive hover:text-destructive"
                  onClick={() => setDeleting(true)}
                >
                  <Trash2 /> Delete
                </Button>
              )}
              {dirty && (
                <span className="text-(--fr-text-muted)" aria-live="polite">
                  Unsaved changes
                  {!on && !flow.problem ? ": save them to turn it on" : ""}
                </span>
              )}
            </div>
          )}
          {!on && flow.problem && (
            <Alert tone="warning" title="Before it can be turned on">
              {flow.problem}
            </Alert>
          )}
          {flow.cantFire && (
            <Alert
              tone="warning"
              title={
                on
                  ? "It's on, but nothing can set it off yet"
                  : "Nothing can set it off yet"
              }
            >
              {flow.cantFire}
            </Alert>
          )}
          {on && flow.enabledAt && (
            <p className="text-(--fr-text-muted)">
              On since {relativeTime(flow.enabledAt)}.
            </p>
          )}
          {error && (
            <Alert tone="danger" onDismiss={() => setError(null)}>
              {error}
            </Alert>
          )}
          {flowAllSteps(flow.steps).some((step) => step.type === "email") && (
            <EmailNotice email={detail.email} />
          )}
        </div>

        <fieldset
          disabled={readOnly}
          aria-label={readOnly ? "Automation (read only)" : "Automation"}
          className="m-0 grid min-w-0 gap-7.5 border-0 p-0"
        >
          <SettingsCard title="Name and description">
            <Field
              label="Name"
              htmlFor={ids.name}
              error={issue(["name"])}
              hint="Only admins see it."
            >
              <Input
                id={ids.name}
                value={draft.name}
                maxLength={flowLimits.nameMax}
                onChange={(event) => change({ name: event.target.value })}
              />
            </Field>
            <Field
              label="Description"
              htmlFor={ids.description}
              optional
              error={issue(["description"])}
            >
              <Textarea
                id={ids.description}
                rows={2}
                value={draft.description}
                maxLength={flowLimits.descriptionMax}
                onChange={(event) =>
                  change({ description: event.target.value })
                }
              />
            </Field>
          </SettingsCard>
          <TriggerCard
            trigger={draft.trigger}
            repeat={draft.repeat}
            options={options}
            tagList={ids.tags}
            issue={issue}
            onTrigger={(trigger) => change({ trigger })}
            onRepeat={(repeat) => change({ repeat })}
          />
          <ConditionsCard
            conditions={draft.conditions}
            options={options}
            tagList={ids.tags}
            readOnly={readOnly}
            issue={issue}
            onChange={(conditions) => change({ conditions })}
          />
          <StepsCard
            flowId={flow.id}
            steps={draft.steps}
            checkout={draft.trigger.type === "checkout_abandoned"}
            stats={detail.stats}
            options={options}
            tagList={ids.tags}
            readOnly={readOnly}
            issue={issue}
            test={{
              blocked: blockedTest,
              edit: {
                // The editor saves the automation: changes here go first.
                blocked: (stepId) =>
                  dirty
                    ? "Save your changes first: the editor saves the automation."
                    : !flowAllSteps(flow.steps).some(
                          (each) => each.id === stepId,
                        )
                      ? "Save the automation first, then build this email."
                      : null,
                open: (stepId) =>
                  void navigate({
                    to: "/admin/automations/people/$flowId/emails/$stepId",
                    params: { flowId: flow.id, stepId },
                  }),
              },
              pendingId: test.isPending ? (test.variables ?? null) : null,
              sent,
              run: (stepId) => test.mutate(stepId),
            }}
            onChange={(steps) => change({ steps })}
          />
          <datalist id={ids.tags}>
            {tagsOf(options, draft.steps).map((tag) => (
              <option key={tag} value={tag} />
            ))}
          </datalist>
        </fieldset>

        <PeopleCard flowId={flow.id} steps={flow.steps} search={search} />
        <ActivityCard flowId={flow.id} steps={flow.steps} />
      </SettingsPage>

      {turningOff && (
        <TurnOffDialog
          flow={flow}
          active={detail.counts.active}
          pending={turn.isPending}
          onClose={() => setTurningOff(false)}
          onTurnOff={(people) => turn.mutate({ on: false, people })}
        />
      )}
      <AlertDialog open={confirmingOn} onOpenChange={setConfirmingOn}>
        <AlertDialogContent>
          <AlertDialogTitle>Turn on “{flow.name}” anyway?</AlertDialogTitle>
          <AlertDialogDescription>
            {flow.cantFire} It can be on meanwhile: it starts people once that
            changes.
          </AlertDialogDescription>
          <div className="flex justify-end gap-2">
            <AlertDialogCancel>Not yet</AlertDialogCancel>
            <AlertDialogAction onClick={turnOn}>
              Turn on anyway
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent>
          <AlertDialogTitle>Delete “{flow.name}”?</AlertDialogTitle>
          <AlertDialogDescription>
            It's gone for good, and this can't be undone.
          </AlertDialogDescription>
          <div className="flex justify-end gap-2">
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction onClick={() => destroy.mutate()}>
              Delete
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={blocker.status === "blocked"}
        onOpenChange={(open) => !open && blocker.reset?.()}
      >
        <AlertDialogContent>
          <AlertDialogTitle>Leave without saving?</AlertDialogTitle>
          <AlertDialogDescription>
            Your changes to this automation haven't been saved.
          </AlertDialogDescription>
          <div className="flex justify-end gap-2">
            <AlertDialogCancel onClick={() => blocker.reset?.()}>
              Stay
            </AlertDialogCancel>
            <AlertDialogAction onClick={() => blocker.proceed?.()}>
              Leave
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export default function AutomationFlowPage() {
  const { flowId } = useParams({ from: "/admin/automations/people/$flowId" });
  const search = useSearch({ from: "/admin/automations/people/$flowId" });
  const detail = useQuery(flowDetailOptions(flowId));
  // The editor's choices (plans, courses, products, tags) come with the list.
  const list = useQuery(flowListOptions);
  const readOnly = useReadOnly();
  const missing =
    detail.error instanceof ApiError && detail.error.status === 404;
  return (
    <div className="flex-1 overflow-y-auto">
      <AutomationsTabs current="people" />
      {detail.isPending ? (
        <div className="mx-auto max-w-180 px-5 pt-5">
          <Loading />
        </div>
      ) : missing ? (
        <div className="mx-auto max-w-180 px-5 pt-5">
          <Alert tone="warning" title="There's no automation here">
            It may have been deleted.{" "}
            <Link to="/admin/automations/people" className="underline">
              See every automation
            </Link>
          </Alert>
        </div>
      ) : detail.isError ? (
        <div className="mx-auto max-w-180 px-5 pt-5">
          <QueryError error={detail.error} retry={() => detail.refetch()} />
        </div>
      ) : (
        <Editor
          key={detail.data.flow.id}
          detail={detail.data}
          options={list.data?.options ?? emptyOptions}
          readOnly={readOnly}
          search={search}
        />
      )}
    </div>
  );
}
