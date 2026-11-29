import { stripeActorId } from "@repo/contracts";
import type { BillingHooks } from "../billing/hooks.js";
import type { Audit } from "./service.js";

/**
 * Records plan and seat changes in the organisation's log (PRD 68), once the
 * webhook's transaction commits. Stripe made the change, so Stripe is the
 * actor; the person who chose it did so in Stripe's checkout or portal.
 */
export function auditBillingHooks(audit: Audit): BillingHooks {
  return {
    planChanged: [
      async ({ eventId, organizationId, from, to }, _tx, { afterCommit }) =>
        afterCommit(
          () =>
            void (async () => {
              const organization = await audit
                .snapshot("organization", organizationId)
                .catch(() => null);
              await audit.record({
                actorId: stripeActorId,
                actorEmail: "Stripe",
                ...(from.plan === to.plan
                  ? {
                      action: "organization.seats_changed",
                      details: { from: from.seats, to: to.seats, eventId },
                    }
                  : {
                      action: "organization.plan_changed",
                      details: {
                        from: from.plan,
                        to: to.plan,
                        seats: to.seats,
                        eventId,
                      },
                    }),
                targetType: "organization",
                targetId: organizationId,
                targetLabel: organization?.label ?? null,
                organizationId,
              });
            })(),
        ),
    ],
  };
}
