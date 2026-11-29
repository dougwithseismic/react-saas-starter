/*
 * The tools' controls, in the site's look (Tanker labels, the contact form's
 * fields, the blog's tabs): a slider paired with a number field, a segmented
 * choice and the copy-link button. Every control writes
 * straight to the URL, so the result follows each keystroke and drag.
 */
import { Check, Link2 } from "lucide-react";
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useId,
  useState,
} from "react";

type Range = { min: number; max: number; step: number };

/** Position 0..1 on a slider: linear, or logarithmic for ranges over decades. */
function toPosition(value: number, range: Range, log: boolean) {
  if (!log) return (value - range.min) / (range.max - range.min);
  return (
    (Math.log(value) - Math.log(range.min)) /
    (Math.log(range.max) - Math.log(range.min))
  );
}

/** The value at a slider position, snapped to a round number. */
function fromPosition(position: number, range: Range, log: boolean) {
  if (!log) {
    const raw = range.min + position * (range.max - range.min);
    return Math.round(raw / range.step) * range.step;
  }
  const raw = Math.exp(
    Math.log(range.min) +
      position * (Math.log(range.max) - Math.log(range.min)),
  );
  // Two significant figures reads as a choice, not a measurement: 1,200, 35,000.
  const magnitude = 10 ** Math.max(0, Math.floor(Math.log10(raw)) - 1);
  const snapped = Math.round(raw / magnitude) * magnitude;
  return Math.min(range.max, Math.max(range.min, snapped));
}

const clean = (value: number) => Number(value.toFixed(4));
const steps = 1000;

/**
 * A slider and a number field for one input. Typing keeps its own text until
 * it reads as a number in range, so clearing the field to retype doesn't snap
 * it to the minimum; leaving the field shows the value the URL holds.
 */
export function SliderField({
  label,
  value,
  onChange,
  range,
  log = false,
  prefix,
  suffix,
  hint,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  range: Range;
  log?: boolean;
  prefix?: string;
  suffix?: string;
  hint?: ReactNode;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const position = Math.min(1, Math.max(0, toPosition(value, range, log)));
  const decimals = String(range.step).split(".")[1]?.length ?? 0;
  const shown = value.toLocaleString("en-US", {
    maximumFractionDigits: Math.max(decimals, 2),
  });

  function type(text: string) {
    setDraft(text);
    const number = Number(text.replace(/[,\s]/g, ""));
    if (text.trim() !== "" && Number.isFinite(number))
      if (number >= range.min && number <= range.max) onChange(clean(number));
  }

  return (
    <div className="tools-field">
      <div className="flex items-baseline justify-between gap-4">
        <label htmlFor={`${id}-number`} className="t-h6 tools-label">
          {label}
        </label>
        <span className="tools-number">
          {prefix && <span aria-hidden>{prefix}</span>}
          <input
            id={`${id}-number`}
            inputMode="decimal"
            autoComplete="off"
            value={draft ?? shown}
            aria-describedby={hint ? `${id}-hint` : undefined}
            onChange={(event) => type(event.target.value)}
            onFocus={(event) => event.currentTarget.select()}
            onBlur={() => setDraft(null)}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
              if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
              event.preventDefault();
              const step = range.step * (event.shiftKey ? 10 : 1);
              const next = clean(
                value + (event.key === "ArrowUp" ? step : -step),
              );
              setDraft(null);
              onChange(Math.min(range.max, Math.max(range.min, next)));
            }}
            size={Math.max(2, (draft ?? shown).length)}
          />
          {suffix && <span aria-hidden>{suffix}</span>}
        </span>
      </div>
      <input
        type="range"
        aria-label={label}
        aria-valuetext={`${prefix ?? ""}${shown}${suffix ?? ""}`}
        className="tools-range"
        min={0}
        max={steps}
        step={1}
        value={Math.round(position * steps)}
        style={{ "--fill": `${position * 100}%` } as CSSProperties}
        onChange={(event) => {
          setDraft(null);
          onChange(
            clean(fromPosition(Number(event.target.value) / steps, range, log)),
          );
        }}
      />
      {hint && (
        <p id={`${id}-hint`} className="t-sm tools-hint">
          {hint}
        </p>
      )}
    </div>
  );
}

/** A small set of choices as one row of buttons. */
export function Segmented<T extends number | string>({
  label,
  value,
  options,
  onChange,
  format = String,
}: {
  label: string;
  value: T;
  options: readonly T[];
  onChange: (value: T) => void;
  format?: (value: T) => string;
}) {
  const id = useId();
  return (
    <div className="tools-field">
      <span id={id} className="t-h6 tools-label">
        {label}
      </span>
      <div role="radiogroup" aria-labelledby={id} className="tools-segmented">
        {options.map((option) => (
          // biome-ignore lint/a11y/useSemanticElements: a styled radio group
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={option === value}
            onClick={() => onChange(option)}
          >
            {format(option)}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Copies the address of the exact result, every input spelled out. */
export function CopyLink({ href }: { href: () => string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <button
      type="button"
      className="tools-copy"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(href());
          setCopied(true);
        } catch {
          window.prompt("Copy this link", href());
        }
      }}
    >
      {copied ? (
        <Check aria-hidden size={16} />
      ) : (
        <Link2 aria-hidden size={16} />
      )}
      <span aria-live="polite">{copied ? "Link copied" : "Copy link"}</span>
    </button>
  );
}

/** A number and its label, under the headline. */
export function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="tools-stat">
      <span className="t-h4 tabular-nums">{value}</span>
      <span className="t-sm tools-stat-label">{label}</span>
    </div>
  );
}
