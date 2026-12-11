/*
 * ComparePane (PRD 161): one variant preview column in A/B comparison,
 * pairing the variant selector, diff badge, reload/open actions, change
 * summary, and reusable ScaledPreviewFrame.
 */
import type { Experiment, ExperimentVariant } from "@repo/contracts";
import {
  Badge,
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SeriesSwatch,
} from "@repo/ui";
import { ExternalLink, RefreshCw } from "lucide-react";
import { type ReactNode, useCallback, useState } from "react";
import { ScaledPreviewFrame } from "../preview/scaled-frame";
import { ChangeSummary, changeCountCopy } from "./changes";
import { variantPreviewSrc } from "./compare-state";
import { keyIndex } from "./queries";

export type ComparePaneProps = {
  experiment: Experiment;
  variant: ExperimentVariant;
  path: string;
  side: "left" | "right";
  width: number;
  onPick: (key: string) => void;
  onFrame: (frame: HTMLIFrameElement | null) => void;
  onLoad?: (frame: HTMLIFrameElement) => void;
  /** Optional extra controls rendered in the pane header. */
  headerEnd?: ReactNode;
  /** Optional overlay rendered over the preview frame. */
  overlay?: ReactNode;
};

export function ComparePane({
  experiment,
  variant,
  path,
  side,
  width,
  onPick,
  onFrame,
  onLoad,
  headerEnd,
  overlay,
}: ComparePaneProps) {
  const [reloadKey, setReloadKey] = useState(0);
  const reload = useCallback(() => setReloadKey((count) => count + 1), []);
  const control = variant.key === experiment.variants[0]?.key;
  const src = variantPreviewSrc(path, experiment.id, variant.key);

  return (
    <section
      aria-label={`${variant.name} preview`}
      className="flex min-h-0 min-w-0 flex-col bg-panel"
    >
      <div className="flex min-h-10 shrink-0 flex-wrap items-center gap-2 border-border border-b px-3 py-1.5">
        <SeriesSwatch index={keyIndex(variant.key)} />
        <Select value={variant.key} onValueChange={onPick}>
          <SelectTrigger
            aria-label={side === "left" ? "Left variant" : "Right variant"}
            className="h-7 w-auto min-w-32 max-w-48 font-[550] text-foreground"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {experiment.variants.map((option) => (
              <SelectItem key={option.id} value={option.key}>
                {option.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {control && experiment.kind === "page" ? (
          <span className="text-(--fr-text-muted)">
            The page as visitors see it now
          </span>
        ) : variant.changed === false ? (
          <Badge variant="warning">Not changed yet</Badge>
        ) : variant.changeCount ? (
          <Badge variant="tint">{changeCountCopy(variant)}</Badge>
        ) : null}
        <span className="flex-1" />
        {headerEnd}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          title="Reload preview"
          aria-label={`Reload ${variant.name} preview`}
          onClick={reload}
        >
          <RefreshCw />
        </Button>
        <Button asChild variant="ghost" size="icon" title="Open in a new tab">
          <a
            href={src}
            target="_blank"
            rel="noreferrer"
            aria-label={`Open ${variant.name} in a new tab`}
          >
            <ExternalLink />
          </a>
        </Button>
      </div>
      {!control && (variant.changes?.length ?? 0) > 0 && (
        <div className="shrink-0 border-border border-b px-3 py-1.5">
          <ChangeSummary variant={variant} />
        </div>
      )}
      <ScaledPreviewFrame
        src={src}
        width={width}
        title={`${variant.name} preview`}
        reloadKey={reloadKey}
        onFrame={onFrame}
        onLoad={onLoad}
        onReload={reload}
        overlay={overlay}
      />
    </section>
  );
}
