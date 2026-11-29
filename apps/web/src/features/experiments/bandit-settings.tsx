import type { ExperimentContext, ExperimentReward } from "@repo/contracts";
import { Segmented, SegmentedItem } from "@repo/ui";
import {
  type ContextOption,
  contextCopy,
  contextOption,
  contextOptions,
  rewardCopy,
} from "./queries";

/**
 * A bandit's reward and the audience it learns per (PRD 53), for the new
 * test page and the test's settings panel. "Everyone" is a null context.
 */
export function BanditSettings({
  reward,
  context,
  onReward,
  onContext,
  disabled,
  className,
}: {
  reward: ExperimentReward;
  context: ExperimentContext;
  onReward: (reward: ExperimentReward) => void;
  onContext: (context: ExperimentContext) => void;
  disabled?: boolean;
  className?: string;
}) {
  const learnPer = contextOption(context);
  return (
    <div className={className}>
      <div className="grid content-start gap-1.5">
        <span className="font-[550] text-foreground">Reward</span>
        <Segmented
          type="single"
          aria-label="Reward"
          value={reward}
          disabled={disabled}
          onValueChange={(value) =>
            value && value !== reward && onReward(value as ExperimentReward)
          }
        >
          <SegmentedItem value="conversions">
            {rewardCopy.conversions.label}
          </SegmentedItem>
          <SegmentedItem value="revenue">
            {rewardCopy.revenue.label}
          </SegmentedItem>
        </Segmented>
        <span className="text-(--fr-text-muted) leading-[1.6]">
          {rewardCopy[reward].line}
        </span>
      </div>
      <div className="grid content-start gap-1.5">
        <span className="font-[550] text-foreground">Learn per</span>
        <Segmented
          type="single"
          aria-label="Learn per"
          value={learnPer}
          disabled={disabled}
          onValueChange={(value) =>
            value &&
            value !== learnPer &&
            onContext(
              value === "everyone"
                ? null
                : (value as Exclude<ContextOption, "everyone">),
            )
          }
        >
          {contextOptions.map((option) => (
            <SegmentedItem key={option} value={option}>
              {contextCopy[option].label}
            </SegmentedItem>
          ))}
        </Segmented>
        <span className="text-(--fr-text-muted) leading-[1.6]">
          {contextCopy[learnPer].line}
        </span>
      </div>
    </div>
  );
}
