/*
 * The member's membership on their home (PRD 101, part A), read from
 * billing: their plan, what it opens, when it renews or ends. Manage
 * billing opens Stripe's portal through billing's own route; Cancel takes
 * two steps (a confirmation here, then Stripe's own cancel page) and goes
 * through billing too. Stripe's webhook writes what changes; this page
 * never does. Upgrades use the site's paywall checkout, which bills the
 * workspace the card names (the server picks both by the same rule).
 */
import {
  billingRedirectSchema,
  type MemberMembership,
  type PaidPlanId,
  plans,
} from "@repo/contracts";
import { useMutation } from "@tanstack/react-query";
import { CreditCard, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { post } from "../../lib/api";
import { formatDay } from "../answers/format";
import { billingPath } from "../billing/queries";
import { useSite } from "../site/kit/editable";
import { defineBlock } from "../site/kit/ui";
import { startPaywallCheckout } from "../site/paywall/actions";
import { MembersSection, useMembersHome } from "./shared";

const failed = (error: unknown) =>
  error instanceof Error ? error.message : "That didn't work. Try again.";

function Renewal({ membership }: { membership: MemberMembership }) {
  if (membership.endsAt)
    return <>Ends {formatDay(membership.endsAt)}. It won't renew.</>;
  if (membership.status === "trialing" && membership.trialEndsAt)
    return <>Free trial until {formatDay(membership.trialEndsAt)}.</>;
  if (membership.renewsAt) return <>Renews {formatDay(membership.renewsAt)}.</>;
  return null;
}

/**
 * When it renews or ends, and a prepaid term a store bundle gave (PRD 93,
 * part D2), which just ends.
 */
function When({ membership }: { membership: MemberMembership }) {
  const prepaid = membership.prepaid;
  if (!prepaid) return <Renewal membership={membership} />;
  return (
    <>
      {membership.status && (
        <>
          <Renewal membership={membership} />{" "}
        </>
      )}
      {plans[prepaid.plan].name} prepaid until {formatDay(prepaid.endsAt)}, from
      a bundle. It won't renew.
    </>
  );
}

function Membership({
  membership,
  path,
  sample,
}: {
  membership: MemberMembership;
  path: string;
  sample: boolean;
}) {
  const { language } = useSite();
  const [confirming, setConfirming] = useState(false);
  const portal = useMutation({
    mutationFn: (flow: "manage" | "cancel") =>
      post(
        `${billingPath(membership.organization.id)}/portal`,
        billingRedirectSchema,
        { returnPath: path, flow },
      ),
    onSuccess: ({ url }) => window.location.assign(url),
  });
  const upgrade = useMutation({
    mutationFn: (plan: PaidPlanId) =>
      startPaywallCheckout({ paywall: null }, plan, language ?? null),
  });
  const plan = plans[membership.plan];
  const busy =
    portal.isPending || portal.isSuccess || upgrade.isPending || sample;
  const error = portal.error ?? upgrade.error;
  return (
    <div className="mh-card mh-membership">
      <div className="mh-membership-head">
        <span className="mh-row-icon" aria-hidden="true">
          <CreditCard size={20} />
        </span>
        <div className="mh-row-main">
          <p className="t-h5 mh-row-title">{plan.name} plan</p>
          <p className="t-sm co-muted">
            <When membership={membership} />{" "}
            <span className="mh-org">{membership.organization.name}</span>
          </p>
        </div>
      </div>
      {membership.paymentFailed && (
        <p className="mh-alert" role="alert">
          <TriangleAlert size={16} aria-hidden="true" />
          Your last payment didn't go through. Update your card in Manage
          billing to keep your membership.
        </p>
      )}
      {membership.includes.length > 0 && (
        <div className="mh-includes">
          <p className="t-sm co-muted">Your plan includes</p>
          <ul className="mh-tags">
            {membership.includes.map((title) => (
              <li key={title} className="co-chip">
                {title}
              </li>
            ))}
          </ul>
        </div>
      )}
      {membership.canManage ? (
        <>
          <div className="mh-actions">
            {membership.manage && (
              <button
                type="button"
                className="site-btn mh-btn"
                data-variant="dark"
                disabled={busy}
                onClick={() => portal.mutate("manage")}
              >
                Manage billing
              </button>
            )}
            {membership.upgrades.map((id) => (
              <button
                key={id}
                type="button"
                className="site-btn mh-btn"
                disabled={busy}
                onClick={() => upgrade.mutate(id)}
              >
                Get {plans[id].name} · {plans[id].price}
              </button>
            ))}
          </div>
          {membership.cancel && !confirming && (
            <button
              type="button"
              className="mh-text-btn"
              disabled={busy && !sample}
              onClick={() => setConfirming(true)}
            >
              Cancel membership
            </button>
          )}
          {membership.cancel && confirming && (
            <section className="mh-confirm" aria-label="Cancel membership">
              <p className="t-body">
                {membership.renewsAt
                  ? `You keep everything until ${formatDay(membership.renewsAt)}, then the membership ends.`
                  : "The membership ends at the end of the period you've paid for."}{" "}
                You'll confirm in the billing portal next.
              </p>
              <div className="mh-actions">
                <button
                  type="button"
                  className="site-btn mh-btn"
                  data-variant="outline-dark"
                  onClick={() => setConfirming(false)}
                >
                  Keep it
                </button>
                <button
                  type="button"
                  className="site-btn mh-btn"
                  data-variant="dark"
                  disabled={busy}
                  onClick={() => portal.mutate("cancel")}
                >
                  Continue to cancel
                </button>
              </div>
            </section>
          )}
        </>
      ) : (
        <p className="t-sm co-muted">
          Only an owner or admin of {membership.organization.name} can change or
          cancel this membership.
        </p>
      )}
      {error && (
        <p className="mh-alert" role="alert">
          {failed(error)}
        </p>
      )}
    </div>
  );
}

function MembersMembershipView(_: { heading?: string }) {
  const shown = useMembersHome();
  const membership = shown.home?.membership;
  if (!shown.home || !membership) return null;
  return (
    <MembersSection label="heading">
      <Membership
        membership={membership}
        path={shown.home.path}
        sample={shown.editing}
      />
    </MembersSection>
  );
}

export const MembersMembership = defineBlock(MembersMembershipView, {
  label: "Your membership",
  fields: [{ type: "text", key: "heading", label: "Heading" }],
});
