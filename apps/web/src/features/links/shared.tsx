/* What Admin → Links' screens share (PRD 148). */
import {
  formatPrice,
  isReadOnly,
  type MoneyTotals,
  type ShortLink,
} from "@repo/contracts";
import { Badge, Button, cn } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { sessionOptions } from "../auth/queries";

/** The demo viewer and other read-only accounts look but don't change. */
export function useReadOnly() {
  const session = useQuery(sessionOptions);
  return isReadOnly(session.data?.user.role);
}

/** Money in each currency: "£120.00 + $40.00", or a dash for none. */
export const moneyText = (totals: MoneyTotals) =>
  totals.length === 0
    ? "—"
    : totals.map((sum) => formatPrice(sum.amount, sum.currency)).join(" + ");

/** A link as people see it: "example.com/go/menu". */
export const shortText = (url: string) => url.replace(/^https?:\/\//, "");

/** What a link is called: its title, else its short address. */
export const linkName = (link: Pick<ShortLink, "title" | "key">) =>
  link.title || `/go/${link.key}`;

/** Broken, expired or archived, if it's any; nothing for a working link. */
export function LinkState({
  link,
  className,
}: {
  link: Pick<ShortLink, "health" | "expired" | "archived">;
  className?: string;
}) {
  if (link.health.state === "broken")
    return (
      <Badge
        variant="destructive"
        className={className}
        title={link.health.reason ?? undefined}
      >
        Broken
      </Badge>
    );
  if (link.expired)
    return (
      <Badge variant="warning" className={className}>
        Expired
      </Badge>
    );
  if (link.archived)
    return (
      <Badge variant="outline" className={className}>
        Archived
      </Badge>
    );
  return null;
}

/** A small button that copies text and says so. */
export function CopyIcon({
  text,
  label,
  className,
}: {
  text: string;
  label: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={copied ? "Copied" : label}
      title={copied ? "Copied" : label}
      className={cn("shrink-0", className)}
      onClick={(event) => {
        event.stopPropagation();
        void navigator.clipboard
          ?.writeText(text)
          .then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          })
          .catch(() => setCopied(false));
      }}
    >
      {copied ? <Check /> : <Copy />}
    </Button>
  );
}
