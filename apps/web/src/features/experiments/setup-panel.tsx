import {
  type Experiment,
  experimentLimits,
  experimentSchema,
  toEventGoal,
} from "@repo/contracts";
import {
  Button,
  Feedback,
  Input,
  PanelSection,
  Segmented,
  SegmentedItem,
  SeriesSwatch,
  SidePanel,
  Textarea,
} from "@repo/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ExternalLink } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { post } from "../../lib/api";
import { BanditSettings } from "./bandit-settings";
import { previewHref } from "./draft-panel";
import { GoalBuilder, goalProblem, useGoalNames } from "./goal-builder";
import {
  experimentOptions,
  experimentPath,
  experimentsKey,
  goalCopy,
} from "./queries";
import { ScheduleFields } from "./schedule";
import { useTestPath } from "./test-path";

/** A started test's variants, locked, with a preview of each. */
function VariantsSection({ experiment }: { experiment: Experiment }) {
  const shown = useTestPath([experiment.pageSlug]);
  return (
    <PanelSection title="Variants">
      <div className="grid gap-1.5 px-2.5">
        {experiment.variants.map((variant, index) => (
          <div key={variant.id} className="flex min-h-7 items-center gap-1.5">
            <SeriesSwatch index={index} />
            <span className="min-w-0 flex-1 truncate">{variant.name}</span>
            {experiment.allocation === "split" && (
              <span className="text-muted-foreground tabular-nums">
                {variant.weight}%
              </span>
            )}
            <Button
              asChild
              variant="ghost"
              size="icon"
              aria-label={`Preview ${variant.name}`}
              title="Preview on the site"
            >
              <a
                href={previewHref(
                  shown.path(experiment.pageSlug),
                  experiment,
                  variant.key,
                )}
                target="_blank"
                rel="noreferrer"
              >
                <ExternalLink />
              </a>
            </Button>
          </div>
        ))}
        <p className="text-(--fr-text-muted) leading-[1.6]">
          Variants are locked once a test starts, so every visitor in the
          results saw the same versions.
        </p>
      </div>
    </PanelSection>
  );
}

export function SetupPanel({ experiment }: { experiment: Experiment }) {
  const queryClient = useQueryClient();
  const started = experiment.status !== "draft";
  const formNames = useGoalNames(toEventGoal(experiment.goal), started);
  const [name, setName] = useState(experiment.name);
  const [hypothesis, setHypothesis] = useState(experiment.hypothesis);
  useEffect(() => {
    setName(experiment.name);
    setHypothesis(experiment.hypothesis);
  }, [experiment.name, experiment.hypothesis]);
  // The goal is edited as registered events; an older test's goal is shown
  // as the same events. Each valid change saves after a short pause.
  // Only the user's edits save (opening an older draft never writes), and
  // the server's copy replaces the local one only while nothing is edited.
  const saved = JSON.stringify(experiment.goal);
  const [goal, setLocalGoal] = useState(() => toEventGoal(experiment.goal));
  const edited = useRef(false);
  const setGoal = (next: typeof goal) => {
    edited.current = true;
    setLocalGoal(next);
  };
  useEffect(() => {
    if (!edited.current) setLocalGoal(toEventGoal(JSON.parse(saved)));
  }, [saved]);
  const update = useMutation({
    mutationFn: (change: Record<string, unknown>) =>
      post(experimentPath(experiment.id), experimentSchema, change, "PATCH"),
    onSuccess: (savedExperiment) => {
      queryClient.setQueryData(
        experimentOptions(experiment.id).queryKey,
        savedExperiment,
      );
      void queryClient.invalidateQueries({ queryKey: experimentsKey });
    },
  });
  const { mutate } = update;
  useEffect(() => {
    if (
      !edited.current ||
      started ||
      goalProblem(goal) ||
      JSON.stringify(goal) === saved
    )
      return;
    const timer = setTimeout(() => mutate({ goal }), 600);
    return () => clearTimeout(timer);
  }, [goal, saved, started, mutate]);
  return (
    <SidePanel
      side="right"
      aria-label="Setup"
      className="w-[300px] max-[1099px]:w-full max-[1099px]:border-l-0"
    >
      <div className="flex h-12.75 shrink-0 items-center pl-2.5">
        <h2 className="font-[550] text-foreground">Setup</h2>
      </div>
      <PanelSection title="Test">
        <div className="grid gap-2.5 px-2.5">
          <Input
            aria-label="Name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            onBlur={() =>
              name.trim() && name !== experiment.name && update.mutate({ name })
            }
          />
          <Textarea
            aria-label="Hypothesis"
            placeholder="We think a shorter headline will get more sign-ups because…"
            value={hypothesis}
            onChange={(event) => setHypothesis(event.target.value)}
            onBlur={() =>
              hypothesis !== experiment.hypothesis &&
              update.mutate({ hypothesis })
            }
          />
          <span className="text-(--fr-text-muted)">
            {experiment.kind === "page" ? "Whole page" : "One section"} on{" "}
            <Link
              to="/admin/pages/$pageId/edit"
              params={{ pageId: experiment.pageId }}
              className="text-tint"
            >
              {experiment.pageTitle}
            </Link>
          </span>
        </div>
      </PanelSection>
      <PanelSection title="Goal">
        <div className="px-2.5">
          {started ? (
            <span>{goalCopy(experiment.goal, formNames)}</span>
          ) : (
            <GoalBuilder goal={goal} onChange={setGoal} />
          )}
        </div>
      </PanelSection>
      <PanelSection title="Traffic">
        <div className="grid gap-2.5 px-2.5">
          <Segmented
            type="single"
            aria-label="Traffic"
            value={experiment.allocation}
            disabled={started}
            onValueChange={(value) =>
              value &&
              value !== experiment.allocation &&
              update.mutate({ allocation: value })
            }
          >
            <SegmentedItem value="split">Fixed split</SegmentedItem>
            <SegmentedItem value="bandit">Bandit</SegmentedItem>
          </Segmented>
          <span className="text-(--fr-text-muted) leading-[1.6]">
            {experiment.allocation === "split"
              ? "Visitors are shared by each variant's traffic for the whole test. Best for a clean read."
              : `Every variant gets its share of the first ${experimentLimits.minVisitors} visitors, then more traffic goes to the variants that ${experiment.reward === "revenue" ? "earn the most" : "convert"}, so fewer visitors see a loser.`}
          </span>
          {experiment.allocation === "bandit" && (
            <BanditSettings
              className="grid gap-2.5"
              reward={experiment.reward}
              context={experiment.context}
              disabled={started}
              onReward={(reward) => update.mutate({ reward })}
              onContext={(context) => update.mutate({ context })}
            />
          )}
        </div>
      </PanelSection>
      <PanelSection title="Schedule">
        <div className="px-2.5">
          <ScheduleFields
            value={{ startsAt: experiment.startsAt, endsAt: experiment.endsAt }}
            started={started}
            startedAt={experiment.startedAt}
            completed={experiment.status === "completed"}
            onChange={(change) => update.mutate(change)}
          />
        </div>
      </PanelSection>
      {started && <VariantsSection experiment={experiment} />}
      <Feedback error={update.error?.message} />
    </SidePanel>
  );
}
