/*
 * Monthly or Yearly (PRD 125), above plans sold both ways: on the pricing
 * section's cards and a paywall's plans. Two radio options, so the arrow
 * keys move between them.
 */
import type { BillingInterval } from "@repo/contracts";
import { billingIntervals } from "@repo/contracts";
import { useId } from "react";
import "./period.css";

const names: Record<BillingInterval, string> = {
  month: "Monthly",
  year: "Yearly",
};

export function PeriodSwitch({
  value,
  onChange,
  className,
}: {
  value: BillingInterval;
  onChange: (value: BillingInterval) => void;
  className?: string;
}) {
  const name = useId();
  return (
    <fieldset
      className={className ? `site-period ${className}` : "site-period"}
    >
      <legend className="sr-only">Prices</legend>
      {billingIntervals.map((option) => (
        <label key={option}>
          <input
            type="radio"
            name={name}
            value={option}
            checked={value === option}
            onChange={() => onChange(option)}
          />
          {names[option]}
        </label>
      ))}
    </fieldset>
  );
}
