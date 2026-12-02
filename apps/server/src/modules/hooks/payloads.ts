/*
 * The app's events' payloads (PRD 105), built from what each module hands
 * its listeners. Outbound webhooks send the same payloads as their `data`,
 * so both are built here. Add fields, never rename or remove them: the
 * buyer's hooks and other people's Zaps read them. Schemas and samples are
 * in packages/contracts/src/app-events.ts.
 */
import type {
  AppEventName,
  AppEventPayload,
  OrderStatus,
  PublicOrder,
  SiteMode,
} from "@repo/contracts";
import type {
  InvoicePaid,
  InvoicePaymentFailed,
  PlanChanged,
} from "../billing/hooks.js";

/** The people and records each event carries, as documented. */
export type PaidOrder = {
  order: PublicOrder;
  name: string | null;
  userId: string | null;
};
export type RefundedOrder = {
  order: {
    id: string;
    number: number;
    status: string;
    email: string | null;
    currency: string;
    total: number;
    amountRefunded: number;
    amountDisputed: number;
    refundedAt: Date | null;
  };
  reason: "refund" | "chargeback";
};
export type FulfilledOrder = {
  order: PublicOrder;
  trackingNumber: string;
  trackingUrl: string;
  fulfilledAt: Date;
  by: string | null;
};
export type CancelledOrder = {
  order: PublicOrder;
  reason: string;
  refunding: boolean;
  restocked: boolean;
  cancelledAt: Date;
  by: string;
};
export type SignedUpUser = {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
  createdAt: Date;
};
export type FinishedExperiment = {
  id: string;
  name: string;
  kind: string;
  pageId: string;
  pageSlug: string;
  pageTitle: string;
  visitors: number;
  conversions: number;
  startedAt: string | null;
  endedAt: string | null;
  winnerVariantId: string | null;
  variants: { id: string; key: string; name: string }[];
};
export type ReceivedEnquiry = {
  id: string;
  name: string;
  email: string;
  company: string | null;
  website: string | null;
  topic: string | null;
  message: string;
  page: string | null;
  createdAt: Date;
};
/** A form's submission, as `form.submitted` carries it (see the handbook). */
export type SubmittedForm = {
  form: { id: string; name: string; slug: string };
  submission: {
    id: string;
    answers: Record<string, unknown>;
    fields: {
      key: string;
      label: string;
      type: string;
      value: string;
      // File upload fields: each file, with a link that works for a week
      // (null as stored; signed when sent, see `beforeSend`).
      files?: { id: string; name: string; url: string | null }[];
    }[];
    context: Record<string, unknown>;
    createdAt: Date;
  };
};
export type ApprovedAffiliate = {
  id: string;
  userId: string | null;
  name: string | null;
  email: string | null;
  code: string | null;
  groupId: string | null;
  approvedAt: Date;
};
type Person = { id: string; email: string; name: string };
type Organization = { id: string; name: string | null };

const iso = (value: Date | string) => new Date(value).toISOString();
const person = ({ id, email, name }: Person) => ({ id, email, name });

export const payloads = {
  signedUp: (user: SignedUpUser): AppEventPayload<"user.signed_up"> => ({
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      emailVerified: user.emailVerified,
      createdAt: iso(user.createdAt),
    },
  }),

  emailVerified: (
    user: Person,
    verifiedAt: Date,
  ): AppEventPayload<"user.email_verified"> => ({
    user: { ...person(user), verifiedAt: iso(verifiedAt) },
  }),

  organizationCreated: (
    organization: { id: string; name: string; slug: string; createdAt: Date },
    createdBy: Person,
  ): AppEventPayload<"organization.created"> => ({
    organization: {
      id: organization.id,
      name: organization.name,
      slug: organization.slug,
      createdAt: iso(organization.createdAt),
    },
    createdBy: person(createdBy),
  }),

  memberJoined: (joined: {
    organization: Organization;
    member: { id: string; role: string };
    user: Person;
    invitationId: string;
  }): AppEventPayload<"member.joined"> => ({
    organization: {
      id: joined.organization.id,
      name: joined.organization.name,
    },
    member: {
      id: joined.member.id,
      role: joined.member.role,
      user: person(joined.user),
    },
    invitationId: joined.invitationId,
  }),

  /** Free to paid starts, paid to Free ends, anything else changes. */
  planChanged(
    changed: PlanChanged,
    name: string | null,
  ): {
    event:
      | "subscription.started"
      | "subscription.changed"
      | "subscription.cancelled";
    payload: AppEventPayload<"subscription.changed">;
  } {
    const event =
      changed.from.plan === "free"
        ? "subscription.started"
        : changed.to.plan === "free"
          ? "subscription.cancelled"
          : "subscription.changed";
    return {
      event,
      payload: {
        organization: { id: changed.organizationId, name },
        from: changed.from,
        to: changed.to,
      },
    };
  },

  paymentFirst: (
    paid: InvoicePaid,
    name: string | null,
  ): AppEventPayload<"payment.first"> => ({
    organization: { id: paid.organizationId, name },
    invoice: {
      id: paid.invoiceId,
      amount: paid.amountPaid,
      tax: paid.tax,
      currency: paid.currency,
      plan: paid.plan,
      paidAt: iso(paid.paidAt),
    },
  }),

  invoicePaid: (
    paid: InvoicePaid,
    name: string | null,
  ): AppEventPayload<"invoice.paid"> => ({
    organization: { id: paid.organizationId, name },
    invoice: {
      id: paid.invoiceId,
      amount: paid.amountPaid,
      tax: paid.tax,
      currency: paid.currency,
      plan: paid.plan,
      subscriptionId: paid.subscriptionId,
      billingReason: paid.billingReason,
      paidAt: iso(paid.paidAt),
    },
  }),

  paymentFailed: (
    failed: InvoicePaymentFailed,
  ): AppEventPayload<"payment.failed"> => ({
    organization: {
      id: failed.organizationId,
      name: failed.organizationName,
    },
    invoice: {
      id: failed.invoiceId,
      amountDue: failed.amountDue,
      currency: failed.currency,
    },
  }),

  orderPaid: ({
    order,
    name,
    userId,
  }: PaidOrder): AppEventPayload<"order.paid"> => ({
    order,
    customer: { userId, name },
  }),

  orderRefunded: ({
    order,
    reason,
  }: RefundedOrder): AppEventPayload<"order.refunded"> => ({
    order: {
      id: order.id,
      number: order.number,
      status: order.status as OrderStatus,
      email: order.email,
      currency: order.currency,
      total: order.total,
    },
    refund: {
      reason,
      amountRefunded: order.amountRefunded,
      amountDisputed: order.amountDisputed,
      fullyRefunded: order.status === "refunded",
      refundedAt: order.refundedAt?.toISOString() ?? null,
    },
  }),

  orderFulfilled: ({
    order,
    trackingNumber,
    trackingUrl,
    fulfilledAt,
    by,
  }: FulfilledOrder): AppEventPayload<"order.fulfilled"> => ({
    order,
    fulfilment: {
      trackingNumber,
      trackingUrl,
      fulfilledAt: fulfilledAt.toISOString(),
      by,
    },
  }),

  orderCancelled: ({
    order,
    reason,
    refunding,
    restocked,
    cancelledAt,
    by,
  }: CancelledOrder): AppEventPayload<"order.cancelled"> => ({
    order,
    cancellation: {
      reason,
      refunding,
      restocked,
      cancelledAt: cancelledAt.toISOString(),
      by,
    },
  }),

  formSubmitted: (
    { form, submission }: SubmittedForm,
    test = false,
  ): AppEventPayload<"form.submitted"> => ({
    form,
    submission: { ...submission, createdAt: iso(submission.createdAt) },
    test,
  }),

  enquiryReceived: (
    enquiry: ReceivedEnquiry,
  ): AppEventPayload<"enquiry.received"> => ({
    enquiry: { ...enquiry, createdAt: iso(enquiry.createdAt) },
  }),

  affiliateApproved: (
    affiliate: ApprovedAffiliate,
  ): AppEventPayload<"affiliate.approved"> => ({
    affiliate: { ...affiliate, approvedAt: iso(affiliate.approvedAt) },
  }),

  experimentFinished(
    experiment: FinishedExperiment,
  ): AppEventPayload<"experiment.finished"> {
    const winner =
      experiment.variants.find(
        (variant) => variant.id === experiment.winnerVariantId,
      ) ?? null;
    return {
      experiment: {
        id: experiment.id,
        name: experiment.name,
        kind: experiment.kind,
        page: {
          id: experiment.pageId,
          slug: experiment.pageSlug,
          title: experiment.pageTitle,
        },
        visitors: experiment.visitors,
        conversions: experiment.conversions,
        startedAt: experiment.startedAt,
        endedAt: experiment.endedAt,
        winner: winner
          ? { id: winner.id, key: winner.key, name: winner.name }
          : null,
      },
    };
  },

  pagePublished: (
    page: { id: string; slug: string; title: string; publishedAt: Date },
    publishedBy: string,
  ): AppEventPayload<"page.published"> => ({
    page: {
      id: page.id,
      slug: page.slug,
      title: page.title,
      publishedAt: iso(page.publishedAt),
    },
    publishedBy,
  }),

  siteStatusChanged: (
    changed: SiteStatusChanged,
  ): AppEventPayload<"site.status_changed"> => ({
    from: changed.from,
    to: changed.to,
    launchAt: changed.launchAt ? iso(changed.launchAt) : null,
    backBy: changed.backBy ? iso(changed.backBy) : null,
    changedBy: changed.changedBy,
    scheduled: changed.scheduled,
  }),
} satisfies Record<string, (...args: never[]) => unknown>;

/** What the site's status hands its listeners (PRD 92), for its event. */
export type SiteStatusChanged = {
  from: SiteMode;
  to: SiteMode;
  launchAt: Date | null;
  backBy: Date | null;
  changedBy: string;
  scheduled: boolean;
};

/** What courses hands its analytics (PRD 99), and so its listener. */
export type CourseMoment =
  | "course.enrolled"
  | "course.lesson_completed"
  | "course.completed";
type CourseRef = { id: string; slug: string; title: string };

/** A course's moment as its app event, with the course and person read. */
export function coursePayload(
  moment: CourseMoment,
  { id, slug, title }: CourseRef,
  someone: Person,
  properties: Record<string, string>,
):
  | { event: "course.enrolled"; payload: AppEventPayload<"course.enrolled"> }
  | { event: "lesson.completed"; payload: AppEventPayload<"lesson.completed"> }
  | {
      event: "course.completed";
      payload: AppEventPayload<"course.completed">;
    } {
  const course = { id, slug, title };
  const user = person(someone);
  if (moment === "course.enrolled")
    return {
      event: moment,
      payload: {
        course,
        user,
        via: properties.how as AppEventPayload<"course.enrolled">["via"],
      },
    };
  if (moment === "course.lesson_completed")
    return {
      event: "lesson.completed",
      payload: { course, lesson: { id: properties.lesson ?? "" }, user },
    };
  return { event: moment, payload: { course, user } };
}

/** The key that keeps an organisation's first payment first. */
export const firstPaymentKey = (organizationId: string) =>
  `payment.first:${organizationId}`;
