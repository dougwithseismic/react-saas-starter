/*
 * What the license key screens share (PRD 150, part A): a key's status as a
 * badge, its activations and expiry in words, and a Copy button. Part B: a
 * plan's key ends with its subscription, so its expiry reads that way.
 */
import { type LicenseStatus, licenseStatusLabels } from "@repo/contracts";
import { Badge, Button, cn } from "@repo/ui";
import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export function LicenseStatusBadge({ status }: { status: LicenseStatus }) {
  return (
    <Badge
      variant={
        status === "active"
          ? "success"
          : status === "refunded"
            ? "destructive"
            : status === "disabled"
              ? "warning"
              : "outline"
      }
    >
      {licenseStatusLabels[status]}
    </Badge>
  );
}

/** "1 of 3 activations", or "2 activations" with no limit. */
export function activationsText(activations: {
  used: number;
  limit: number | null;
}) {
  const { used, limit } = activations;
  if (limit === null)
    return `${used} activation${used === 1 ? "" : "s"}, no limit`;
  return `${used} of ${limit} activation${limit === 1 ? "" : "s"}`;
}

export const licenseDay = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

/**
 * "Lasts forever", "Until 9 Dec 2027" or "Expired 9 Dec 2027". A plan's
 * key: "While the plan lasts", "Ends 9 Dec 2027" once its subscription is
 * set to cancel, or "Ended 9 Dec 2027".
 */
export function expiryText(expiresAt: string | null, plan = false) {
  if (!expiresAt) return plan ? "While the plan lasts" : "Lasts forever";
  const ahead = new Date(expiresAt).getTime() > Date.now();
  if (plan)
    return ahead
      ? `Ends ${licenseDay(expiresAt)}`
      : `Ended ${licenseDay(expiresAt)}`;
  return ahead
    ? `Until ${licenseDay(expiresAt)}`
    : `Expired ${licenseDay(expiresAt)}`;
}

/** A key, in a typeface where each character reads plainly. */
export function KeyText({
  value,
  className,
}: {
  value: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "break-all font-mono text-[12px] text-foreground tracking-[0.04em]",
        className,
      )}
    >
      {value}
    </span>
  );
}

/** Copies a key; it says Copied for a moment. */
export function CopyKey({
  value,
  label = "Copy key",
  className,
}: {
  value: string;
  label?: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <Button
      type="button"
      size="sm"
      variant="secondary"
      className={cn("shrink-0", className)}
      aria-label={copied ? "Copied" : label}
      onClick={(event) => {
        event.stopPropagation();
        void navigator.clipboard
          ?.writeText(value)
          .then(() => {
            setCopied(true);
            window.clearTimeout(timer.current);
            timer.current = window.setTimeout(() => setCopied(false), 1500);
          })
          .catch(() => setCopied(false));
      }}
    >
      {copied ? <Check /> : <Copy />}
      {copied ? "Copied" : "Copy"}
    </Button>
  );
}
