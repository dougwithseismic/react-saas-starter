/*
 * A link's rotation (PRD 148, part B): people split between up to five
 * destinations by weight, each person kept on theirs. "Shift to the best"
 * makes it an experiment: once every destination has had enough people it
 * sends more to whichever reaches the goal (PRD 32's events) or brings in
 * the most revenue, and can send everyone to the winner by itself.
 */
import {
  formatPrice,
  type LinkDetail,
  type LinkRotation,
  linkDetailSchema,
  type RotationArmKey,
  rotationArmKeys,
  rotationArms,
} from "@repo/contracts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Button,
  createDataTableColumnHelper,
  DataTable,
  Field,
  Input,
  Segmented,
  SegmentedItem,
  Switch,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Plus, Trophy, X } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { post } from "../../lib/api";
import { GoalBuilder } from "../experiments/goal-builder";
import { count, percent } from "../experiments/queries";
import { DestinationPicker } from "./destination";
import { linkRotationOptions } from "./queries";
import { shortText } from "./shared";
import { pinAfter, VariantSelect } from "./variant";

/** "A" to "E", as the letters read on the card. */
const letter = (key: string) => key.toUpperCase();

/** A destination as the results table names it. */
const named = (destination: string) =>
  destination.startsWith("/") ? destination : shortText(destination);

function Weight({
  id,
  value,
  share,
  onChange,
  disabled,
  label,
}: {
  id: string;
  value: number;
  share: number;
  onChange: (value: number) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <span className="flex shrink-0 items-center gap-1.5">
      <Input
        id={id}
        aria-label={label}
        inputMode="numeric"
        className="w-14 text-right tabular-nums"
        value={String(value)}
        disabled={disabled}
        onChange={(event) =>
          onChange(
            Math.min(
              100,
              Number(event.target.value.replace(/\D/g, "").slice(0, 3) || 0),
            ),
          )
        }
      />
      <span className="w-10 text-right text-(--fr-text-muted) tabular-nums">
        {percent(share, 0)}
      </span>
    </span>
  );
}

function Results({
  linkId,
  readOnly,
  onPicked,
}: {
  linkId: string;
  readOnly?: boolean;
  onPicked: (next: LinkDetail) => void;
}) {
  const results = useQuery(linkRotationOptions(linkId));
  const [picking, setPicking] = useState<{
    key: string;
    destination: string;
  } | null>(null);
  const pick = useMutation({
    mutationFn: (arm: string) =>
      post(
        `/api/admin/links/${encodeURIComponent(linkId)}/rotation/winner`,
        linkDetailSchema,
        { arm },
      ),
    onSuccess: (next) => {
      setPicking(null);
      onPicked(next);
      toast.success(`Everyone goes to ${next.link.destination} now`);
    },
    onError: (error) => toast.error(error.message),
  });
  const data = results.data;
  const revenue = data?.reward === "revenue";
  type ArmRow = NonNullable<typeof data>["arms"][number];
  const columns = useMemo(() => {
    const col = createDataTableColumnHelper<ArmRow>();
    const base = [
      col.accessor("key", {
        header: "Destination",
        cell: ({ row }) => {
          const arm = row.original;
          return (
            <span className="flex min-w-0 max-w-56 items-center gap-1.5">
              <span className="shrink-0 font-[550] text-foreground">
                {letter(arm.key)}
              </span>
              <span className="min-w-0 truncate font-mono text-[11px] text-muted-foreground">
                {named(arm.destination)}
              </span>
              {data?.winner === arm.key && (
                <Trophy
                  aria-label="Winner"
                  className="size-3.5 shrink-0 text-(--fr-success)"
                />
              )}
            </span>
          );
        },
      }),
      col.accessor("visitors", {
        header: () => <span className="block text-right">Visitors</span>,
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      col.accessor((arm) => (revenue ? arm.revenuePerVisitor : arm.rate), {
        id: "goal",
        header: () => (
          <span className="block text-right">
            {revenue ? "Per visitor" : "Reached goal"}
          </span>
        ),
        cell: ({ row }) => {
          const arm = row.original;
          return (
            <span className="block text-right tabular-nums">
              {revenue
                ? data?.currency
                  ? formatPrice(
                      Math.round(arm.revenuePerVisitor),
                      data.currency,
                    )
                  : "—"
                : `${count(arm.conversions)} · ${percent(arm.rate)}`}
            </span>
          );
        },
      }),
      col.accessor("best", {
        header: () => <span className="block text-right">Chance best</span>,
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {percent(info.getValue(), 0)}
          </span>
        ),
      }),
      col.accessor("share", {
        header: () => <span className="block text-right">Share now</span>,
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {percent(info.getValue(), 0)}
          </span>
        ),
      }),
    ];
    if (readOnly) return base;
    return [
      ...base,
      col.display({
        id: "actions",
        header: () => <span className="sr-only">Send everyone</span>,
        cell: ({ row }) => (
          <div className="text-right">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setPicking(row.original)}
            >
              Send everyone
            </Button>
          </div>
        ),
      }),
    ];
  }, [data?.currency, data?.winner, readOnly, revenue]);
  if (!data?.on || data.arms.length === 0) return null;
  const short = data.arms.filter(
    (arm) => arm.weight > 0 && arm.visitors < data.minVisitors,
  ).length;
  const verdict = data.winner
    ? `${letter(data.winner)} is clearly best.`
    : short > 0
      ? `Waiting for people: a winner needs ${count(data.minVisitors)} through every destination (${short} short).`
      : "No clear winner yet.";
  return (
    <div className="grid gap-2" data-rotation-results="">
      <span className="flex flex-wrap items-baseline gap-x-2 text-foreground">
        Results
        <span className="text-(--fr-text-muted)">
          {data.startedAt
            ? `since ${new Date(data.startedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`
            : ""}
        </span>
      </span>
      <DataTable
        data={data.arms}
        columns={columns}
        getRowId={(arm) => arm.key}
        dense
        pageSize={10}
        hideFooterWhenSinglePage
        ariaLabel="Link rotation results"
      />
      <span className="text-(--fr-text-muted)" aria-live="polite">
        {verdict}
      </span>
      <AlertDialog
        open={!!picking}
        onOpenChange={(open) => !open && setPicking(null)}
      >
        <AlertDialogContent>
          <AlertDialogTitle>
            Send everyone to {picking ? letter(picking.key) : ""}?
          </AlertDialogTitle>
          <AlertDialogDescription>
            The link goes to {picking ? named(picking.destination) : ""} for
            everyone and stops rotating. Its history keeps where it went before.
          </AlertDialogDescription>
          <div className="flex justify-end gap-2.5">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                if (picking) pick.mutate(picking.key);
              }}
            >
              Send everyone
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export function RotationCard({
  linkId,
  rotation,
  onChange,
  destination,
  rotating,
  readOnly,
  error,
  onPicked,
}: {
  linkId: string;
  rotation: LinkRotation;
  onChange: (rotation: LinkRotation) => void;
  /** Where the link goes now (the draft's): destination A. */
  destination: string;
  /** Whether the saved link rotates, so it has results to show. */
  rotating: boolean;
  readOnly?: boolean;
  error?: string | null;
  onPicked: (next: LinkDetail) => void;
}) {
  const id = useId();
  const arms = rotationArms(rotation, destination);
  const total = arms.reduce((sum, arm) => sum + arm.weight, 0);
  const shareOf = (weight: number) => (total > 0 ? weight / total : 0);
  const set = <K extends keyof LinkRotation>(key: K, value: LinkRotation[K]) =>
    onChange({ ...rotation, [key]: value });
  const setArm = (
    key: RotationArmKey,
    change: Partial<LinkRotation["arms"][number]>,
  ) =>
    set(
      "arms",
      rotation.arms.map((arm) =>
        arm.key === key ? { ...arm, ...change } : arm,
      ),
    );
  const nextKey = rotationArmKeys.find(
    (key) => !rotation.arms.some((arm) => arm.key === key),
  );

  return (
    <div className="grid gap-4">
      <label
        htmlFor={`${id}-on`}
        className="flex items-center gap-2.5 text-foreground"
      >
        <Switch
          id={`${id}-on`}
          checked={rotation.on}
          disabled={readOnly}
          onCheckedChange={(on) =>
            onChange({
              ...rotation,
              on,
              // A second destination to start from, empty to fill in.
              arms:
                on && rotation.arms.length === 0
                  ? [
                      {
                        key: "b",
                        destination: "",
                        weight: rotation.weight,
                        pin: null,
                      },
                    ]
                  : rotation.arms,
            })
          }
        />
        Split people between destinations
      </label>
      {rotation.on && (
        <>
          <fieldset className="grid gap-2" aria-describedby={`${id}-error`}>
            <legend className="mb-1.5 flex w-full items-baseline justify-between text-foreground">
              Destinations
              <span className="text-(--fr-text-muted)">Weight · share</span>
            </legend>
            <div className="flex min-w-0 items-center gap-2">
              <span className="w-4 shrink-0 font-[550] text-foreground">A</span>
              <span className="min-w-0 flex-1 truncate rounded-md bg-(--fr-input) px-2.5 py-1.5 font-mono text-[11px] text-muted-foreground">
                {destination || "Where the link goes"}
              </span>
              <Weight
                id={`${id}-weight-a`}
                label="Weight of A, where the link goes"
                value={rotation.weight}
                share={shareOf(rotation.weight)}
                disabled={readOnly}
                onChange={(value) => set("weight", value)}
              />
              <span className="size-7 shrink-0" />
            </div>
            {rotation.arms.map((arm) => (
              <div key={arm.key} className="flex min-w-0 items-center gap-2">
                <span className="w-4 shrink-0 font-[550] text-foreground">
                  {letter(arm.key)}
                </span>
                <span className="min-w-0 flex-1">
                  <label htmlFor={`${id}-arm-${arm.key}`} className="sr-only">
                    Where {letter(arm.key)} goes
                  </label>
                  <span className="grid gap-1.5">
                    <DestinationPicker
                      id={`${id}-arm-${arm.key}`}
                      value={arm.destination}
                      disabled={readOnly}
                      describedBy={`${id}-error`}
                      onChange={(value) =>
                        setArm(arm.key, {
                          destination: value,
                          // A new page drops the arm's variant.
                          pin: pinAfter(
                            arm.pin ?? null,
                            arm.destination,
                            value,
                          ),
                        })
                      }
                    />
                    <VariantSelect
                      compact
                      label={`Variant ${letter(arm.key)} opens`}
                      destination={arm.destination}
                      pin={arm.pin ?? null}
                      disabled={readOnly}
                      onChange={(pin) => setArm(arm.key, { pin })}
                    />
                  </span>
                </span>
                <Weight
                  id={`${id}-weight-${arm.key}`}
                  label={`Weight of ${letter(arm.key)}`}
                  value={arm.weight}
                  share={shareOf(arm.weight)}
                  disabled={readOnly}
                  onChange={(value) => setArm(arm.key, { weight: value })}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove ${letter(arm.key)}`}
                  disabled={readOnly}
                  onClick={() =>
                    set(
                      "arms",
                      rotation.arms.filter((each) => each.key !== arm.key),
                    )
                  }
                >
                  <X />
                </Button>
              </div>
            ))}
            {nextKey && !readOnly && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="justify-self-start"
                onClick={() =>
                  set("arms", [
                    ...rotation.arms,
                    { key: nextKey, destination: "", weight: 50, pin: null },
                  ])
                }
              >
                <Plus />
                Add a destination
              </Button>
            )}
            <span
              id={`${id}-error`}
              className={error ? "text-destructive" : "text-(--fr-text-muted)"}
            >
              {error ??
                "Each person keeps going to the same one. Weights are shares of new people."}
            </span>
          </fieldset>
          <Field
            label="Split"
            hint={
              rotation.allocation === "bandit"
                ? "Keeps your weights until every destination has had 100 people, then sends more to the best and keeps checking."
                : "Keeps your weights until you change them."
            }
          >
            <Segmented
              type="single"
              aria-label="Split"
              value={rotation.allocation}
              disabled={readOnly}
              onValueChange={(value) =>
                value && set("allocation", value as LinkRotation["allocation"])
              }
            >
              <SegmentedItem value="split">Keep the weights</SegmentedItem>
              <SegmentedItem value="bandit">Shift to the best</SegmentedItem>
            </Segmented>
          </Field>
          <Field label="Best is the one with the most">
            <Segmented
              type="single"
              aria-label="Best is the one with the most"
              value={rotation.reward}
              disabled={readOnly}
              onValueChange={(value) =>
                value && set("reward", value as LinkRotation["reward"])
              }
            >
              <SegmentedItem value="conversions">
                People reaching the goal
              </SegmentedItem>
              <SegmentedItem value="revenue">Revenue per person</SegmentedItem>
            </Segmented>
          </Field>
          <Field
            label="Goal"
            hint={
              rotation.reward === "revenue"
                ? "Shown beside revenue. Revenue is sales the link led to, last click winning, net of tax and refunds."
                : undefined
            }
          >
            <GoalBuilder
              goal={{ type: "events", ...rotation.goal }}
              disabled={readOnly}
              onChange={({ match, events }) => set("goal", { match, events })}
            />
          </Field>
          <label
            htmlFor={`${id}-auto`}
            className="flex items-center gap-2.5 text-foreground"
          >
            <Switch
              id={`${id}-auto`}
              checked={rotation.autoPick}
              disabled={readOnly}
              onCheckedChange={(on) => set("autoPick", on)}
            />
            Send everyone to the winner once one is clearly best
          </label>
        </>
      )}
      {rotating && (
        <Results linkId={linkId} readOnly={readOnly} onPicked={onPicked} />
      )}
    </div>
  );
}
