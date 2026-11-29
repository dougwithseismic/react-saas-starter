import { sampleDataCopy } from "@repo/contracts";
import { Badge } from "@repo/ui";

/**
 * Marks rows the demo seed wrote (PRD 56) wherever the admin panel shows
 * them, so made-up numbers never pass for real ones.
 */
export function SampleDataBadge({ className }: { className?: string }) {
  return (
    <Badge variant="outline" className={className}>
      {sampleDataCopy.badge}
    </Badge>
  );
}
