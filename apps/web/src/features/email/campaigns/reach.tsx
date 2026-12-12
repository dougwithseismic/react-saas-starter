/*
 * Who a campaign goes to (PRD 145, part C): the segment of people it's
 * sent to, and its reach before it goes: how many, the first few by
 * address, and how many in the segment it leaves out and why. Only
 * confirmed newsletter subscribers get it: the people who agreed to
 * marketing email.
 */
import { leftOutReasonLabels } from "@repo/contracts";
import {
  Field,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useId } from "react";
import { segmentListOptions } from "../../automations/queries";
import { count, people, useSettled } from "../../newsletter/admin/shared";
import { campaignReachOptions } from "./queries";

const noSegment = "__none__";

/** The segment picker; a campaign needs one before it's sent. */
export function CampaignSegmentField({
  value,
  onChange,
  error,
  disabled,
}: {
  value: string | null;
  onChange: (segmentId: string | null) => void;
  error?: string | null;
  disabled?: boolean;
}) {
  const id = useId();
  const saved = useQuery(segmentListOptions);
  const segments = saved.data?.segments ?? [];
  const missingSaved = Boolean(
    value && saved.isSuccess && !segments.some((each) => each.id === value),
  );
  return (
    <Field
      label="Segment"
      htmlFor={id}
      error={error}
      hint={
        <>
          Its rules (plan, tags, purchases, what they did) are read when it
          sends.{" "}
          <Link
            to="/admin/automations/segments"
            className="underline underline-offset-2"
          >
            {segments.length ? "Edit segments" : "Make a segment"}
          </Link>
        </>
      }
    >
      <Select
        value={value ?? noSegment}
        disabled={disabled}
        onValueChange={(next) => onChange(next === noSegment ? null : next)}
      >
        <SelectTrigger
          id={id}
          className="w-full min-w-0"
          aria-invalid={!!error || undefined}
        >
          <SelectValue placeholder="Pick a segment" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={noSegment}>Pick a segment</SelectItem>
          {segments.map((each) => (
            <SelectItem key={each.id} value={each.id}>
              {each.name}
            </SelectItem>
          ))}
          {missingSaved && value && (
            <SelectItem value={value}>A segment that's gone</SelectItem>
          )}
        </SelectContent>
      </Select>
    </Field>
  );
}

/**
 * Its reach now: the saved segment's (`segmentId` left out), or
 * `segmentId` while one is being picked (counted once the pick settles);
 * null is no segment picked.
 */
export function CampaignReach({
  campaignId,
  segmentId,
}: {
  campaignId: string;
  segmentId?: string | null;
}) {
  const settled = useSettled(segmentId, 250);
  const cleared = segmentId === null || settled === null;
  const reach = useQuery({
    ...campaignReachOptions(campaignId, settled),
    enabled: !cleared,
  });
  const box = "grid gap-1.5 rounded-md bg-(--fr-input) px-3 py-2.5";
  if (cleared || (reach.data && !reach.data.segment))
    return (
      <div className={box} aria-live="polite">
        <span className="text-muted-foreground">
          Pick a segment to see who it goes to.
        </span>
      </div>
    );
  if (reach.isError)
    return (
      <div className={box} aria-live="polite">
        <span className="text-destructive">{reach.error.message}</span>
      </div>
    );
  if (!reach.data)
    return (
      <div className={box} aria-live="polite">
        <span className="text-muted-foreground">Counting…</span>
      </div>
    );
  const { segment, total, sample, leftOut } = reach.data;
  if (!segment) return null;
  const out = leftOut.reduce((sum, each) => sum + each.count, 0);
  return (
    <section
      className={box}
      aria-live="polite"
      aria-label="Who it goes to"
      data-campaign-reach
    >
      <span className="font-[650] text-[15px] text-foreground">
        Goes to {people(total)}
      </span>
      <span className="text-muted-foreground leading-[1.5]">
        The confirmed newsletter subscribers in “{segment.name}”: the people in
        it who agreed to marketing email.
      </span>
      {sample.length > 0 && (
        <ul aria-label="Some of them" className="grid gap-0.5">
          {sample.map((each, index) => (
            // Masked for a read-only account, two addresses can read alike.
            // biome-ignore lint/suspicious/noArrayIndexKey: a fixed, sorted list
            <li key={index} className="truncate text-foreground">
              {each.name ? `${each.name} · ` : ""}
              <span className="text-muted-foreground">{each.email}</span>
            </li>
          ))}
          {total > sample.length && (
            <li className="text-muted-foreground">
              and {count(total - sample.length)} more
            </li>
          )}
        </ul>
      )}
      {out > 0 && (
        <div className="grid gap-0.5 border-border border-t pt-1.5">
          <span className="font-[550] text-foreground">
            {count(out)} in the segment left out
          </span>
          <ul aria-label="Left out" className="grid gap-0.5">
            {leftOut.map((each) => (
              <li key={each.reason} className="text-muted-foreground">
                <span className="text-foreground">{count(each.count)}</span>{" "}
                {leftOutReasonLabels[each.reason]}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
