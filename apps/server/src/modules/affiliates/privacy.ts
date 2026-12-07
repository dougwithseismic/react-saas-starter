/*
 * The affiliate program as a read-only account reads it (PRD 114): real
 * affiliates' and customers' names, emails, sites, pitches and payout
 * references masked, the admins who acted by their initials, and invite
 * links without their tokens. The demo's sample affiliate reads in full.
 */
import type {
  AdminAffiliate,
  AdminAffiliateDetail,
  AdminCommission,
  AdminCommissionList,
  AffiliateFlag,
  AffiliateInvite,
  AffiliateRate,
  Commission,
  GroupDetail,
  Payout,
  ProgramOverview,
  Statement,
} from "@repo/contracts";
import { fullView, type Privacy, privacyFor } from "../../lib/demo-privacy.js";
import type { AdminActor } from "./access.js";

/** How the caller sees people; the read token sees everything. */
export function actorPrivacy(actor: AdminActor): Privacy {
  return actor.kind === "admin"
    ? privacyFor({ id: actor.userId, role: actor.role })
    : fullView;
}

type Ref = { id: string; name: string } | null;
const byWhom = <R extends Ref>(privacy: Privacy, ref: R): R =>
  ref ? { ...ref, name: privacy.name(ref.name, ref.id) } : ref;

// "…shares the affiliate's domain, acme.com": the domain is theirs.
const domainReason = (reason: string) =>
  reason.replace(/(domain, )([^\s,]+)$/, (_, lead: string, domain: string) => {
    const top = domain.split(".").at(-1);
    return `${lead}${domain[0] ?? ""}•••.${top}`;
  });

export function affiliateView(privacy: Privacy) {
  const affiliate = (row: AdminAffiliate): AdminAffiliate => {
    const ids = [row.id, row.userId];
    return {
      ...row,
      name: privacy.name(row.name, ...ids),
      email: privacy.email(row.email, ...ids),
      website: privacy.text(row.website, ...ids),
      pitch: privacy.text(row.pitch, ...ids),
    };
  };
  const commission = <C extends Commission>(row: C): C => ({
    ...row,
    paidBy: byWhom(privacy, row.paidBy),
  });
  const flag = (row: AffiliateFlag): AffiliateFlag => ({
    ...row,
    affiliate: {
      ...row.affiliate,
      name: privacy.name(row.affiliate.name, row.affiliate.id),
    },
    organizationName: privacy.name(row.organizationName, row.organizationId),
    // Whole only when it's the demo's own, or about the demo's people on
    // both sides: a sample affiliate's flag on a real referral names it.
    reason:
      privacy.shows(row.id) ||
      (privacy.shows(row.affiliate.id) &&
        (row.organizationId === null || privacy.shows(row.organizationId)))
        ? row.reason
        : domainReason(row.reason),
    resolvedBy: byWhom(privacy, row.resolvedBy),
  });
  const rate = <R extends Pick<AffiliateRate, "changedBy">>(row: R): R => ({
    ...row,
    changedBy: byWhom(privacy, row.changedBy),
  });
  return {
    affiliate,
    affiliates: (rows: AdminAffiliate[]) => rows.map(affiliate),
    flags: (rows: AffiliateFlag[]) => rows.map(flag),
    flag,
    overview: (overview: ProgramOverview): ProgramOverview => ({
      ...overview,
      top: overview.top.map((top) => ({
        ...top,
        affiliate: {
          ...top.affiliate,
          name: privacy.name(top.affiliate.name, top.affiliate.id),
        },
      })),
      flags: overview.flags.map(flag),
    }),
    detail: (detail: AdminAffiliateDetail): AdminAffiliateDetail => ({
      ...detail,
      affiliate: affiliate(detail.affiliate),
      rate: rate(detail.rate),
      rateHistory: detail.rateHistory.map(rate),
      flags: detail.flags.map(flag),
      // Referred customers are people or their organisations (PRD 138).
      capRoom: detail.capRoom && {
        ...detail.capRoom,
        customers: detail.capRoom.customers.map((row) => ({
          ...row,
          customer: {
            ...row.customer,
            name: privacy.name(row.customer.name, row.customer.id),
          },
        })),
      },
      capped: detail.capped?.map(commission),
    }),
    group: (detail: GroupDetail): GroupDetail => ({
      ...detail,
      rateHistory: detail.rateHistory.map(rate),
      members: detail.members.map(affiliate),
    }),
    invites: (rows: AffiliateInvite[]): AffiliateInvite[] =>
      rows.map((invite) =>
        privacy.shows(invite.id)
          ? invite
          : {
              ...invite,
              email: privacy.email(invite.email),
              // The token would let anyone signed in as them join.
              link: invite.link.replace(/invite=[^&]*/, "invite=•••"),
              invitedBy: byWhom(privacy, invite.invitedBy),
            },
      ),
    statement: (statement: Statement): Statement => ({
      ...statement,
      rows: statement.rows.map((row) => ({
        ...row,
        affiliate: {
          ...row.affiliate,
          name: privacy.name(row.affiliate.name, row.affiliate.id),
          email: privacy.email(row.affiliate.email, row.affiliate.id),
        },
        commissions: row.commissions.map(commission),
      })),
    }),
    commissions: (list: AdminCommissionList): AdminCommissionList => ({
      ...list,
      commissions: list.commissions.map(
        (row): AdminCommission => ({
          ...commission(row),
          affiliate: {
            ...row.affiliate,
            name: privacy.name(row.affiliate.name, row.affiliate.id),
            email: privacy.email(row.affiliate.email, row.affiliate.id),
          },
          organization: row.organization && {
            ...row.organization,
            name: privacy.name(row.organization.name, row.organization.id),
          },
          payout: row.payout && {
            ...row.payout,
            reference: privacy.text(row.payout.reference, row.affiliate.id),
          },
        }),
      ),
    }),
    payouts: (rows: Payout[]): Payout[] =>
      rows.map((payout) => ({
        ...payout,
        affiliate: {
          ...payout.affiliate,
          name: privacy.name(payout.affiliate.name, payout.affiliate.id),
        },
        reference: privacy.text(payout.reference, payout.affiliate.id),
        recordedBy: byWhom(privacy, payout.recordedBy),
      })),
  };
}
