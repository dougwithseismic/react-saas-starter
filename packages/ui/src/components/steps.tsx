import { Check, ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../lib/utils";
import { ProgressRing } from "./feedback";

/**
 * Where someone is in a short flow. Showing the end in sight is what keeps
 * people going; keep flows to three to five steps.
 */
export function Steps({
  steps,
  current,
  className,
}: {
  steps: string[];
  /** Zero-based index of the step in progress. */
  current: number;
  className?: string;
}) {
  return (
    <ol
      data-slot="steps"
      className={cn("flex items-center gap-2", className)}
      aria-label={`Step ${current + 1} of ${steps.length}`}
    >
      {steps.map((step, index) => {
        const state =
          index < current ? "done" : index === current ? "current" : "next";
        return (
          <li
            key={step}
            className="flex min-w-0 items-center gap-2"
            aria-current={state === "current" ? "step" : undefined}
          >
            <span
              className={cn(
                "flex size-5 shrink-0 items-center justify-center rounded-full font-[600] text-[10px] transition-colors duration-(--duration-base)",
                state === "done" && "bg-tint text-white",
                state === "current" &&
                  "bg-tint-dimmed text-tint ring-1 ring-tint",
                state === "next" && "bg-(--fr-input) text-(--fr-text-muted)",
              )}
            >
              {state === "done" ? (
                <Check className="size-3" strokeWidth={3} />
              ) : (
                index + 1
              )}
            </span>
            <span
              className={cn(
                "hidden truncate sm:inline",
                state === "next" ? "text-(--fr-text-muted)" : "text-foreground",
              )}
            >
              {step}
            </span>
            {index < steps.length - 1 && (
              <span
                aria-hidden
                className={cn(
                  "h-px w-6 shrink-0 sm:w-10",
                  index < current ? "bg-tint" : "bg-border",
                )}
              />
            )}
          </li>
        );
      })}
    </ol>
  );
}

export type ChecklistItem = {
  id: string;
  title: ReactNode;
  description?: ReactNode;
  done: boolean;
  action?: ReactNode;
  onSelect?: () => void;
};

/**
 * A getting-started list. Items done count towards the ring, so the first
 * tick (an account made) is already there when people arrive.
 */
export function Checklist({
  title,
  description,
  items,
  action,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  items: ChecklistItem[];
  action?: ReactNode;
  className?: string;
}) {
  const done = items.filter((item) => item.done).length;
  const next = items.find((item) => !item.done)?.id;
  return (
    <section
      data-slot="checklist"
      className={cn(
        "overflow-hidden rounded-xl border border-(--fr-card-border) bg-card shadow-card",
        className,
      )}
    >
      <header className="flex items-center gap-3 px-4 pt-4 pb-3">
        <ProgressRing
          value={(done / Math.max(1, items.length)) * 100}
          label={`${done} of ${items.length} done`}
        >
          {done}/{items.length}
        </ProgressRing>
        <div className="grid min-w-0 flex-1 gap-0.5">
          <h2 className="font-[550] text-[13px] text-foreground">{title}</h2>
          {description && (
            <p className="text-muted-foreground leading-[1.5]">{description}</p>
          )}
        </div>
        {action}
      </header>
      <ul className="grid px-2 pb-2">
        {items.map((item) => {
          const isNext = item.id === next;
          const body = (
            <>
              <span
                className={cn(
                  "mt-px flex size-4.5 shrink-0 items-center justify-center rounded-full transition-colors duration-(--duration-base)",
                  item.done
                    ? "bg-success text-white"
                    : isNext
                      ? "ring-[1.5px] ring-tint"
                      : "ring-[1.5px] ring-(--fr-text-muted)/40",
                )}
              >
                {item.done && <Check className="size-2.5" strokeWidth={3.5} />}
              </span>
              <span className="grid min-w-0 flex-1 gap-0.5 text-left">
                <span
                  className={cn(
                    "font-[550]",
                    item.done
                      ? "text-(--fr-text-muted) line-through decoration-(--fr-text-muted)/50"
                      : "text-foreground",
                  )}
                >
                  {item.title}
                </span>
                {item.description && !item.done && (
                  <span className="text-muted-foreground leading-[1.5]">
                    {item.description}
                  </span>
                )}
              </span>
              {item.action ??
                (!item.done && item.onSelect && (
                  <ChevronRight className="mt-0.5 size-3.5 shrink-0 text-(--fr-text-muted) transition-transform group-hover:translate-x-0.5" />
                ))}
            </>
          );
          return (
            <li key={item.id}>
              {item.onSelect && !item.done ? (
                <button
                  type="button"
                  onClick={item.onSelect}
                  className={cn(
                    "group flex w-full items-start gap-3 rounded-lg px-2 py-2.5 outline-none hover:bg-button focus-visible:ring-2 focus-visible:ring-ring",
                    isNext && "bg-tint-dimmed/60",
                  )}
                >
                  {body}
                </button>
              ) : (
                <div className="flex items-start gap-3 px-2 py-2.5">{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
