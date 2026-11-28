import { cn } from "@repo/ui";
import { Check, X } from "lucide-react";
import type { ReactNode } from "react";

/** A chapter of the design system, with an anchor the side nav links to. */
export function Section({
  id,
  index,
  title,
  description,
  children,
}: {
  id: string;
  index: number;
  title: string;
  description: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="grid scroll-mt-20 gap-6"
    >
      <header className="grid gap-2 border-(--fr-card-border) border-t pt-10">
        <span className="font-mono text-(--fr-text-muted) text-[11px]">
          {String(index).padStart(2, "0")}
        </span>
        <h2
          id={`${id}-title`}
          className="font-[600] text-[22px] text-foreground tracking-[-0.015em]"
        >
          {title}
        </h2>
        <p className="max-w-160 text-[13px] text-muted-foreground leading-[1.6]">
          {description}
        </p>
      </header>
      {children}
    </section>
  );
}

/**
 * One specimen: the live component on a quiet stage, its name underneath and
 * a line on when to use it.
 */
export function Demo({
  name,
  children,
  hint,
  className,
  stageClassName,
  span = 1,
}: {
  name: string;
  children: ReactNode;
  hint?: ReactNode;
  className?: string;
  stageClassName?: string;
  span?: 1 | 2 | 3;
}) {
  return (
    <figure
      className={cn(
        "m-0 grid min-w-0 content-start overflow-hidden rounded-xl border border-(--fr-card-border) bg-card shadow-card",
        span === 2 && "lg:col-span-2",
        span === 3 && "lg:col-span-3",
        className,
      )}
    >
      <div
        className={cn(
          "relative flex min-h-36 flex-wrap items-center justify-center gap-3 p-4 sm:p-6",
          "bg-[radial-gradient(circle_at_1px_1px,var(--fr-card-border)_1px,transparent_0)] bg-size-[16px_16px]",
          stageClassName,
        )}
      >
        {children}
      </div>
      <figcaption className="grid gap-0.5 border-(--fr-card-border) border-t px-4 py-3">
        <code className="font-mono text-[11px] text-foreground">{name}</code>
        {hint && (
          <span className="text-muted-foreground leading-[1.5]">{hint}</span>
        )}
      </figcaption>
    </figure>
  );
}

export function DemoGrid({
  children,
  columns = 3,
}: {
  children: ReactNode;
  columns?: 2 | 3;
}) {
  return (
    <div
      className={cn(
        "grid gap-4",
        columns === 3 ? "md:grid-cols-2 lg:grid-cols-3" : "md:grid-cols-2",
      )}
    >
      {children}
    </div>
  );
}

/** Conversion and usability guidance next to the components it's about. */
export function Guidance({ dos, donts }: { dos: string[]; donts: string[] }) {
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <div className="grid content-start gap-2 rounded-xl border border-success/25 bg-success-dimmed p-4">
        <p className="font-[600] text-[11px] text-success uppercase tracking-[0.06em]">
          Do
        </p>
        <ul className="grid gap-1.5">
          {dos.map((item) => (
            <li key={item} className="flex gap-2 text-foreground leading-[1.5]">
              <Check
                className="mt-0.5 size-3.5 shrink-0 text-success"
                strokeWidth={2.5}
              />
              {item}
            </li>
          ))}
        </ul>
      </div>
      <div className="grid content-start gap-2 rounded-xl border border-destructive/25 bg-destructive-dimmed p-4">
        <p className="font-[600] text-[11px] text-destructive uppercase tracking-[0.06em]">
          Don't
        </p>
        <ul className="grid gap-1.5">
          {donts.map((item) => (
            <li key={item} className="flex gap-2 text-foreground leading-[1.5]">
              <X
                className="mt-0.5 size-3.5 shrink-0 text-destructive"
                strokeWidth={2.5}
              />
              {item}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
