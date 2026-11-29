import { seatLimitCode } from "@repo/contracts";
import { type Database, eq, schema } from "@repo/db";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { organization } from "better-auth/plugins";
import type { Environment } from "../../config/env.js";
import { type AnalyticsSink, noopAnalytics } from "../analytics/analytics.js";
import type { createEmailSender } from "../auth/email.js";
import { missingBillingSettings, planPrices } from "../billing/config.js";
import { organizationSubscriptions } from "../billing/queries.js";
import { createSeats, type SeatCheck, type Seats } from "../billing/seats.js";

function refuseFullSeats(check: SeatCheck) {
  if (!check.ok)
    throw new APIError("FORBIDDEN", {
      message: check.message,
      code: seatLimitCode,
    });
}

export function createOrganizationPlugin(
  db: Database,
  env: Environment,
  sendEmail: ReturnType<typeof createEmailSender>,
  analytics: AnalyticsSink = noopAnalytics,
  // Billing's seats (PRD 63). Without them seat changes are recorded and
  // nothing is sent to Stripe.
  seats: Seats = createSeats(db, {
    enabled: missingBillingSettings(env).length === 0,
    gateway: null,
    prices: planPrices(env),
  }),
) {
  const plugin = organization({
    // Delete the parent first so PostgreSQL cascades can distinguish an
    // authorised organisation deletion from removing its final owner.
    organizationHooks: {
      afterCreateOrganization: async ({ organization, user }) => {
        analytics.capture("organization.created", user.id, {
          organizationId: organization.id,
        });
      },
      afterUpdateOrganization: async ({ organization, user }) => {
        if (organization)
          analytics.capture("organization.updated", user.id, {
            organizationId: organization.id,
          });
      },
      afterDeleteOrganization: async ({ organization, user }) => {
        analytics.capture("organization.deleted", user.id, {
          organizationId: organization.id,
        });
      },
      afterAddMember: async ({ member, user }) => {
        analytics.capture("organization.member_added", user.id, {
          organizationId: member.organizationId,
          role: member.role,
        });
        await seats.memberChanged(member.organizationId, "member_added");
      },
      afterRemoveMember: async ({ member, user }) => {
        analytics.capture("organization.member_removed", user.id, {
          organizationId: member.organizationId,
        });
        await seats.memberChanged(member.organizationId, "member_removed");
      },
      afterUpdateMemberRole: async ({ member, user }) => {
        analytics.capture("organization.member_role_updated", user.id, {
          organizationId: member.organizationId,
          role: member.role,
        });
      },
      // Past the plan's seats a new invitation is refused with the way to
      // upgrade. Invitations already sent can still be accepted.
      beforeCreateInvitation: async ({ organization: org }) => {
        refuseFullSeats(await seats.checkInvite(org.id));
      },
      afterCreateInvitation: async ({ invitation, inviter }) => {
        // Catches an invitation sent at the same moment as the one that
        // took the last seat; it is cancelled before anyone can accept it.
        refuseFullSeats(
          await seats.confirmInvite(invitation.organizationId, invitation.id),
        );
        analytics.capture("organization.invitation_created", inviter.userId, {
          organizationId: invitation.organizationId,
        });
      },
      afterAcceptInvitation: async ({ invitation, user }) => {
        analytics.capture("organization.invitation_accepted", user.id, {
          organizationId: invitation.organizationId,
        });
        await seats.memberChanged(invitation.organizationId, "member_added");
      },
      afterCancelInvitation: async ({ invitation, cancelledBy }) => {
        analytics.capture("organization.invitation_cancelled", cancelledBy.id, {
          organizationId: invitation.organizationId,
        });
      },
      afterRejectInvitation: async ({ invitation, user }) => {
        analytics.capture("organization.invitation_rejected", user.id, {
          organizationId: invitation.organizationId,
        });
      },
      beforeDeleteOrganization: async ({ organization: org }) => {
        // Deleting the organisation would leave Stripe charging for it.
        if ((await organizationSubscriptions(db, org.id)).open)
          throw new APIError("BAD_REQUEST", {
            message:
              "Cancel this organisation's subscription in billing before deleting it.",
          });
        await db
          .delete(schema.organization)
          .where(eq(schema.organization.id, org.id));
      },
    },
    requireEmailVerificationOnInvitation: true,
    sendInvitationEmail:
      env.LOOPS_API_KEY && env.LOOPS_INVITATION_TEMPLATE_ID
        ? async (data) =>
            sendEmail({
              kind: "invitation",
              email: data.email,
              url: `${env.APP_ORIGIN}/invitations/${data.id}`,
              name: data.inviter.user.name,
              organizationName: data.organization.name,
            })
        : undefined,
  });
  // Leaving has no organisation hook, so the seat change is taken from the
  // endpoint's answer.
  return {
    ...plugin,
    hooks: {
      after: [
        {
          matcher: (context: { path?: string }) =>
            context.path === "/organization/leave",
          handler: createAuthMiddleware(async (context) => {
            const left = context.context.returned as
              | { organizationId?: unknown }
              | undefined;
            if (
              !left ||
              left instanceof Error ||
              typeof left.organizationId !== "string"
            )
              return;
            await seats.memberChanged(left.organizationId, "member_removed");
          }),
        },
      ],
    },
  };
}
