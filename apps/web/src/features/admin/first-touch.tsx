/*
 * Where an account or organisation first came from (PRD 38): the page a
 * visitor landed on, the site that sent them and the campaign tags, kept
 * from their first visit and copied at sign-up and at the first payment.
 */
import type { FirstTouch } from "@repo/contracts";
import { PanelSection } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { firstTouchOptions } from "../analytics/queries";
import { formatDate } from "../billing/copy";
import { Fact } from "./list";

/** "newsletter / email · launch": source and medium, then the campaign. */
export function campaignLine(utm: FirstTouch["utm"]) {
  const channel = [utm.utm_source, utm.utm_medium].filter(Boolean).join(" / ");
  return [channel, utm.utm_campaign].filter(Boolean).join(" · ") || null;
}

export function FirstTouchSection({
  subject,
}: {
  subject: { userId: string } | { organizationId: string };
}) {
  const query = useQuery(firstTouchOptions(subject));
  if (query.isPending || query.isError) return null;
  const touch = query.data.firstTouch;
  const campaign = touch && campaignLine(touch.utm);
  return (
    <PanelSection title="First touch">
      {touch ? (
        <>
          <Fact label="Landed on">
            <span className="font-mono text-[11px]" title={touch.landingPath}>
              {touch.landingPath}
            </span>
          </Fact>
          <Fact label="From">{touch.referrer ?? "Direct or unknown"}</Fact>
          {campaign && (
            <Fact label="Campaign">
              <span title={campaign}>{campaign}</span>
            </Fact>
          )}
          <Fact label="First visit">{formatDate(touch.firstSeenAt)}</Fact>
          {"organizationId" in subject && touch.paidAt && (
            <Fact label="First paid">{formatDate(touch.paidAt)}</Fact>
          )}
        </>
      ) : (
        <p className="pl-2.5 text-muted-foreground leading-[1.6]">
          No first visit on record. It's kept for{" "}
          {"organizationId" in subject
            ? "organisations whose first payment came"
            : "accounts made"}{" "}
          from a browser the site had seen.
        </p>
      )}
    </PanelSection>
  );
}
