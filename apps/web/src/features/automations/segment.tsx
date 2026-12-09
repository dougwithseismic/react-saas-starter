/*
 * One segment of people (PRD 123, part B): its name, whether all or any of
 * its rules must hold, and the rules, with how many people they match now
 * (counted on the server a moment after each change) and what uses it.
 * `new` is one not saved yet. A save from an older copy is refused; one in
 * use can't be deleted. Viewers read it all without the controls.
 */
import {
  type PeopleSegment,
  type PeopleSegmentInput,
  type PeopleSegmentOptions,
  type PersonCondition,
  type PersonConditionType,
  peopleSegmentInputSchema,
  peopleSegmentRulesSchema,
  peopleSegmentSchema,
  personConditionLabels,
  segmentLimits,
} from "@repo/contracts";
import {
  Alert,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Button,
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
} from "@tanstack/react-router";
import { Plus, Trash2 } from "lucide-react";
import { useId, useRef, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post, remove } from "../../lib/api";
import { ApiError } from "../../lib/auth-client";
import { relativeTime } from "../account/shared";
import { AutomationsTabs } from "../admin/automations-tabs";
import { useReadOnly } from "../admin/export-link";
import { useSettled } from "../newsletter/admin/shared";
import { ConditionFields, newCondition } from "./conditions";
import {
  flowsKey,
  segmentCountOptions,
  segmentListOptions,
  segmentPath,
  segmentsApi,
  segmentsKey,
} from "./queries";
import { usedByText } from "./segments";

const personTypes = Object.keys(personConditionLabels) as PersonConditionType[];

const blank: PeopleSegmentInput = {
  name: "",
  description: "",
  rules: { match: "all", conditions: [{ type: "subscribed" }] },
};

const inputOf = (segment: PeopleSegment): PeopleSegmentInput => ({
  name: segment.name,
  description: segment.description,
  rules: segment.rules,
});

/** "Rule 2: Name the tag", from where zod found the problem. */
function issueText(path: PropertyKey[], message: string) {
  const [part, , index] = path;
  if (part === "rules" && typeof index === "number")
    return `Rule ${index + 1}: ${message}`;
  return message;
}

function CountCard({ rules }: { rules: PeopleSegmentInput["rules"] }) {
  const valid = peopleSegmentRulesSchema.safeParse(rules);
  // A moment after the last change, so typing doesn't count every key.
  const settled = useSettled(valid.success ? valid.data : null);
  const count = useQuery({
    ...segmentCountOptions(settled ?? blank.rules),
    enabled: settled !== null,
  });
  return (
    <SettingsCard
      title="Who it matches now"
      description="Counted from the rules as they are in the editor, saved or not."
    >
      {!valid.success ? (
        <p className="text-(--fr-text-muted)">
          Finish the rules to see who they match.
        </p>
      ) : count.isError ? (
        <QueryError error={count.error} retry={() => count.refetch()} />
      ) : !count.data ? (
        <Loading />
      ) : (
        <dl
          aria-label="Matches"
          aria-busy={count.isFetching}
          className="grid gap-2 sm:grid-cols-2"
        >
          <div className="grid gap-0.5 rounded-lg border border-(--fr-card-border) p-3">
            <dt className="text-(--fr-text-muted)">Newsletter subscribers</dt>
            <dd className="font-[550] text-[15px] text-foreground tabular-nums">
              {count.data.subscribersMatching.toLocaleString()}{" "}
              <span className="font-normal text-(--fr-text-muted) text-[13px]">
                of {count.data.subscribers.toLocaleString()} confirmed
              </span>
            </dd>
          </div>
          <div className="grid gap-0.5 rounded-lg border border-(--fr-card-border) p-3">
            <dt className="text-(--fr-text-muted)">Accounts</dt>
            <dd className="font-[550] text-[15px] text-foreground tabular-nums">
              {count.data.accountsMatching.toLocaleString()}{" "}
              <span className="font-normal text-(--fr-text-muted) text-[13px]">
                of {count.data.accounts.toLocaleString()} with a confirmed
                address
              </span>
            </dd>
          </div>
        </dl>
      )}
    </SettingsCard>
  );
}

function UsedByCard({ segment }: { segment: PeopleSegment }) {
  const { automations, posts, campaigns } = segment.usedBy;
  return (
    <SettingsCard
      title="Used by"
      description="While anything uses it, it can't be deleted. A change counts from the next time each of them checks it."
    >
      {!automations.length && !posts.length && !campaigns.length ? (
        <p className="text-(--fr-text-muted)">Nothing uses it yet.</p>
      ) : (
        <ul aria-label="Used by" className="grid gap-1.5">
          {automations.map((flow) => (
            <li key={flow.id}>
              <span className="text-(--fr-text-muted)">Automation: </span>
              <Link
                to="/admin/automations/people/$flowId"
                params={{ flowId: flow.id }}
                className="text-foreground underline underline-offset-2"
              >
                {flow.name}
              </Link>
            </li>
          ))}
          {posts.map((each) => (
            <li key={each.id}>
              <span className="text-(--fr-text-muted)">Unsent post: </span>
              <Link
                to="/admin/newsletter/$postId"
                params={{ postId: each.id }}
                className="text-foreground underline underline-offset-2"
              >
                {each.title || "Untitled"}
              </Link>
            </li>
          ))}
          {campaigns.map((each) => (
            <li key={each.id}>
              <span className="text-(--fr-text-muted)">Unsent campaign: </span>
              <Link
                to="/admin/email/campaigns/$campaignId"
                params={{ campaignId: each.id }}
                className="text-foreground underline underline-offset-2"
              >
                {each.title || "Untitled"}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </SettingsCard>
  );
}

function Editor({
  segment,
  options,
  readOnly,
}: {
  segment: PeopleSegment | null;
  options: PeopleSegmentOptions;
  readOnly: boolean;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const ids = { name: useId(), description: useId(), tags: useId() };
  const saved = segment ? inputOf(segment) : blank;
  const savedKey = JSON.stringify(saved);
  const [draft, setDraft] = useState(saved);
  const [shownKey, setShownKey] = useState(savedKey);
  if (shownKey !== savedKey) {
    setShownKey(savedKey);
    if (JSON.stringify(draft) === shownKey) setDraft(saved);
  }
  const dirty = JSON.stringify(draft) !== savedKey;
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const leaving = useRef(false);

  const parsed = peopleSegmentInputSchema.safeParse(draft);
  const issue = (path: (string | number)[]) => {
    if (!attempted || parsed.success) return null;
    const key = path.join(".");
    return (
      parsed.error.issues.find((each) => each.path.join(".") === key)
        ?.message ?? null
    );
  };
  const rules = draft.rules;
  const setRules = (next: Partial<PeopleSegmentInput["rules"]>) =>
    setDraft((current) => ({
      ...current,
      rules: { ...current.rules, ...next },
    }));
  const full = rules.conditions.length >= segmentLimits.conditions;

  /**
   * The list as the server has it now (this one in it at once, so a new
   * one's page finds it), and automations' choices refreshed.
   */
  const settle = (next: PeopleSegment | null) => {
    queryClient.setQueryData(segmentListOptions.queryKey, (current) =>
      current && next
        ? {
            ...current,
            segments: [
              ...current.segments.filter((each) => each.id !== next.id),
              next,
            ],
          }
        : current,
    );
    void queryClient.invalidateQueries({ queryKey: segmentsKey });
    void queryClient.invalidateQueries({ queryKey: flowsKey });
  };
  const failed = (failure: Error) => {
    setError(failure.message);
    toast.error(failure.message);
  };
  const save = useMutation({
    mutationFn: (body: PeopleSegmentInput) =>
      segment
        ? post(
            segmentPath(segment.id),
            peopleSegmentSchema,
            { ...body, baseUpdatedAt: segment.updatedAt },
            "PUT",
          )
        : post(segmentsApi, peopleSegmentSchema, body),
    onMutate: () => setError(null),
    onSuccess: (next) => {
      setDraft(inputOf(next));
      setShownKey(JSON.stringify(inputOf(next)));
      setAttempted(false);
      settle(next);
      toast.success("Saved");
      if (!segment) {
        leaving.current = true;
        void navigate({
          to: "/admin/automations/segments/$segmentId",
          params: { segmentId: next.id },
          replace: true,
        });
      }
    },
    onError: failed,
  });
  const destroy = useMutation({
    mutationFn: () => remove(segmentPath(segment?.id ?? "")),
    onMutate: () => setError(null),
    onSuccess: () => {
      settle(null);
      toast.success(`Deleted ${segment?.name}`);
      leaving.current = true;
      void navigate({ to: "/admin/automations/segments" });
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
  const used = segment ? usedByText(segment.usedBy) : null;

  return (
    <>
      <SettingsPage
        className="pt-5"
        title={segment?.name || "New segment"}
        description={
          segment
            ? `Changed ${relativeTime(segment.updatedAt)}${segment.updatedBy ? ` by ${segment.updatedBy}` : ""}.`
            : "Name it, then say who's in it."
        }
      >
        {!readOnly && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              disabled={!dirty && !!segment}
              loading={save.isPending}
              onClick={submit}
            >
              Save
            </Button>
            {dirty && segment && (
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
            {segment && (
              <Button
                size="sm"
                variant="ghost"
                className="text-destructive hover:text-destructive"
                disabled={!!used}
                title={used ? `Used by ${used}` : undefined}
                onClick={() => setDeleting(true)}
              >
                <Trash2 /> Delete
              </Button>
            )}
            {dirty && segment && (
              <span className="text-(--fr-text-muted)" aria-live="polite">
                Unsaved changes
              </span>
            )}
          </div>
        )}
        {error && (
          <Alert tone="danger" onDismiss={() => setError(null)}>
            {error}
          </Alert>
        )}
        <fieldset
          disabled={readOnly}
          aria-label={readOnly ? "Segment (read only)" : "Segment"}
          className="m-0 grid min-w-0 gap-7.5 border-0 p-0"
        >
          <SettingsCard title="Name and description">
            <Field
              label="Name"
              htmlFor={ids.name}
              error={issue(["name"])}
              hint="Admins see it when they pick a segment."
            >
              <Input
                id={ids.name}
                value={draft.name}
                maxLength={segmentLimits.nameMax}
                placeholder="Bought in the last 90 days"
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    name: event.target.value,
                  }))
                }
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
                maxLength={segmentLimits.descriptionMax}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    description: event.target.value,
                  }))
                }
              />
            </Field>
          </SettingsCard>
          <SettingsCard
            title="Rules"
            description="By email address, so a subscriber without an account can match too. Plans are their best plan across their organisations."
          >
            <RadioCards
              aria-label="Who's in it"
              columns={2}
              value={rules.match}
              onValueChange={(value) =>
                setRules({ match: value as "all" | "any" })
              }
              options={[
                {
                  value: "all",
                  label: "All of these",
                  description: "Everyone every rule is true of.",
                },
                {
                  value: "any",
                  label: "Any of these",
                  description: "Everyone at least one rule is true of.",
                },
              ]}
            />
            <ul aria-label="Rules" className="grid gap-2">
              {rules.conditions.map((condition, index) => (
                <li
                  // Rules have no ids; their place is who they are.
                  // biome-ignore lint/suspicious/noArrayIndexKey: see above
                  key={index}
                  aria-label={`Rule ${index + 1}`}
                  className="rounded-lg border border-(--fr-card-border) p-3"
                >
                  <ConditionFields<PersonCondition>
                    condition={condition}
                    label={`Rule ${index + 1}`}
                    types={personTypes}
                    options={options}
                    tagList={ids.tags}
                    issue={(key) => issue(["rules", "conditions", index, key])}
                    readOnly={readOnly}
                    onChange={(next) =>
                      setRules({
                        conditions: rules.conditions.map((each, at) =>
                          at === index ? next : each,
                        ),
                      })
                    }
                    onRemove={
                      rules.conditions.length > 1
                        ? () =>
                            setRules({
                              conditions: rules.conditions.filter(
                                (_, at) => at !== index,
                              ),
                            })
                        : undefined
                    }
                  />
                </li>
              ))}
            </ul>
            {!readOnly && (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={full}
                  onClick={() =>
                    setRules({
                      conditions: [
                        ...rules.conditions,
                        newCondition<PersonCondition>("has_tag"),
                      ],
                    })
                  }
                >
                  <Plus /> Add a rule
                </Button>
                <span className="text-(--fr-text-muted)">
                  {full
                    ? `That's the most: ${segmentLimits.conditions}.`
                    : `Up to ${segmentLimits.conditions}.`}
                </span>
              </div>
            )}
            <datalist id={ids.tags}>
              {options.tags.map((tag) => (
                <option key={tag} value={tag} />
              ))}
            </datalist>
          </SettingsCard>
        </fieldset>
        <CountCard rules={rules} />
        {segment && <UsedByCard segment={segment} />}
      </SettingsPage>

      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent>
          <AlertDialogTitle>Delete “{segment?.name}”?</AlertDialogTitle>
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
            Your changes to this segment haven't been saved.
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

export default function PeopleSegmentPage() {
  const { segmentId } = useParams({
    from: "/admin/automations/segments/$segmentId",
  });
  const fresh = segmentId === "new";
  // The editor's choices (plans, products, tags) come with the list.
  const list = useQuery(segmentListOptions);
  const readOnly = useReadOnly();
  const segment = list.data?.segments.find((each) => each.id === segmentId);
  const missing =
    !fresh && list.isSuccess && !segment
      ? true
      : list.error instanceof ApiError && list.error.status === 404;
  return (
    <div className="flex-1 overflow-y-auto">
      <AutomationsTabs current="segments" />
      {list.isPending ? (
        <div className="mx-auto max-w-180 px-5 pt-5">
          <Loading />
        </div>
      ) : missing ? (
        <div className="mx-auto max-w-180 px-5 pt-5">
          <Alert tone="warning" title="There's no segment here">
            It may have been deleted.{" "}
            <Link to="/admin/automations/segments" className="underline">
              See every segment
            </Link>
          </Alert>
        </div>
      ) : list.isError ? (
        <div className="mx-auto max-w-180 px-5 pt-5">
          <QueryError error={list.error} retry={() => list.refetch()} />
        </div>
      ) : (
        <Editor
          key={segment?.id ?? "new"}
          segment={segment ?? null}
          options={list.data.options}
          readOnly={readOnly}
        />
      )}
    </div>
  );
}
