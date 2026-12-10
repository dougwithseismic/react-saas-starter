/* What Admin → Links' screens share (PRD 148). */
import {
  affiliateLinkPrefix,
  goPrefix,
  linkPinProblemText,
  type ShortLink,
} from "@repo/contracts";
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

/**
 * The short domain a link's address is on; null for /go/ (or an
 * affiliate's /r/, part C2) on the site.
 */
export function shortDomainOf(url: string) {
  const address = new URL(url);
  return /^\/(go|r)\//.test(address.pathname) ? null : address.host;
}

type Named = Pick<ShortLink, "title" | "key"> & {
  affiliate?: ShortLink["affiliate"];
};

/** A link's address on the site: /go/<key>, or /r/<key> for an affiliate's. */
export const linkPath = (link: Named) =>
  `${link.affiliate ? affiliateLinkPrefix : goPrefix}${link.key}`;

/**
 * What a link is called: its title, else (an affiliate's, part C2) whose it
 * is, else its short address.
 */
export const linkName = (link: Named) =>
  link.title || link.affiliate?.name || linkPath(link);

/** An affiliate's link (part C2): whose it is, as rows and pages say it. */
export function AffiliateBadge({
  link,
  className,
}: {
  link: Named;
  className?: string;
}) {
  if (!link.affiliate) return null;
  return (
    <Badge
      variant="tint"
      className={className}
      title={`${link.affiliate.main ? "The main link" : "A named link"} of ${link.affiliate.name}, an affiliate`}
    >
      Affiliate
    </Badge>
  );
}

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
