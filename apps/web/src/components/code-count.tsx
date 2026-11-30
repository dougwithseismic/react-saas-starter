import { siteCodeLimits } from "@repo/contracts";
import { cn } from "@repo/ui";

const count = (value: number) => value.toLocaleString("en-GB");

/**
 * How much of its limit a code box uses, amber near the end: the site's
 * and a page's custom code, and an HTML embed's.
 */
export function CodeCount({
  value,
  max = siteCodeLimits.code,
  className,
}: {
  value: string;
  max?: number;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "tabular-nums",
        value.length > max * 0.9 ? "text-warning" : "text-(--fr-text-muted)",
        className,
      )}
    >
      {count(value.length)} / {count(max)}
    </span>
  );
}
