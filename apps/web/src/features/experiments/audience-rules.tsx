/*
 * Personalisation (PRD 49): keep showing a finished test's variant to the
 * audience it won, and see and stop those rules on the page.
 */
import {
  controlKey,
  type Experiment,
  type ExperimentSegment,
  isPageRuleAudience,
  type PageRule,
  pageRuleAudienceName,
  pageRuleListSchema,
  type VariantResult,
} from "@repo/contracts";
import { Button, toast } from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Target, X } from "lucide-react";
import { post, remove } from "../../lib/api";
import { adminKey, pageRulesOptions } from "../admin/queries";

const audience = (rule: Pick<PageRule, "segment" | "value">) =>
  pageRuleAudienceName(rule.segment, rule.value);

function useRuleChanges() {
  const queryClient = useQueryClient();
  const refresh = () =>
    void queryClient.invalidateQueries({
      queryKey: [...adminKey, "page-rules"],
    });
  const create = useMutation({
    mutationFn: (input: {
      experimentId: string;
      variantId: string;
      segment: ExperimentSegment;
      value: string;
    }) => post("/api/admin/page-rules", pageRuleListSchema, input),
    onSuccess: (_, input) => {
      refresh();
      toast.success(
        `Showing it to ${pageRuleAudienceName(input.segment, input.value)}`,
      );
    },
    onError: (error) => toast.error(error.message),
  });
  const stop = useMutation({
    mutationFn: (rule: PageRule) =>
      remove(`/api/admin/page-rules/${encodeURIComponent(rule.id)}`),
    onSuccess: (_, rule) => {
      refresh();
      toast.success(`${audience(rule)} see the page as published again`);
    },
    onError: (error) => toast.error(error.message),
  });
  return { create, stop };
}

/**
 * Under a group of a finished page test whose leader isn't the control:
 * show the leader to that audience, or say it already is.
 */
export function ShowToAudience({
  experiment,
  segment,
  value,
  leader,
}: {
  experiment: Experiment;
  segment: ExperimentSegment;
  value: string;
  leader: VariantResult | null;
}) {
  const eligible =
    experiment.kind === "page" &&
    experiment.status === "completed" &&
    isPageRuleAudience(segment, value);
  const rules = useQuery({
    ...pageRulesOptions(experiment.pageId),
    enabled: eligible,
  });
  const { create, stop } = useRuleChanges();
  if (!eligible || !rules.data) return null;
  const current = rules.data.rules.find(
    (rule) => rule.segment === segment && rule.value === value,
  );
  const name = pageRuleAudienceName(segment, value);
  const mine =
    current?.experimentId === experiment.id && current.label === leader?.name;
  if (mine && current)
    return (
      <div className="flex items-center gap-2 rounded-(--fr-radius) bg-(--fr-input) px-2.5 py-1.5">
        <Target aria-hidden className="size-3.5 shrink-0 text-tint" />
        <span className="mr-auto">
          {current.label} is shown to {name}
        </span>
        <Button
          size="sm"
          variant="ghost"
          loading={stop.isPending}
          onClick={() => stop.mutate(current)}
        >
          Stop
        </Button>
      </div>
    );
  if (!leader || leader.key === controlKey) return null;
  return (
    <div className="grid gap-1">
      <Button
        size="sm"
        variant="secondary"
        className="justify-self-start"
        loading={create.isPending}
        onClick={() =>
          create.mutate({
            experimentId: experiment.id,
            variantId: leader.variantId,
            segment,
            value,
          })
        }
      >
        <Target /> Show {leader.name} to {name}
      </Button>
      {current && (
        <span className="text-(--fr-text-muted)">
          Replaces {current.label}
          {current.experimentName ? ` from ${current.experimentName}` : ""},
          shown to {name} now.
        </span>
      )}
    </div>
  );
}

/** On a page: who sees something other than the published content. */
export function PageAudiences({ pageId }: { pageId: string }) {
  const rules = useQuery(pageRulesOptions(pageId));
  const { stop } = useRuleChanges();
  if (!rules.data?.rules.length) return null;
  return (
    <ul aria-label="Shown to audiences" className="grid gap-2 pl-2.5">
      {rules.data.rules.map((rule) => (
        <li
          key={rule.id}
          aria-label={`${rule.label} for ${audience(rule)}`}
          className="flex items-start gap-2"
        >
          <Target aria-hidden className="mt-0.5 size-3.5 shrink-0 text-tint" />
          <span className="grid min-w-0 flex-1 gap-0.5">
            <span className="text-foreground">
              {audience(rule).replace(/^./, (c) => c.toUpperCase())} see{" "}
              {rule.label}
            </span>
            {rule.experimentId && (
              <Link
                to="/admin/experiments/$experimentId"
                params={{ experimentId: rule.experimentId }}
                search={{}}
                className="truncate text-(--fr-text-muted) no-underline hover:underline"
              >
                From {rule.experimentName ?? "a test"}
              </Link>
            )}
          </span>
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Stop showing ${rule.label} to ${audience(rule)}`}
            loading={stop.isPending && stop.variables?.id === rule.id}
            onClick={() => stop.mutate(rule)}
          >
            <X />
          </Button>
        </li>
      ))}
    </ul>
  );
}
