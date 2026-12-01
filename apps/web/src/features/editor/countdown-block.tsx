/*
 * The Countdown block in the editors (PRD 95): its settings (the time it
 * counts down to, picked on the site's clock, how it looks and what it does
 * once it's over) and what the Insert tab adds: one counting to a week from
 * now at 17:00, so it never starts at a time that's gone. Editor-only, so
 * the site never downloads it; the block is site/blocks/countdown.tsx.
 */
import { ROOT_NODE, useEditor, useNode } from "@craftjs/core";
import {
  type BlockSpec,
  type CountdownEnding,
  type CountdownProps,
  type CountdownStyle,
  countdownBlockName,
  countdownDefaults,
  countdownEndingLabels,
  countdownEndings,
  countdownStart,
  countdownStyleLabels,
  countdownStyles,
  countdownTarget,
  siteTimeLabel,
  zonedPickerMoment,
  zonedPickerValue,
} from "@repo/contracts";
import { Input, PanelSection, PropertyRow } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useId } from "react";
import { queryClient } from "../../lib/query-client";
import { siteSettingsOptions } from "../admin/queries";
import { Countdown } from "../site/blocks/countdown";
import { Note } from "./effects-panel";
import { Choice, Pick, TextField } from "./overlay-fields";

/** The site's time zone, as far as the editor knows it yet. */
function knownSiteZone() {
  return (
    queryClient.getQueryData(siteSettingsOptions.queryKey)?.timeZone ?? "UTC"
  );
}

/** A new Countdown, as Insert adds it: a week from now at 17:00. */
export const countdownSpec = (): BlockSpec => {
  const zone = knownSiteZone();
  return {
    block: countdownBlockName,
    props: { ...countdownDefaults, at: countdownStart(Date.now(), zone), zone },
  };
};

/** Whether the canvas is an overlay a countdown can stop showing. */
function useInOverlay() {
  return useEditor((state) => {
    const overlay = state.nodes[ROOT_NODE]?.data.props.overlay as
      | { kind?: string }
      | null
      | undefined;
    return { inOverlay: !!overlay && overlay.kind !== "paywall" };
  }).inOverlay;
}

function CountdownSettings() {
  const id = useId();
  const {
    actions: { setProp },
    props,
  } = useNode((node) => ({
    props: {
      ...countdownDefaults,
      ...(node.data.props as Partial<CountdownProps>),
    },
  }));
  const zone =
    useQuery(siteSettingsOptions).data?.timeZone ?? props.zone ?? "UTC";
  const inOverlay = useInOverlay();
  const set = (change: Partial<CountdownProps>) =>
    setProp((current: Record<string, unknown>) =>
      Object.assign(current, change),
    );
  const target = countdownTarget(props);
  // Shown on the site's clock, whichever zone it was set in.
  const shown = target === null ? "" : zonedPickerValue(new Date(target), zone);
  const endings = countdownEndings.filter(
    (ending) => ending !== "overlay" || inOverlay || props.ending === ending,
  );
  return (
    <PanelSection title="Countdown">
      <div className="grid gap-0.5 pb-2">
        <PropertyRow label="Counts to" htmlFor={id}>
          <Input
            id={id}
            type="datetime-local"
            value={shown}
            className="min-w-0 flex-1 tabular-nums"
            onChange={(event) => {
              const value = event.target.value;
              if (!value) return set({ at: "", zone });
              if (zonedPickerMoment(value, zone)) set({ at: value, zone });
            }}
          />
        </PropertyRow>
        <Note>
          {target === null
            ? `Pick a date and time, in the site's time zone (${zone}).`
            : `${siteTimeLabel(new Date(target).toISOString(), zone)}, in the site's time zone. Change it in Site settings → General.`}
        </Note>
        <Choice<CountdownStyle>
          label="Style"
          value={props.style}
          options={countdownStyles.map((style) => [
            style,
            countdownStyleLabels[style],
          ])}
          onChange={(style) => set({ style })}
        />
        <Choice<"left" | "center">
          label="Align"
          value={props.align}
          options={[
            ["left", "Left"],
            ["center", "Centre"],
          ]}
          onChange={(align) => set({ align })}
        />
        <Pick<CountdownEnding>
          label="When it ends"
          value={props.ending}
          options={endings.map((ending) => [
            ending,
            countdownEndingLabels[ending],
          ])}
          onChange={(ending) => set({ ending })}
        />
        {props.ending === "text" && (
          <TextField
            label="It then says"
            value={props.endedText}
            placeholder={countdownDefaults.endedText}
            onCommit={(endedText) =>
              set({ endedText: endedText || countdownDefaults.endedText })
            }
          />
        )}
        {props.ending === "overlay" && (
          <Note>
            Once the time has passed, the overlay stops showing, and one that's
            open closes.
          </Note>
        )}
      </div>
    </PanelSection>
  );
}

// Its settings, attached here so the site never downloads them.
Countdown.craft = {
  ...Countdown.craft,
  related: { ...Countdown.craft?.related, settings: CountdownSettings },
};
