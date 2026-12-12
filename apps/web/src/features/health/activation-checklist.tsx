import type { ActivationStepKey } from "@repo/contracts";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  cn,
  Progress,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  ListChecks,
  X,
} from "lucide-react";
import { useState } from "react";
import { problemOf } from "../../lib/api";
import {
  activationKey,
  activationOptions,
  completeActivationStep,
  dismissActivation,
} from "./queries";

export function ActivationChecklist({
  organizationId,
  readOnly = false,
}: {
  organizationId: string;
  readOnly?: boolean;
}) {
  const queryClient = useQueryClient();
  const [collapsed, setCollapsed] = useState(false);
  const [locallyHidden, setLocallyHidden] = useState(false);

  const activation = useQuery(activationOptions(organizationId));

  const completeMutation = useMutation({
    mutationFn: (stepKey: ActivationStepKey) =>
      completeActivationStep(organizationId, stepKey),
    onSuccess: (updated) => {
      queryClient.setQueryData(activationKey(organizationId), updated);
      toast.success("Step marked complete");
    },
    onError: (error) => toast.error(problemOf(error)),
  });

  const dismissMutation = useMutation({
    mutationFn: () => dismissActivation(organizationId, true),
    onSuccess: (updated) => {
      queryClient.setQueryData(activationKey(organizationId), updated);
    },
    onError: (error) => toast.error(problemOf(error)),
  });

  const data = activation.data;
  if (
    locallyHidden ||
    !data ||
    data.dismissed ||
    data.completedCount >= data.totalCount
  ) {
    return null;
  }

  return (
    <Card>
      <CardHeader
        icon={<ListChecks />}
        title="Get started"
        description="Complete a few quick steps to activate your workspace."
        action={
          <div className="flex items-center gap-1.5">
            <Badge variant="tint" className="tabular-nums">
              {data.completedCount}/{data.totalCount} done
            </Badge>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={
                collapsed
                  ? "Expand activation checklist"
                  : "Collapse activation checklist"
              }
              onClick={() => setCollapsed((prev) => !prev)}
            >
              {collapsed ? <ChevronDown /> : <ChevronUp />}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Dismiss activation checklist"
              disabled={dismissMutation.isPending}
              onClick={() => {
                if (readOnly) {
                  setLocallyHidden(true);
                  return;
                }
                dismissMutation.mutate();
              }}
            >
              <X />
            </Button>
          </div>
        }
      />
      <CardContent className="grid gap-3">
        <Progress
          value={data.percent}
          label={`${data.percent}% of activation steps completed`}
        />
        {!collapsed && (
          <ul className="grid gap-2">
            {data.steps.map((step) => {
              const marking =
                completeMutation.isPending &&
                completeMutation.variables === step.key;
              return (
                <li
                  key={step.key}
                  className={cn(
                    "flex flex-wrap items-center justify-between gap-3 rounded-lg border border-(--fr-card-border) px-3 py-2.5 transition-colors",
                    step.completed
                      ? "bg-muted/35 text-muted-foreground"
                      : "bg-background hover:bg-muted/20",
                  )}
                >
                  <div className="flex min-w-0 flex-1 items-start gap-2.5">
                    <span
                      className={cn(
                        "mt-0.5 flex size-4.5 shrink-0 items-center justify-center rounded-full border",
                        step.completed
                          ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                          : "border-border bg-background",
                      )}
                      aria-hidden
                    >
                      {step.completed && <Check className="size-3" />}
                    </span>
                    <div className="grid min-w-0 gap-0.5">
                      <span
                        className={cn(
                          "font-[550] text-[13px]",
                          step.completed
                            ? "text-muted-foreground line-through"
                            : "text-foreground",
                        )}
                      >
                        {step.title}
                      </span>
                      <span className="text-[12px] text-muted-foreground leading-[1.45]">
                        {step.description}
                      </span>
                    </div>
                  </div>
                  {!step.completed && (
                    <div className="flex shrink-0 items-center gap-1.5">
                      {!readOnly && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={marking}
                          onClick={() => completeMutation.mutate(step.key)}
                        >
                          {marking ? "Saving…" : "Mark done"}
                        </Button>
                      )}
                      <Button asChild size="sm" variant="secondary">
                        <Link to={step.href}>
                          {step.ctaLabel}
                          <ArrowRight className="size-3" />
                        </Link>
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
