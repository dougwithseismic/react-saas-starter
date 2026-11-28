/*
 * How many visitors a test needs before it can call a winner, from the
 * page's conversion rate today and the smallest lift worth finding: a
 * two-sided test at 95% confidence with 80% power. With visitors a day it
 * says how long that takes. It only informs; nothing is saved.
 */
import { sampleSizePerVariant } from "@repo/contracts";
import { Input } from "@repo/ui";
import { useState } from "react";

const count = new Intl.NumberFormat("en-GB");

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
  const days = perDay && perDay > 0 ? Math.ceil(total / perDay) : null;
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

export function SampleSizeEstimate({ variants = 2 }: { variants?: number }) {
  const [rate, setRate] = useState("3");
  const [lift, setLift] = useState("20");
  const [perDay, setPerDay] = useState("");
  const day = Number(perDay);
  return (
    <div className="grid gap-2.5">
      <span className="text-foreground">How long it takes</span>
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
        {estimateText(
          Number(rate),
          Number(lift),
          variants,
          perDay && Number.isFinite(day) ? day : null,
        )}
      </output>
    </div>
  );
}
