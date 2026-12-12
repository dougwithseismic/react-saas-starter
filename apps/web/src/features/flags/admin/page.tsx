/*
 * Admin → Flags (PRD 166): runtime feature flags & gradual rollouts.
 * Admins create, toggle, target (plans, orgs, users, rollout %) and delete
 * flags; viewers inspect every flag and its rules with mutations disabled.
 */
import {
  type FeatureFlag,
  type FeatureFlagInput,
  type FeatureFlagUpdate,
  featureFlagInputSchema,
  featureFlagSchema,
  featureFlagUpdateSchema,
  type PlanId,
  planIds,
  plans,
} from "@repo/contracts";
import {
  Badge,
  Button,
  Checkbox,
  ConfirmAction,
  createDataTableColumnHelper,
  DataTable,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  EmptyState,
  Field,
  Input,
  Label,
  Switch,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Flag, Pencil, Plus, Trash2 } from "lucide-react";
import { type FormEvent, useCallback, useId, useMemo, useState } from "react";
import { z } from "zod";
import { Loading, QueryError } from "../../../components/query-state";
import { post, remove } from "../../../lib/api";
import { relativeTime } from "../../account/shared";
import { ListToolbar, Tile } from "../../admin/list";
import { useReadOnly } from "../../store/admin/shared";
import { adminFlagsOptions, flagsOptions } from "../queries";

const deletedResponseSchema = z.object({ deleted: z.literal(true) });
const columnHelper = createDataTableColumnHelper<FeatureFlag>();

function parseIdList(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[\n,]+/)) {
    const trimmed = part.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function formatIdList(values: readonly string[]): string {
  return values.join("\n");
}

function targetingParts(flag: FeatureFlag): string[] {
  const parts: string[] = [];
  if (flag.plans.length === 0) {
    parts.push("All plans");
  } else {
    parts.push(flag.plans.map((id) => plans[id].name).join(", "));
  }
  if (flag.allowOrganizations.length > 0) {
    parts.push(
      `+${flag.allowOrganizations.length} ${flag.allowOrganizations.length === 1 ? "org" : "orgs"}`,
    );
  }
  if (flag.denyOrganizations.length > 0) {
    parts.push(
      `-${flag.denyOrganizations.length} ${flag.denyOrganizations.length === 1 ? "org" : "orgs"}`,
    );
  }
  if (flag.allowUsers.length > 0) {
    parts.push(
      `+${flag.allowUsers.length} ${flag.allowUsers.length === 1 ? "user" : "users"}`,
    );
  }
  if (flag.denyUsers.length > 0) {
    parts.push(
      `-${flag.denyUsers.length} ${flag.denyUsers.length === 1 ? "user" : "users"}`,
    );
  }
  return parts;
}

function isTargeted(flag: FeatureFlag): boolean {
  return (
    flag.rolloutPercent < 100 ||
    flag.plans.length > 0 ||
    flag.allowOrganizations.length > 0 ||
    flag.denyOrganizations.length > 0 ||
    flag.allowUsers.length > 0 ||
    flag.denyUsers.length > 0
  );
}

type FlagDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: FeatureFlag | null;
  readOnly: boolean;
};

function FlagEditorDialog({
  open,
  onOpenChange,
  editing,
  readOnly,
}: FlagDialogProps) {
  const queryClient = useQueryClient();
  const keyId = useId();
  const nameId = useId();
  const descriptionId = useId();
  const rolloutId = useId();
  const allowOrgsId = useId();
  const denyOrgsId = useId();
  const allowUsersId = useId();
  const denyUsersId = useId();

  const [key, setKey] = useState(editing?.key ?? "");
  const [name, setName] = useState(editing?.name ?? "");
  const [description, setDescription] = useState(editing?.description ?? "");
  const [enabled, setEnabled] = useState(editing?.enabled ?? false);
  const [rolloutPercent, setRolloutPercent] = useState(
    editing?.rolloutPercent ?? 100,
  );
  const [selectedPlans, setSelectedPlans] = useState<PlanId[]>(
    editing?.plans ?? [],
  );
  const [allowOrganizations, setAllowOrganizations] = useState(
    formatIdList(editing?.allowOrganizations ?? []),
  );
  const [denyOrganizations, setDenyOrganizations] = useState(
    formatIdList(editing?.denyOrganizations ?? []),
  );
  const [allowUsers, setAllowUsers] = useState(
    formatIdList(editing?.allowUsers ?? []),
  );
  const [denyUsers, setDenyUsers] = useState(
    formatIdList(editing?.denyUsers ?? []),
  );
  const [errors, setErrors] = useState<{ key?: string; name?: string }>({});

  const invalidate = () => {
    void queryClient.invalidateQueries({
      queryKey: adminFlagsOptions.queryKey,
    });
    void queryClient.invalidateQueries({ queryKey: flagsOptions.queryKey });
  };

  const createFlag = useMutation({
    mutationFn: (input: FeatureFlagInput) =>
      post("/api/admin/flags", featureFlagSchema, input, "POST"),
    onSuccess: (created) => {
      invalidate();
      toast.success(`Created flag "${created.key}"`);
      onOpenChange(false);
    },
    onError: (error) => toast.error(error.message),
  });

  const updateFlag = useMutation({
    mutationFn: ({
      flagKey,
      input,
    }: {
      flagKey: string;
      input: FeatureFlagUpdate;
    }) =>
      post(
        `/api/admin/flags/${encodeURIComponent(flagKey)}`,
        featureFlagSchema,
        input,
        "PATCH",
      ),
    onSuccess: (saved) => {
      invalidate();
      toast.success(`Saved flag "${saved.key}"`);
      onOpenChange(false);
    },
    onError: (error) => toast.error(error.message),
  });

  const pending = createFlag.isPending || updateFlag.isPending;

  const togglePlan = (planId: PlanId, checked: boolean) => {
    setSelectedPlans((prev) =>
      checked
        ? prev.includes(planId)
          ? prev
          : [...prev, planId]
        : prev.filter((each) => each !== planId),
    );
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (readOnly) return;
    const payload = {
      name,
      description,
      enabled,
      rolloutPercent,
      plans: selectedPlans,
      allowOrganizations: parseIdList(allowOrganizations),
      denyOrganizations: parseIdList(denyOrganizations),
      allowUsers: parseIdList(allowUsers),
      denyUsers: parseIdList(denyUsers),
    };
    if (editing) {
      const parsed = featureFlagUpdateSchema.safeParse(payload);
      if (!parsed.success) {
        const nextErrors: { key?: string; name?: string } = {};
        for (const issue of parsed.error.issues) {
          if (issue.path[0] === "name") nextErrors.name = issue.message;
        }
        setErrors(nextErrors);
        return;
      }
      setErrors({});
      updateFlag.mutate({ flagKey: editing.key, input: parsed.data });
      return;
    }

    const parsed = featureFlagInputSchema.safeParse({ ...payload, key });
    if (!parsed.success) {
      const nextErrors: { key?: string; name?: string } = {};
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === "key") nextErrors.key = issue.message;
        if (issue.path[0] === "name") nextErrors.name = issue.message;
      }
      setErrors(nextErrors);
      return;
    }
    setErrors({});
    createFlag.mutate(parsed.data);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(560px,calc(100%-32px))]">
        <DialogTitle>
          {editing
            ? readOnly
              ? `Inspect flag: ${editing.key}`
              : `Edit flag: ${editing.key}`
            : "New feature flag"}
        </DialogTitle>
        <DialogDescription>
          Evaluation order: Kill switch → Deny lists → Allow lists → Plans →
          Deterministic percentage rollout.
        </DialogDescription>
        <form onSubmit={submit} noValidate className="grid gap-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field
              label="Flag key"
              htmlFor={keyId}
              error={errors.key}
              hint="Lowercase slug used in useFlag() and requireFlag()."
            >
              <Input
                id={keyId}
                value={key}
                disabled={Boolean(editing) || readOnly}
                placeholder="new_checkout_flow"
                className="font-mono"
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => {
                  setKey(event.target.value);
                  if (errors.key)
                    setErrors((prev) => ({ ...prev, key: undefined }));
                }}
              />
            </Field>
            <Field label="Name" htmlFor={nameId} error={errors.name}>
              <Input
                id={nameId}
                value={name}
                disabled={readOnly}
                placeholder="New checkout flow"
                onChange={(event) => {
                  setName(event.target.value);
                  if (errors.name)
                    setErrors((prev) => ({ ...prev, name: undefined }));
                }}
              />
            </Field>
          </div>

          <Field label="Description" htmlFor={descriptionId} optional>
            <Textarea
              id={descriptionId}
              value={description}
              disabled={readOnly}
              rows={2}
              placeholder="What this flag controls and when it can be removed."
              onChange={(event) => setDescription(event.target.value)}
            />
          </Field>

          <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-panel/60 px-3 py-2.5">
            <div className="grid gap-0.5">
              <span className="font-[550] text-[12px] text-foreground">
                Enabled (kill switch)
              </span>
              <span className="text-[11px] text-muted-foreground">
                Turning this off immediately returns false for everyone,
                including allow lists.
              </span>
            </div>
            <Switch
              aria-label="Enabled"
              checked={enabled}
              disabled={readOnly}
              onCheckedChange={setEnabled}
            />
          </div>

          <Field
            label="Rollout percentage"
            htmlFor={rolloutId}
            hint="Deterministic per organisation (or user when signed in without an active org)."
          >
            <div className="flex items-center gap-3">
              <input
                type="range"
                aria-label="Rollout percentage slider"
                min={0}
                max={100}
                step={1}
                value={rolloutPercent}
                disabled={readOnly}
                onChange={(event) =>
                  setRolloutPercent(
                    Math.max(0, Math.min(100, Number(event.target.value) || 0)),
                  )
                }
                className="h-1.5 flex-1 cursor-pointer accent-(--fr-tint) disabled:cursor-not-allowed"
              />
              <div className="flex w-20 items-center gap-1">
                <Input
                  id={rolloutId}
                  type="number"
                  min={0}
                  max={100}
                  value={rolloutPercent}
                  disabled={readOnly}
                  onChange={(event) => {
                    const parsed = Number.parseInt(event.target.value, 10);
                    setRolloutPercent(
                      Number.isNaN(parsed)
                        ? 0
                        : Math.max(0, Math.min(100, parsed)),
                    );
                  }}
                />
                <span className="text-[11px] text-muted-foreground">%</span>
              </div>
            </div>
          </Field>

          <fieldset className="grid gap-2">
            <legend className="text-foreground">Plan targeting</legend>
            <div className="flex flex-wrap gap-4 pt-0.5">
              {planIds.map((planId) => {
                const checked = selectedPlans.includes(planId);
                const checkboxId = `${rolloutId}-plan-${planId}`;
                return (
                  <div key={planId} className="flex items-center gap-2">
                    <Checkbox
                      id={checkboxId}
                      checked={checked}
                      disabled={readOnly}
                      onCheckedChange={(state) =>
                        togglePlan(planId, state === true)
                      }
                    />
                    <Label
                      htmlFor={checkboxId}
                      className="cursor-pointer text-[12px]"
                    >
                      {plans[planId].name}
                    </Label>
                  </div>
                );
              })}
            </div>
            <span className="text-[11px] text-muted-foreground leading-[1.5]">
              Leave all unchecked to allow every plan (including signed-out
              visitors).
            </span>
          </fieldset>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field
              label="Allow organisations"
              htmlFor={allowOrgsId}
              optional
              hint="Comma or newline separated org IDs."
            >
              <Textarea
                id={allowOrgsId}
                value={allowOrganizations}
                disabled={readOnly}
                rows={2}
                className="font-mono text-[11px]"
                placeholder="org_123"
                onChange={(event) => setAllowOrganizations(event.target.value)}
              />
            </Field>
            <Field
              label="Deny organisations"
              htmlFor={denyOrgsId}
              optional
              hint="Overrides allow lists and rollout."
            >
              <Textarea
                id={denyOrgsId}
                value={denyOrganizations}
                disabled={readOnly}
                rows={2}
                className="font-mono text-[11px]"
                placeholder="org_456"
                onChange={(event) => setDenyOrganizations(event.target.value)}
              />
            </Field>
            <Field
              label="Allow users"
              htmlFor={allowUsersId}
              optional
              hint="Comma or newline separated user IDs."
            >
              <Textarea
                id={allowUsersId}
                value={allowUsers}
                disabled={readOnly}
                rows={2}
                className="font-mono text-[11px]"
                placeholder="user_123"
                onChange={(event) => setAllowUsers(event.target.value)}
              />
            </Field>
            <Field
              label="Deny users"
              htmlFor={denyUsersId}
              optional
              hint="Overrides allow lists and rollout."
            >
              <Textarea
                id={denyUsersId}
                value={denyUsers}
                disabled={readOnly}
                rows={2}
                className="font-mono text-[11px]"
                placeholder="user_456"
                onChange={(event) => setDenyUsers(event.target.value)}
              />
            </Field>
          </div>

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                {readOnly ? "Close" : "Cancel"}
              </Button>
            </DialogClose>
            {!readOnly && (
              <Button type="submit" loading={pending}>
                {editing ? "Save changes" : "Create flag"}
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function AdminFlagsPage() {
  const readOnly = useReadOnly();
  const queryClient = useQueryClient();
  const query = useQuery(adminFlagsOptions);
  const flags = query.data?.flags ?? [];

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<FeatureFlag | null>(null);
  const [togglingKey, setTogglingKey] = useState<string | null>(null);

  const invalidate = () => {
    void queryClient.invalidateQueries({
      queryKey: adminFlagsOptions.queryKey,
    });
    void queryClient.invalidateQueries({ queryKey: flagsOptions.queryKey });
  };

  const quickToggle = useMutation({
    mutationFn: ({ key, enabled }: { key: string; enabled: boolean }) =>
      post(
        `/api/admin/flags/${encodeURIComponent(key)}`,
        featureFlagSchema,
        { enabled },
        "PATCH",
      ),
    onMutate: ({ key }) => setTogglingKey(key),
    onSuccess: (updated) => {
      invalidate();
      toast.success(`${updated.key} turned ${updated.enabled ? "on" : "off"}`);
    },
    onError: (error) => toast.error(error.message),
    onSettled: () => setTogglingKey(null),
  });

  const deleteFlag = useMutation({
    mutationFn: (key: string) =>
      remove(
        `/api/admin/flags/${encodeURIComponent(key)}`,
        deletedResponseSchema,
      ),
    onSuccess: (_, key) => {
      invalidate();
      toast.success(`Deleted flag "${key}"`);
    },
    onError: (error) => toast.error(error.message),
  });

  const openCreate = () => {
    setEditing(null);
    setDialogOpen(true);
  };

  const openEdit = useCallback((flag: FeatureFlag) => {
    setEditing(flag);
    setDialogOpen(true);
  }, []);

  const columns = useMemo(
    () => [
      columnHelper.accessor("key", {
        header: "Flag",
        cell: (info) => {
          const flag = info.row.original;
          return (
            <div className="grid max-w-80 gap-0.5 py-0.5">
              <div className="flex items-center gap-2">
                <span className="truncate font-[550] text-foreground">
                  {flag.name}
                </span>
              </div>
              <code className="truncate font-mono text-[11px] text-muted-foreground">
                {flag.key}
              </code>
              {flag.description && (
                <span className="truncate text-[11px] text-muted-foreground">
                  {flag.description}
                </span>
              )}
            </div>
          );
        },
      }),
      columnHelper.accessor("enabled", {
        header: "Status",
        cell: (info) => {
          const flag = info.row.original;
          return (
            <div className="flex items-center gap-2.5">
              <Switch
                aria-label={`Toggle ${flag.key}`}
                checked={flag.enabled}
                disabled={readOnly || togglingKey === flag.key}
                onCheckedChange={(checked) =>
                  quickToggle.mutate({ key: flag.key, enabled: checked })
                }
              />
              <Badge variant={flag.enabled ? "success" : "neutral"}>
                {flag.enabled ? "Enabled" : "Off"}
              </Badge>
            </div>
          );
        },
      }),
      columnHelper.accessor("rolloutPercent", {
        header: "Rollout",
        cell: (info) => {
          const percent = info.getValue();
          return (
            <div className="flex items-center gap-2">
              <div
                aria-hidden
                className="h-1.5 w-14 overflow-hidden rounded-full bg-(--fr-input)"
              >
                <div
                  className="h-full rounded-full bg-tint"
                  style={{ width: `${percent}%` }}
                />
              </div>
              <span className="tabular-nums text-[12px] text-foreground">
                {percent}%
              </span>
            </div>
          );
        },
      }),
      columnHelper.display({
        id: "targeting",
        header: "Targeting",
        cell: (info) => {
          const parts = targetingParts(info.row.original);
          return (
            <div className="flex flex-wrap gap-1">
              {parts.map((part) => (
                <Badge key={part} variant="neutral">
                  {part}
                </Badge>
              ))}
            </div>
          );
        },
      }),
      columnHelper.accessor("updatedAt", {
        header: "Updated",
        cell: (info) => (
          <span className="whitespace-nowrap text-[11px] text-muted-foreground">
            {relativeTime(info.getValue())}
          </span>
        ),
      }),
      columnHelper.display({
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        cell: (info) => {
          const flag = info.row.original;
          return (
            <div className="flex items-center justify-end gap-1.5">
              <Button
                size="sm"
                variant="outline"
                onClick={() => openEdit(flag)}
                aria-label={`${readOnly ? "Inspect" : "Edit"} ${flag.key}`}
              >
                <Pencil className="size-3" />
                {readOnly ? "Inspect" : "Edit"}
              </Button>
              <ConfirmAction
                title={`Delete "${flag.key}"?`}
                description={`Deleting ${flag.name} (${flag.key}) removes all targeting rules. Code checking useFlag("${flag.key}") will receive its fallback value (false).`}
                confirmLabel="Delete flag"
                size="sm"
                disabled={readOnly || deleteFlag.isPending}
                onConfirm={() => deleteFlag.mutate(flag.key)}
              >
                <Trash2 className="size-3" />
                Delete
              </ConfirmAction>
            </div>
          );
        },
      }),
    ],
    [readOnly, togglingKey, quickToggle, deleteFlag, openEdit],
  );

  const enabledCount = flags.filter((flag) => flag.enabled).length;
  const targetedCount = flags.filter(isTargeted).length;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ListToolbar title="Feature flags" total={flags.length}>
        <Button size="sm" disabled={readOnly} onClick={openCreate}>
          <Plus className="size-3.5" />
          New flag
        </Button>
      </ListToolbar>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid w-full max-w-260 gap-6 px-5 pt-7 pb-20">
          {query.isError ? (
            <QueryError error={query.error} retry={() => query.refetch()} />
          ) : query.isPending ? (
            <Loading />
          ) : (
            <>
              <div className="grid grid-cols-3 gap-2.5">
                <Tile label="Total flags" value={flags.length} />
                <Tile label="Enabled" value={enabledCount} />
                <Tile label="Gradual or targeted" value={targetedCount} />
              </div>

              {flags.length === 0 ? (
                <EmptyState
                  icon={<Flag />}
                  title="No feature flags yet"
                  description="Create a runtime feature flag to ship behind a kill switch, roll out gradually by percentage, or target specific plans, organisations, and users."
                  action={
                    <Button size="sm" disabled={readOnly} onClick={openCreate}>
                      <Plus className="size-3.5" />
                      New flag
                    </Button>
                  }
                />
              ) : (
                <DataTable
                  data={flags}
                  columns={columns}
                  getRowId={(row) => row.key}
                  pageSize={10}
                  ariaLabel="Feature flags"
                  searchPlaceholder="Search flags by key, name, plan…"
                  globalFilterFn={(row, queryText) =>
                    row.key.toLowerCase().includes(queryText) ||
                    row.name.toLowerCase().includes(queryText) ||
                    row.description.toLowerCase().includes(queryText) ||
                    row.plans.some((plan) =>
                      plan.toLowerCase().includes(queryText),
                    ) ||
                    row.allowOrganizations.some((id) =>
                      id.toLowerCase().includes(queryText),
                    ) ||
                    row.allowUsers.some((id) =>
                      id.toLowerCase().includes(queryText),
                    )
                  }
                />
              )}
            </>
          )}
        </div>
      </div>

      {dialogOpen && (
        <FlagEditorDialog
          key={editing?.key ?? "new"}
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          editing={editing}
          readOnly={readOnly}
        />
      )}
    </div>
  );
}
