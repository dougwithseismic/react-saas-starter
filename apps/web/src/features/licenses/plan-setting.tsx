/*
 * Plans' license keys (PRD 150, part B), above Admin → Store → Licenses:
 * whether each paid plan gives its workspaces a key, and how many
 * activations that key allows (blank for no limit). Ticking a plan gives a
 * key at once to each workspace already on it; turning it off stops those
 * keys, so it asks first. A plan's key lasts while the subscription does,
 * so there's no expiry to set. The limit applies to plans' keys at once.
 */
import {
  type LicensePlan,
  type LicensePlanInput,
  licenseLimits,
  licensePlanSavedSchema,
} from "@repo/contracts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Button,
  Field,
  Input,
  SettingsCard,
  Switch,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { type KeyboardEvent, useId, useState } from "react";
import { post, problemOf } from "../../lib/api";
import { useReadOnly } from "../store/admin/shared";
import { licensePlansOptions, refreshLicenses } from "./queries";

/** The limit typed, or what's wrong with it. */
function readLimit(text: string) {
  const value = text.trim();
  if (value === "") return { value: null };
  if (!/^\d+$/.test(value)) return { problem: "Type a limit as a number" };
  const number = Number(value);
  if (number < 1) return { problem: "Type a limit of at least 1" };
  if (number > licenseLimits.activationLimit)
    return {
      problem: `At most ${licenseLimits.activationLimit.toLocaleString()}`,
    };
  return { value: number };
}

const workspaces = (count: number) =>
  count === 1 ? "1 workspace" : `${count.toLocaleString()} workspaces`;

export function LicensePlansCard() {
  const query = useQuery(licensePlansOptions);
  const readOnly = useReadOnly();
  if (!query.data) return null;
  return (
    <SettingsCard
      title="Plans' license keys"
      description="A workspace on a ticked plan gets one key, shown on its Billing page. It works while the subscription does, past due included, and stops when it ends."
    >
      <div className="grid gap-3">
        {query.data.plans.map((plan) => (
          <PlanRow
            // A fresh row each time the saved setting changes.
            key={`${plan.planId}-${plan.enabled}-${plan.activationLimit}`}
            plan={plan}
            readOnly={readOnly}
          />
        ))}
      </div>
    </SettingsCard>
  );
}

function PlanRow({ plan, readOnly }: { plan: LicensePlan; readOnly: boolean }) {
  const ids = { enabled: useId(), limit: useId() };
  const [limit, setLimit] = useState(
    plan.activationLimit === null ? "" : String(plan.activationLimit),
  );
  const [attempted, setAttempted] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const read = readLimit(limit);
  const problem = "problem" in read ? read.problem : null;
  const typed = "value" in read ? (read.value ?? null) : null;
  const dirty =
    plan.enabled && (problem !== null || typed !== plan.activationLimit);
  const save = useMutation({
    mutationFn: (input: LicensePlanInput) =>
      post(
        `/api/admin/store/license-plans/${encodeURIComponent(plan.planId)}`,
        licensePlanSavedSchema,
        input,
        "PUT",
      ),
    onSuccess: (saved) => {
      refreshLicenses();
      toast.success(saved.message);
    },
    onError: (error) => toast.error(problemOf(error)),
  });
  const submit = () => {
    setAttempted(true);
    if (problem) return;
    save.mutate({ enabled: true, activationLimit: typed });
  };
  const onEnter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    submit();
  };
  const turnOff = () =>
    save.mutate({ enabled: false, activationLimit: plan.activationLimit });
  return (
    <div className="grid gap-2.5 border-(--fr-card-border) border-t pt-3 first:border-t-0 first:pt-0">
      <div className="flex items-start justify-between gap-3">
        <label htmlFor={ids.enabled} className="grid gap-0.5">
          <span className="text-foreground">{plan.name}</span>
          <span className="text-muted-foreground">
            {plan.enabled
              ? `${workspaces(plan.issued)} of ${plan.subscribed.toLocaleString()} on it ${plan.issued === 1 ? "has" : "have"} a key`
              : `${workspaces(plan.subscribed)} on it now`}
          </span>
        </label>
        <Switch
          id={ids.enabled}
          aria-label={`${plan.name} gives a license key`}
          checked={plan.enabled}
          disabled={readOnly || save.isPending}
          onCheckedChange={(on) => {
            if (on)
              save.mutate({
                enabled: true,
                activationLimit: problem ? plan.activationLimit : typed,
              });
            else if (plan.issued > 0) setConfirming(true);
            else turnOff();
          }}
        />
      </div>
      {plan.enabled && (
        <div className="flex flex-wrap items-end justify-between gap-3">
          <Field
            label="Activation limit"
            htmlFor={ids.limit}
            hint="Devices or installs one workspace's key can be active on at once. Blank for no limit."
            error={attempted ? problem : null}
          >
            <Input
              id={ids.limit}
              inputMode="numeric"
              placeholder="Unlimited"
              className="max-w-40"
              value={limit}
              disabled={readOnly}
              onKeyDown={onEnter}
              onChange={(event) => setLimit(event.target.value)}
            />
          </Field>
          {dirty && !readOnly && (
            <Button
              type="button"
              size="sm"
              loading={save.isPending}
              onClick={submit}
            >
              Save limit
            </Button>
          )}
        </div>
      )}
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogTitle>Stop {plan.name}'s license keys?</AlertDialogTitle>
          <AlertDialogDescription>
            {workspaces(plan.issued)} on {plan.name} lose{" "}
            {plan.issued === 1 ? "its key" : "their keys"}: every check answers
            that the plan has ended, and your webhooks get license.revoked.
            Ticking it again gives the same keys back, with license.reinstated.
          </AlertDialogDescription>
          <div className="flex justify-end gap-2.5">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={turnOff}>
              Stop the keys
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
