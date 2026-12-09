/* What Admin → Links' screens share (PRD 148). */
import { linkPinProblemText, type ShortLink } from "@repo/contracts";
import { Badge, Button, cn } from "@repo/ui";
import { Check, Copy } from "lucide-react";
import { useState } from "react";

// The demo viewer and other read-only accounts look but don't change; money
// in each currency reads "£120.00 + $40.00", or a dash for none.
export { money as moneyText } from "../newsletter/admin/shared";
export { useReadOnly } from "../store/admin/shared";

/** A link as people see it: "example.com/go/menu". */
export const shortText = (url: string) => url.replace(/^https?:\/\//, "");

/**
 * What goes before a key in the editors: the short domain once it's live
 * (part C), else /go/. A long domain is cut so the key keeps its room.
 */
export function keyPrefix(shortDomain?: string | null) {
  if (!shortDomain) return "/go/";
  return shortDomain.length > 24
    ? `…${shortDomain.slice(-23)}/`
    : `${shortDomain}/`;
}

/** The short domain a link's address is on; null for /go/ on the site. */
export function shortDomainOf(url: string) {
  const address = new URL(url);
  return address.pathname.startsWith("/go/") ? null : address.host;
}

/** What a link is called: its title, else its short address. */
export const linkName = (link: Pick<ShortLink, "title" | "key">) =>
  link.title || `/go/${link.key}`;

/**
 * Broken, expired, opening its page as published (a variant pin whose test
 * ended, PRD 149) or archived, if it's any; nothing for a working link.
 */
export function LinkState({
  link,
  className,
}: {
  link: Pick<ShortLink, "health" | "expired" | "archived" | "pinProblem">;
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
  if (link.pinProblem)
    return (
      <Badge
        variant="warning"
        className={className}
        title={linkPinProblemText[link.pinProblem]}
      >
        Variant ended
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
