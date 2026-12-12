import { seatLimitCode } from "@repo/contracts";
import { type Database, eq, schema } from "@repo/db";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { organization } from "better-auth/plugins";
import type { Environment } from "../../config/env.js";
import { type AnalyticsSink, noopAnalytics } from "../analytics/analytics.js";
import { type createEmailSender, emailConfigured } from "../auth/email.js";
import type { Claims } from "../billing/claims.js";
import { isBillingConfigured, planPrices } from "../billing/config.js";
import { organizationSubscriptions } from "../billing/queries.js";
import { createSeats, type SeatCheck, type Seats } from "../billing/seats.js";
import type { AppEvents } from "../hooks/service.js";
import { storageFromEnv } from "../media/storage.js";
import type { OrgWebhooks } from "../org-api/webhooks.js";
import {
  inServiceLogoWrite,
  isServiceLogoWrite,
  ownLogoKey,
  tidyLogos,
  withLogoLock,
} from "./logo.js";

// A logo is only ever uploaded through /api/organizations/{id}/logo
// (PRD 90): never another site's address, nor another organisation's file.
const logoNotUploaded = () =>
  new APIError("BAD_REQUEST", {
    message: "Upload the logo from the organisation's settings.",
    code: "LOGO_NOT_UPLOADED",
  });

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
  // Billing's seats (PRD 63, PRD 179). Without an active payment provider
  // configured, seat changes are recorded locally and nothing is sent.
  seats: Seats = createSeats(db, {
    enabled: isBillingConfigured(env),
    gateway: null,
    prices: planPrices(env),
  }),
  // The buyer's guard and hooks (PRD 105).
  appEvents?: AppEvents,
  // Subscriptions moved from a newsletter platform (PRD 100, part C3): a
  // new workspace is somewhere to put one.
  claims?: Pick<Claims, "attachFor">,
  // Self-serve organisation webhooks (PRD 164): member.joined / member.removed.
  orgWebhooks?: Pick<OrgWebhooks, "dispatch">,
) {
  const secret = env.BETTER_AUTH_SECRET;
  const logoStorage = () => storageFromEnv(env).storage;
  const plugin = organization({
    // Delete the parent first so PostgreSQL cascades can distinguish an
    // authorised organisation deletion from removing its final owner.
    organizationHooks: {
      // A new organisation starts with its initials; the logo comes after.
      beforeCreateOrganization: async ({ organization, user }) => {
        if (organization.logo) throw logoNotUploaded();
        await appEvents?.beforeOrganizationCreate(
          organization.name ?? "",
          user.id,
        );
      },
      // Clearing the logo is anyone's who may update; setting one is the
      // logo service's alone, with a file in the organisation's own folder.
      beforeUpdateOrganization: async ({ organization: data, member }) => {
        if (data.logo === undefined || data.logo === null) return;
        if (data.logo === "") return { data: { ...data, logo: null } };
        if (
          !isServiceLogoWrite(member.organizationId, data.logo) ||
          !ownLogoKey(secret, member.organizationId, data.logo)
        )
          throw logoNotUploaded();
      },
      afterCreateOrganization: async ({ organization, user }) => {
        analytics.capture("organization.created", user.id, {
          organizationId: organization.id,
        });
        void appEvents?.organizationCreated({ organization, user });
        void claims?.attachFor(user);
      },
      afterUpdateOrganization: async ({ organization, user }) => {
        if (!organization) return;
        analytics.capture("organization.updated", user.id, {
          organizationId: organization.id,
        });
        // A logo cleared through Better Auth's own endpoint takes its file
        // with it. (The logo service tidies after its own changes.)
        if (!organization.logo && !inServiceLogoWrite())
          await withLogoLock(db, organization.id, async () => {
            const [row] = await db
              .select({ logo: schema.organization.logo })
              .from(schema.organization)
              .where(eq(schema.organization.id, organization.id));
            await tidyLogos(
              logoStorage(),
              secret,
              organization.id,
              row?.logo ?? null,
            );
          });
      },
      afterDeleteOrganization: async ({ organization, user }) => {
        analytics.capture("organization.deleted", user.id, {
          organizationId: organization.id,
        });
        // Its logo's files go with it.
        await tidyLogos(logoStorage(), secret, organization.id, null);
      },
      afterAddMember: async ({ member, user }) => {
        analytics.capture("organization.member_added", user.id, {
          organizationId: member.organizationId,
          role: member.role,
        });
        await seats.memberChanged(member.organizationId, "member_added");
        void orgWebhooks?.dispatch(member.organizationId, "member.joined", {
          organizationId: member.organizationId,
          userId: user.id,
          email: user.email,
          name: user.name,
          role: member.role,
        });
      },
      afterRemoveMember: async ({ member, user }) => {
        analytics.capture("organization.member_removed", user.id, {
          organizationId: member.organizationId,
        });
        await seats.memberChanged(member.organizationId, "member_removed");
        void orgWebhooks?.dispatch(member.organizationId, "member.removed", {
          organizationId: member.organizationId,
          userId: user.id,
          email: user.email,
          name: user.name,
        });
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
      afterAcceptInvitation: async (accepted) => {
        const { invitation, user } = accepted;
        analytics.capture("organization.invitation_accepted", user.id, {
          organizationId: invitation.organizationId,
        });
        await seats.memberChanged(invitation.organizationId, "member_added");
        void appEvents?.memberJoined(accepted);
        void orgWebhooks?.dispatch(invitation.organizationId, "member.joined", {
          organizationId: invitation.organizationId,
          userId: user.id,
          email: user.email,
          name: user.name,
          role: invitation.role ?? "member",
        });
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
    sendInvitationEmail: emailConfigured(env)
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
              | { organizationId?: unknown; userId?: unknown }
              | undefined;
            if (
              !left ||
              left instanceof Error ||
              typeof left.organizationId !== "string"
            )
              return;
            await seats.memberChanged(left.organizationId, "member_removed");
            void orgWebhooks?.dispatch(left.organizationId, "member.removed", {
              organizationId: left.organizationId,
              userId: typeof left.userId === "string" ? left.userId : null,
            });
          }),
        },
      ],
    },
  };
}
