/*
 * How many visitors a test needs before it can call a winner, from the
 * page's conversion rate today and the smallest lift worth finding: a
 * two-sided test at 95% confidence with 80% power. With visitors a day it
 * says how long that takes. It only informs; nothing is saved.
 */
import { sampleSizePerVariant } from "@repo/contracts";
import { Input } from "@repo/ui";
import { type ReactNode, useEffect, useState } from "react";

const count = new Intl.NumberFormat("en-GB");

/** Days until every variant has its sample, or null without a daily rate. */
export function estimateDays(
  ratePercent: number,
  liftPercent: number,
  variants: number,
  perDay: number | null,
) {
  const perVariant = sampleSizePerVariant(ratePercent / 100, liftPercent / 100);
  if (perVariant === null || !perDay || perDay <= 0) return null;
  return Math.ceil((perVariant * variants) / perDay);
}

export function estimateText(
  ratePercent: number,
  liftPercent: number,
  variants: number,
  perDay: number | null,
) {
  const perVariant = sampleSizePerVariant(ratePercent / 100, liftPercent / 100);
  if (perVariant === null)
    return "Enter a rate above 0% and a lift that keeps it under 100%.";
  const total = perVariant * variants;
  const days = estimateDays(ratePercent, liftPercent, variants, perDay);
  return `About ${count.format(perVariant)} visitors per variant, ${count.format(total)} in all.${
    days === null
      ? ""
      : ` At ${count.format(perDay ?? 0)} a day, that's about ${count.format(days)} ${days === 1 ? "day" : "days"}.`
  }`;
}

function NumberInput({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: the control is a child
    <label className="grid gap-1.5">
      <span className="text-muted-foreground">{label}</span>
      <Input
        inputMode="decimal"
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

/** A measured starting point: the rate as a fraction and visitors a day. */
export type Baseline = { rate: number; perDay: number };

const asField = (value: number, digits: number) =>
  String(Number(value.toFixed(digits)));

export function SampleSizeEstimate({
  variants = 2,
  baseline,
  children,
  onDays,
}: {
  variants?: number;
  /** Told how many days the sample takes, so a stop can be suggested. */
  onDays?: (days: number | null) => void;
  /** Fills the rate and visitors a day until they're edited. */
  baseline?: Baseline | null;
  /** Said under the heading, such as where the baseline came from. */
  children?: ReactNode;
}) {
  const [editedRate, setRate] = useState<string | null>(null);
  const [lift, setLift] = useState("20");
  const [editedPerDay, setPerDay] = useState<string | null>(null);
  const rate = editedRate ?? (baseline ? asField(baseline.rate * 100, 2) : "3");
  const perDay = editedPerDay ?? (baseline ? asField(baseline.perDay, 0) : "");
  const day = Number(perDay);
  const daily = perDay && Number.isFinite(day) ? day : null;
  const days = estimateDays(Number(rate), Number(lift), variants, daily);
  useEffect(() => onDays?.(days), [days, onDays]);
  return (
    <div className="grid gap-2.5">
      <span className="text-foreground">How long it takes</span>
      {children}
      <div className="grid grid-cols-3 gap-2">
        <NumberInput label="Converts now %" value={rate} onChange={setRate} />
        <NumberInput label="Smallest lift %" value={lift} onChange={setLift} />
        <NumberInput
          label="Visitors a day"
          value={perDay}
          placeholder="Optional"
          onChange={setPerDay}
        />
      </div>
      <output
        aria-live="polite"
        className="text-muted-foreground leading-[1.6]"
      >
        {estimateText(Number(rate), Number(lift), variants, daily)}
      </output>
    </div>
  );
}
