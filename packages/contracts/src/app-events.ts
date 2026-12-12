import { z } from "zod";
import { agentToolAudienceSchema } from "./agent-tools.js";
import { appBlockKeyPattern } from "./app-block-define.js";
import { planIdSchema } from "./billing.js";
import { enrolmentSources } from "./courses.js";
import {
  licenseDeactivatedBy,
  licenseReinstatedReasons,
  licenseRevokedReasons,
  licenseStatuses,
} from "./licenses.js";
import { siteModeSchema } from "./site-status.js";
import { orderStatuses, publicOrderSchema } from "./store-checkout.js";

/**
 * The app's events (PRD 105): every lifecycle moment the starter raises,
 * named once, each with its payload's schema, a line on when it's sent and a
 * sample. Hooks registered in `apps/server/src/app/index.ts` run on them,
 * and outbound webhooks (PRD 67) offer a subset of them with the same
 * payload as their `data`. Payload fields are a contract with the buyer's
 * code and other people's Zaps: add fields, never rename or remove them.
 * See docs/handbook/42-hooks.md.
 */

const at = z.string().describe("An ISO 8601 time");
const person = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string(),
});
const organization = z.object({ id: z.string(), name: z.string().nullable() });
const planState = z.object({
  plan: planIdSchema,
  /** The seats Stripe confirms on a per-seat plan; null on a flat one. */
  seats: z.number().int().nullable(),
});
const planChange = z.object({
  organization,
  from: planState,
  to: planState,
});
const course = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
});
/** A license key (PRD 150, part B) as it is after the change. */
const license = z.object({
  id: z.string(),
  /** The whole key, as its buyer has it, so your system can match it. */
  key: z.string(),
  status: z.enum(licenseStatuses),
  /** A plan's key is named for its plan, with no product id. */
  product: z.object({ id: z.string().nullable(), name: z.string() }),
  /** The plan a plan's key is for now; null for an order's key. */
  plan: planIdSchema.nullable(),
  /** The order that bought it; null for a plan's key. */
  order: z.object({ id: z.string(), number: z.number().int() }).nullable(),
  /** The workspace a plan's key is for; null for an order's key. */
  organization: organization.nullable(),
  expiresAt: at.nullable(),
  activations: z.object({
    used: z.number().int(),
    /** Null: unlimited. */
    limit: z.number().int().nullable(),
  }),
});
const licenseInstance = z.object({
  id: z.string(),
  /** What the app called it: a device, an install. */
  name: z.string(),
  activatedAt: at,
});

/** One event's entry: its schema, and a sample that must parse with it. */
function appEvent<S extends z.ZodType>(definition: {
  label: string;
  description: string;
  /** When it's raised, in a line, for the docs and Admin → Developers. */
  sentWhen: string;
  schema: S;
  sample: z.output<S>;
}) {
  return definition;
}

const sampleOrganization = { id: "org_8f2k1", name: "Acme" };
const samplePerson = {
  id: "usr_3j9x2",
  email: "ada@example.com",
  name: "Ada Lovelace",
};
const sampleOrder = {
  id: "ord_7k2m9",
  number: 1042,
  status: "paid" as const,
  currency: "gbp",
  items: [
    {
      title: "Field notebook",
      variantTitle: "Dot grid",
      image: null,
      slug: null,
      kind: "physical" as const,
      unitPrice: 1800,
      quantity: 2,
      total: 3600,
    },
  ],
  subtotal: 3600,
  shipping: 500,
  discount: 0,
  tax: 0,
  total: 4100,
  pricesIncludeTax: true,
  email: "ada@example.com",
  shippingAddress: {
    name: "Ada Lovelace",
    line1: "12 St James's Square",
    line2: "",
    city: "London",
    state: "",
    postalCode: "SW1Y 4JH",
    country: "GB",
  },
  shippingRate: "Standard",
  promotionCodes: [],
  paidAt: "2026-12-01T10:00:00.000Z",
  createdAt: "2026-12-01T09:58:00.000Z",
};
const sampleCourse = {
  id: "crs_launch",
  slug: "launch-week",
  title: "Launch week",
};
const sampleLicense = {
  id: "8b0c3f52-1d7e-4a69-9c2b-5e4f7a1d0b36",
  key: "K7QF2-9XHMA-3RDTV-W8NPE-4FQ2K",
  status: "active" as const,
  product: { id: "prd_field_kit", name: "Field kit for Mac" },
  plan: null,
  order: { id: sampleOrder.id, number: sampleOrder.number },
  organization: null,
  expiresAt: null,
  activations: { used: 1, limit: 3 },
};
const sampleInstance = {
  id: "5d1a9e07-6c3b-4f28-8e14-2b7c9f0a3d65",
  name: "Ada's MacBook",
  activatedAt: "2026-12-02T08:12:00.000Z",
};

export const appEvents = {
  "user.signed_up": appEvent({
    label: "Someone signed up",
    description: "A new account, with its name and email.",
    sentWhen: "An account is created, by any sign-in method.",
    schema: z.object({
      user: z.object({
        id: z.string(),
        email: z.string(),
        name: z.string(),
        emailVerified: z.boolean(),
        createdAt: at,
      }),
    }),
    sample: {
      user: {
        ...samplePerson,
        emailVerified: false,
        createdAt: "2026-12-01T09:30:00.000Z",
      },
    },
  }),
  "user.email_verified": appEvent({
    label: "Someone verified their email",
    description: "An account's email address was confirmed by its link.",
    sentWhen: "Someone opens the verification link in their email.",
    schema: z.object({
      user: person.extend({ verifiedAt: at }),
    }),
    sample: {
      user: { ...samplePerson, verifiedAt: "2026-12-01T09:34:00.000Z" },
    },
  }),
  "organization.created": appEvent({
    label: "An organisation was created",
    description: "A new organisation, with who created it.",
    sentWhen: "Someone creates an organisation.",
    schema: z.object({
      organization: z.object({
        id: z.string(),
        name: z.string(),
        slug: z.string(),
        createdAt: at,
      }),
      createdBy: person,
    }),
    sample: {
      organization: {
        id: sampleOrganization.id,
        name: "Acme",
        slug: "acme",
        createdAt: "2026-12-01T09:36:00.000Z",
      },
      createdBy: samplePerson,
    },
  }),
  "member.joined": appEvent({
    label: "Someone joined an organisation",
    description: "A person accepted an invitation, with their role.",
    sentWhen: "Someone accepts an invitation to an organisation.",
    schema: z.object({
      organization,
      member: z.object({ id: z.string(), role: z.string(), user: person }),
      invitationId: z.string(),
    }),
    sample: {
      organization: sampleOrganization,
      member: {
        id: "mem_4h2m8",
        role: "member",
        user: {
          id: "usr_7q1z5",
          email: "grace@example.com",
          name: "Grace Hopper",
        },
      },
      invitationId: "inv_9d3k2",
    },
  }),
  "subscription.started": appEvent({
    label: "A subscription started",
    description: "An organisation moved from Free to a paid plan.",
    sentWhen:
      "Stripe confirms a subscription that puts an organisation on a paid plan.",
    schema: planChange,
    sample: {
      organization: sampleOrganization,
      from: { plan: "free", seats: null },
      to: { plan: "pro", seats: null },
    },
  }),
  "subscription.changed": appEvent({
    label: "A subscription changed",
    description: "An organisation changed paid plan, or its seats.",
    sentWhen: "Stripe confirms a change of paid plan or of seats.",
    schema: planChange,
    sample: {
      organization: sampleOrganization,
      from: { plan: "pro", seats: null },
      to: { plan: "team", seats: 5 },
    },
  }),
  "subscription.cancelled": appEvent({
    label: "A subscription ended",
    description: "An organisation went back to Free.",
    sentWhen:
      "Stripe ends a subscription, or it lapses, and the organisation is on Free again.",
    schema: planChange,
    sample: {
      organization: sampleOrganization,
      from: { plan: "pro", seats: null },
      to: { plan: "free", seats: null },
    },
  }),
  "payment.first": appEvent({
    label: "A customer paid for the first time",
    description: "An organisation's first paid invoice, with the amount.",
    sentWhen:
      "An organisation's first paid invoice above zero, once per organisation.",
    schema: z.object({
      organization,
      invoice: z.object({
        id: z.string(),
        /** In the currency's smallest unit, as Stripe sends it. */
        amount: z.number().int(),
        tax: z.number().int(),
        currency: z.string(),
        plan: z.string().nullable(),
        paidAt: at,
      }),
    }),
    sample: {
      organization: sampleOrganization,
      invoice: {
        id: "in_1QxY2z",
        amount: 1500,
        tax: 0,
        currency: "gbp",
        plan: "pro",
        paidAt: "2026-12-01T10:00:00.000Z",
      },
    },
  }),
  "invoice.paid": appEvent({
    label: "An invoice was paid",
    description: "Every paid invoice, renewals and zero-amount ones included.",
    sentWhen: "Stripe reports an invoice paid.",
    schema: z.object({
      organization,
      invoice: z.object({
        id: z.string(),
        amount: z.number().int(),
        tax: z.number().int(),
        currency: z.string(),
        plan: z.string().nullable(),
        subscriptionId: z.string().nullable(),
        /** Stripe's billing_reason: subscription_create, subscription_cycle… */
        billingReason: z.string().nullable(),
        paidAt: at,
      }),
    }),
    sample: {
      organization: sampleOrganization,
      invoice: {
        id: "in_1QxY2z",
        amount: 1500,
        tax: 0,
        currency: "gbp",
        plan: "pro",
        subscriptionId: "sub_1QxY2a",
        billingReason: "subscription_cycle",
        paidAt: "2026-12-01T10:00:00.000Z",
      },
    },
  }),
  "payment.failed": appEvent({
    label: "A payment failed",
    description: "Stripe couldn't take an invoice's payment; it retries.",
    sentWhen: "Stripe reports a failed payment for an invoice.",
    schema: z.object({
      organization,
      invoice: z.object({
        id: z.string(),
        amountDue: z.number().int(),
        currency: z.string(),
      }),
    }),
    sample: {
      organization: sampleOrganization,
      invoice: { id: "in_1QxY3b", amountDue: 1500, currency: "gbp" },
    },
  }),
  "order.paid": appEvent({
    label: "A store order was paid",
    description:
      "Someone paid for an order in your store, with what they bought and where it ships.",
    sentWhen:
      "Stripe confirms a store checkout's payment, once per order, including one that settles days later.",
    schema: z.object({
      order: publicOrderSchema,
      customer: z.object({
        userId: z.string().nullable(),
        name: z.string().nullable(),
      }),
    }),
    sample: {
      order: sampleOrder,
      customer: { userId: samplePerson.id, name: samplePerson.name },
    },
  }),
  "order.refunded": appEvent({
    label: "A store order was refunded",
    description:
      "Money came back from a store order: a refund, in part or in full, or a lost chargeback.",
    sentWhen:
      "Stripe reports a refund or a lost chargeback on a paid store order, each time the amount changes.",
    schema: z.object({
      order: z.object({
        id: z.string(),
        number: z.number().int(),
        status: z.enum(orderStatuses),
        email: z.string().nullable(),
        currency: z.string(),
        total: z.number().int(),
      }),
      refund: z.object({
        reason: z.enum(["refund", "chargeback"]),
        amountRefunded: z.number().int(),
        amountDisputed: z.number().int(),
        fullyRefunded: z.boolean(),
        refundedAt: z.string().nullable(),
      }),
    }),
    sample: {
      order: {
        id: sampleOrder.id,
        number: sampleOrder.number,
        status: "refunded",
        email: sampleOrder.email,
        currency: sampleOrder.currency,
        total: sampleOrder.total,
      },
      refund: {
        reason: "refund",
        amountRefunded: 4100,
        amountDisputed: 0,
        fullyRefunded: true,
        refundedAt: "2026-12-03T14:20:00.000Z",
      },
    },
  }),
  "order.fulfilled": appEvent({
    label: "A store order was fulfilled",
    description:
      "A paid store order was marked fulfilled: sent, with its tracking when there is some, or its downloads delivered.",
    sentWhen:
      "An admin marks a paid order fulfilled, or an order of downloads only is paid. Once per order.",
    schema: z.object({
      order: publicOrderSchema,
      fulfilment: z.object({
        trackingNumber: z.string(),
        trackingUrl: z.string(),
        fulfilledAt: z.string(),
        /** The admin who marked it, or null when payment fulfilled it. */
        by: z.string().nullable(),
      }),
    }),
    sample: {
      order: sampleOrder,
      fulfilment: {
        trackingNumber: "JD014600006281234567",
        trackingUrl: "https://www.royalmail.com/track-your-item",
        fulfilledAt: "2026-12-02T09:15:00.000Z",
        by: samplePerson.id,
      },
    },
  }),
  "order.cancelled": appEvent({
    label: "A store order was cancelled",
    description:
      "An admin cancelled a paid store order before it was fulfilled, with why and whether the rest of the payment is being refunded.",
    sentWhen:
      "An admin cancels a paid order that isn't fulfilled. Once per order; the refund itself arrives as order.refunded.",
    schema: z.object({
      order: publicOrderSchema,
      cancellation: z.object({
        reason: z.string(),
        refunding: z.boolean(),
        restocked: z.boolean(),
        cancelledAt: z.string(),
        by: z.string(),
      }),
    }),
    sample: {
      order: sampleOrder,
      cancellation: {
        reason: "Customer changed their mind",
        refunding: true,
        restocked: true,
        cancelledAt: "2026-12-01T16:40:00.000Z",
        by: samplePerson.id,
      },
    },
  }),
  "form.submitted": appEvent({
    label: "A form was sent",
    description:
      "Someone sent one of your forms, with every answer by its key. Spam never goes out.",
    sentWhen:
      "Someone sends one of your forms and it isn't spam, or you restore an answer the spam filter caught.",
    schema: z.object({
      form: z.object({ id: z.string(), name: z.string(), slug: z.string() }),
      submission: z.object({
        id: z.string(),
        answers: z.record(z.string(), z.unknown()),
        fields: z.array(
          z.object({
            key: z.string(),
            label: z.string(),
            type: z.string(),
            value: z.string(),
            files: z
              .array(
                z.object({
                  id: z.string(),
                  name: z.string(),
                  url: z.string().nullable(),
                }),
              )
              .optional(),
          }),
        ),
        context: z.record(z.string(), z.unknown()),
        createdAt: at,
      }),
      test: z.boolean(),
    }),
    sample: {
      form: { id: "frm_contact", name: "Book a demo", slug: "book-a-demo" },
      submission: {
        id: "sub_5k2n9",
        answers: { email: "ada@example.com", company: "Acme", seats: 12 },
        fields: [
          {
            key: "email",
            label: "Work email",
            type: "email",
            value: "ada@example.com",
          },
          { key: "company", label: "Company", type: "text", value: "Acme" },
          { key: "seats", label: "Seats", type: "number", value: "12" },
        ],
        context: { page: "/pricing" },
        createdAt: "2026-12-01T10:05:00.000Z",
      },
      test: false,
    },
  }),
  "enquiry.received": appEvent({
    label: "An enquiry came in",
    description: "The contact form was sent, with the message.",
    sentWhen: "The contact form sends an enquiry.",
    schema: z.object({
      enquiry: z.object({
        id: z.string(),
        name: z.string(),
        email: z.string(),
        company: z.string().nullable(),
        website: z.string().nullable(),
        topic: z.string().nullable(),
        message: z.string(),
        page: z.string().nullable(),
        createdAt: at,
      }),
    }),
    sample: {
      enquiry: {
        id: "enq_2m8x4",
        name: "Ada Lovelace",
        email: "ada@example.com",
        company: "Acme",
        website: "https://acme.example",
        topic: "sales",
        message: "Can we get a team plan for 40 people?",
        page: "/contact",
        createdAt: "2026-12-01T10:10:00.000Z",
      },
    },
  }),
  "affiliate.approved": appEvent({
    label: "An affiliate was approved",
    description: "An application was approved, with their referral code.",
    sentWhen: "An admin approves an affiliate application.",
    schema: z.object({
      affiliate: z.object({
        id: z.string(),
        userId: z.string().nullable(),
        name: z.string().nullable(),
        email: z.string().nullable(),
        code: z.string().nullable(),
        groupId: z.string().nullable(),
        approvedAt: at,
      }),
    }),
    sample: {
      affiliate: {
        id: "aff_6t3p1",
        userId: samplePerson.id,
        name: samplePerson.name,
        email: samplePerson.email,
        code: "ADA",
        groupId: null,
        approvedAt: "2026-12-01T10:15:00.000Z",
      },
    },
  }),
  "experiment.finished": appEvent({
    label: "A test finished",
    description: "A test was completed, with the winner if one was picked.",
    sentWhen:
      "A test is completed, with or without a winner (a test paused at its end date isn't).",
    schema: z.object({
      experiment: z.object({
        id: z.string(),
        name: z.string(),
        kind: z.string(),
        page: z.object({ id: z.string(), slug: z.string(), title: z.string() }),
        visitors: z.number().int(),
        conversions: z.number().int(),
        startedAt: at.nullable(),
        endedAt: at.nullable(),
        winner: z
          .object({ id: z.string(), key: z.string(), name: z.string() })
          .nullable(),
      }),
    }),
    sample: {
      experiment: {
        id: "exp_hero",
        name: "Hero headline",
        kind: "page",
        page: { id: "page_home", slug: "home", title: "Home" },
        visitors: 2400,
        conversions: 312,
        startedAt: "2026-11-17T09:00:00.000Z",
        endedAt: "2026-12-01T09:00:00.000Z",
        winner: { id: "var_b", key: "b", name: "Shorter headline" },
      },
    },
  }),
  "page.published": appEvent({
    label: "A page was published",
    description: "A site page's draft went live, by hand or on schedule.",
    sentWhen:
      "A page is published, by an admin, a schedule, an agent or the site patch.",
    schema: z.object({
      page: z.object({
        id: z.string(),
        slug: z.string(),
        title: z.string(),
        publishedAt: at,
      }),
      /**
       * Who published it: a user's id (a schedule's is whoever scheduled
       * it), or "site-patch" for the site patch.
       */
      publishedBy: z.string(),
    }),
    sample: {
      page: {
        id: "page_pricing",
        slug: "pricing",
        title: "Pricing",
        publishedAt: "2026-12-01T10:20:00.000Z",
      },
      publishedBy: samplePerson.id,
    },
  }),
  "site.status_changed": appEvent({
    label: "The site's status changed",
    description:
      "The whole site went live, or into coming soon or maintenance mode.",
    sentWhen:
      "An admin or an agent saves the site's status, or a coming soon site goes live at its launch time.",
    schema: z.object({
      from: siteModeSchema,
      to: siteModeSchema,
      /**
       * Coming soon's launch time, when set; for a launch at its time, the
       * time it was set for.
       */
      launchAt: at.nullable(),
      /** Maintenance's back-by time, when set. */
      backBy: at.nullable(),
      /**
       * Who changed it: a user's id (a launch at its time is the admin who
       * set the time), or "site-launch" when that admin is gone.
       */
      changedBy: z.string(),
      /** It went live at its launch time, rather than by hand. */
      scheduled: z.boolean(),
    }),
    sample: {
      from: "coming-soon",
      to: "live",
      launchAt: null,
      backBy: null,
      changedBy: samplePerson.id,
      scheduled: false,
    },
  }),
  "course.enrolled": appEvent({
    label: "Someone enrolled in a course",
    description: "A person opened a course they may take, for the first time.",
    sentWhen: "Someone first opens a lesson of a course they may take.",
    schema: z.object({
      course,
      user: person,
      /** How the course opens for them. */
      via: z.enum(enrolmentSources),
    }),
    sample: { course: sampleCourse, user: samplePerson, via: "free" },
  }),
  "lesson.completed": appEvent({
    label: "Someone finished a lesson",
    description: "A lesson was marked done for the first time.",
    sentWhen: "Someone finishes a lesson for the first time.",
    schema: z.object({
      course,
      lesson: z.object({ id: z.string() }),
      user: person,
    }),
    sample: {
      course: sampleCourse,
      lesson: { id: "les_day-one" },
      user: samplePerson,
    },
  }),
  "course.completed": appEvent({
    label: "Someone finished a course",
    description: "Every lesson of a course was done, the first time.",
    sentWhen:
      "Someone finishes the last lesson of a course for the first time.",
    schema: z.object({ course, user: person }),
    sample: { course: sampleCourse, user: samplePerson },
  }),
  "license.activated": appEvent({
    label: "A license key was activated",
    description:
      "An app activated a license key on a device or install, with the key as it is now and the new instance.",
    sentWhen:
      "Your app activates a key with the public activate call, once per instance.",
    schema: z.object({ license, instance: licenseInstance }),
    sample: { license: sampleLicense, instance: sampleInstance },
  }),
  "license.deactivated": appEvent({
    label: "A license key was deactivated",
    description:
      "An instance came off a license key, freeing an activation: by the app, an admin, or the workspace that holds a plan's key.",
    sentWhen:
      "Your app deactivates an instance, an admin removes one in Admin → Store → Licenses, or a workspace's owner removes one in Account → Billing. Once per instance.",
    schema: z.object({
      license,
      instance: licenseInstance.extend({ deactivatedAt: at }),
      /** app: the public deactivate call; admin; workspace: Account → Billing. */
      by: z.enum(licenseDeactivatedBy),
    }),
    sample: {
      license: { ...sampleLicense, activations: { used: 0, limit: 3 } },
      instance: {
        ...sampleInstance,
        deactivatedAt: "2026-12-05T17:40:00.000Z",
      },
      by: "app",
    },
  }),
  "license.revoked": appEvent({
    label: "A license key stopped working",
    description:
      "A license key was taken back: its order was refunded in full, an admin disabled it, or its workspace's plan stopped giving one.",
    sentWhen:
      "A full refund revokes an order's keys, an admin disables a key, or a workspace's subscription ends or moves to a plan without keys. Turning one back on sends nothing.",
    schema: z.object({
      license,
      /** refunded, disabled, or plan_ended (a plan's key). */
      reason: z.enum(licenseRevokedReasons),
      revokedAt: at,
    }),
    sample: {
      license: {
        ...sampleLicense,
        status: "expired",
        product: { id: null, name: "Pro" },
        order: null,
        organization: sampleOrganization,
        // A plan's key that ended reads the day its subscription did.
        expiresAt: "2026-12-31T00:00:00.000Z",
      },
      reason: "plan_ended",
      revokedAt: "2026-12-31T00:00:00.000Z",
    },
  }),
  "license.reinstated": appEvent({
    label: "A license key works again",
    description:
      "A license key that had stopped works again: its workspace subscribed again, an admin gave its plan keys again, or an admin turned it back on.",
    sentWhen:
      "A workspace whose plan's key had stopped subscribes again or moves back onto a plan that gives one, an admin ticks the plan again, or an admin turns a disabled key back on and it's active. Once per change.",
    schema: z.object({
      license,
      /** resubscribed, plan_enabled (the plan ticked again), or enabled (an admin). */
      reason: z.enum(licenseReinstatedReasons),
      reinstatedAt: at,
    }),
    sample: {
      license: {
        ...sampleLicense,
        product: { id: null, name: "Pro" },
        plan: "pro",
        order: null,
        organization: sampleOrganization,
      },
      reason: "resubscribed",
      reinstatedAt: "2027-01-08T09:30:00.000Z",
    },
  }),
};

export type AppEventName = keyof typeof appEvents;
export type AppEventPayload<N extends AppEventName> = z.output<
  (typeof appEvents)[N]["schema"]
>;
export const appEventNames = Object.keys(appEvents) as [
  AppEventName,
  ...AppEventName[],
];
export const appEventNameSchema = z.enum(appEventNames);
export const isAppEventName = (name: string): name is AppEventName =>
  Object.hasOwn(appEvents, name);

/** Checks a payload against its event's schema. */
export function parseAppEventPayload<N extends AppEventName>(
  name: N,
  payload: unknown,
) {
  return appEvents[name].schema.safeParse(payload) as z.ZodSafeParseResult<
    AppEventPayload<N>
  >;
}

export const hookLimits = {
  /** Scheduled tries before a run gives up: the same as outbound webhooks. */
  attempts: 8,
  /**
   * The wait after each failed try: 1 min, 5 min, 30 min, 2 h, 5 h, 8 h,
   * 10 h, about 26 hours in all, as outbound webhooks retry.
   */
  retryDelaysMs: [
    60_000,
    5 * 60_000,
    30 * 60_000,
    2 * 60 * 60_000,
    5 * 60 * 60_000,
    8 * 60 * 60_000,
    10 * 60 * 60_000,
  ],
  defaultTimeoutMs: 30_000,
  minTimeoutMs: 1_000,
  maxTimeoutMs: 5 * 60_000,
  guardTimeoutMs: 5_000,
  /** Days an event and its runs stay in the outbox and the log. */
  retentionDays: 30,
  /** Retry now's limit per run. */
  manualRetries: 20,
  /** Replays an event can have, like Retry now's limit (part B). */
  replaysPerEvent: 20,
  /** Runs the log lists at once. */
  recentRuns: 50,
  /** How far back a hook's failures are counted. */
  failureWindowDays: 7,
  errorChars: 1_000,
  stackLines: 10,
  guardMessage: 300,
} as const;

export const guardNames = ["beforeSignUp", "beforeOrganizationCreate"] as const;
export type GuardName = (typeof guardNames)[number];
/**
 * The code a refused sign-up answers with. A sign-up through Google, GitHub
 * or SSO comes back to /sign-in?error=SIGN_UP_REFUSED, which says so.
 */
export const signUpRefusedCode = "SIGN_UP_REFUSED";

export const guardInfo: Record<
  GuardName,
  {
    label: string;
    /** What it's given, for the docs and the admin. */
    input: string;
    /** What the person sees when the guard throws or takes too long. */
    paused: string;
  }
> = {
  beforeSignUp: {
    label: "Before sign-up",
    input: "email, name, ip, country",
    paused: "Sign-up is paused, try again shortly",
  },
  beforeOrganizationCreate: {
    label: "Before an organisation is created",
    input: "name, userId",
    paused: "Creating organisations is paused, try again shortly",
  },
};

/* Admin → Developers --------------------------------------------------- */

export const hookRunStatuses = ["pending", "succeeded", "failed"] as const;
export type HookRunStatus = (typeof hookRunStatuses)[number];
export const hookAttemptOutcomes = [
  "succeeded",
  "failed",
  "timed_out",
] as const;

export const hookAttemptSchema = z.object({
  id: z.string(),
  attempt: z.number().int(),
  /** Retry now, rather than the schedule. */
  manual: z.boolean(),
  outcome: z.enum(hookAttemptOutcomes),
  durationMs: z.number().int(),
  /** Admins only; null for viewers. */
  error: z.string().nullable(),
  stack: z.string().nullable(),
  createdAt: z.string(),
});
export type HookAttempt = z.infer<typeof hookAttemptSchema>;

export const hookRunSchema = z.object({
  id: z.string(),
  eventId: z.string(),
  event: appEventNameSchema,
  hook: z.string(),
  status: z.enum(hookRunStatuses),
  /** Sent from Send a test event, or `pnpm hooks:fire`. */
  test: z.boolean(),
  /** Made by replaying the event from the outbox (part B). */
  replay: z.boolean(),
  /** A worker holds it right now. */
  running: z.boolean(),
  attemptCount: z.number().int(),
  nextAttemptAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
  createdAt: z.string(),
});
export type HookRun = z.infer<typeof hookRunSchema>;

export const hookRunDetailSchema = hookRunSchema.extend({
  /** Admins only; null for viewers. */
  payload: z.record(z.string(), z.unknown()).nullable(),
  occurredAt: z.string(),
  attempts: z.array(hookAttemptSchema),
  /** Whether Retry now is open: not succeeded, not held, under the limit. */
  canRetry: z.boolean(),
  /**
   * The event is raised once for what it's about (a first payment, once
   * per organisation), so its hooks may expect never to run twice.
   */
  once: z.boolean(),
});
export type HookRunDetail = z.infer<typeof hookRunDetailSchema>;

export const hookRunListSchema = z.object({ runs: z.array(hookRunSchema) });
export type HookRunList = z.infer<typeof hookRunListSchema>;

export const registeredHookSchema = z.object({
  event: appEventNameSchema,
  name: z.string(),
  timeoutMs: z.number().int(),
  lastRun: z
    .object({
      id: z.string(),
      status: z.enum(hookRunStatuses),
      at: z.string(),
    })
    .nullable(),
  /** Runs that gave up in the last 7 days. */
  failures: z.number().int(),
});
export type RegisteredHook = z.infer<typeof registeredHookSchema>;

export const guardRunSchema = z.object({
  id: z.string(),
  guard: z.enum(guardNames),
  outcome: z.enum(["refused", "failed"]),
  /** What the person was shown. */
  message: z.string(),
  /** Admins only: the real error, and what the guard was given. */
  error: z.string().nullable(),
  input: z.record(z.string(), z.unknown()).nullable(),
  durationMs: z.number().int(),
  createdAt: z.string(),
});
export type GuardRun = z.infer<typeof guardRunSchema>;

/* Agent tools in code (part C1) ------------------------------------------ */

/**
 * Every agent tool in apps/server/src/app/index.ts starts with this and
 * none of the starter's ever does, so a tool of yours can't shadow or
 * replace one of the starter's, now or after an update.
 */
export const appToolPrefix = "app_";
export const appToolNameSchema = z.string().regex(
  // The rule blocks from code are named by (PRD 105, part C2).
  appBlockKeyPattern,
  "Name it app_ and then snake_case, like app_weekly_sign_ups",
);

/** A tool registered in code, as Admin → Developers lists it. */
export const appToolSummarySchema = z.object({
  name: z.string(),
  title: z.string(),
  description: z.string(),
  audience: agentToolAudienceSchema,
  /** False for a tool marked read-only (`readOnlyHint`). */
  writes: z.boolean(),
  timeoutMs: z.number().int(),
});
export type AppToolSummary = z.infer<typeof appToolSummarySchema>;

/**
 * A page-editor block registered in code (PRD 105, part C2), as Admin →
 * Developers lists it, with the pages holding it (draft or published). A
 * block pages still hold that's no longer in code is listed too, with
 * `inCode` false, its name as its title and no props.
 */
export const appBlockSummarySchema = z.object({
  name: z.string(),
  title: z.string(),
  description: z.string(),
  props: z.array(
    z.object({ key: z.string(), label: z.string(), kind: z.string() }),
  ),
  inCode: z.boolean(),
  /** Up to `appBlockPagesListed`, by title; `pageCount` counts them all. */
  pages: z.array(
    z.object({ id: z.string(), title: z.string(), path: z.string() }),
  ),
  pageCount: z.number().int(),
});
export type AppBlockSummary = z.infer<typeof appBlockSummarySchema>;
export const appBlockPagesListed = 20;

export const developersOverviewSchema = z.object({
  events: z.array(
    z.object({
      name: appEventNameSchema,
      label: z.string(),
      sentWhen: z.string(),
      webhook: z.boolean(),
      hooks: z.array(registeredHookSchema),
    }),
  ),
  guards: z.array(
    z.object({
      name: z.enum(guardNames),
      label: z.string(),
      input: z.string(),
      registered: z.boolean(),
      timeoutMs: z.number().int(),
      refusals: z.number().int(),
      failures: z.number().int(),
      recent: z.array(guardRunSchema),
    }),
  ),
  /** The agent tools in code (part C1), by name. */
  tools: z.array(appToolSummarySchema),
  blocks: z.array(appBlockSummarySchema),
});
export type DevelopersOverview = z.infer<typeof developersOverviewSchema>;

export const hookRunQuerySchema = z.object({
  event: appEventNameSchema.optional(),
  hook: z.string().max(200).optional(),
  status: z.enum(hookRunStatuses).optional(),
});
export type HookRunQuery = z.infer<typeof hookRunQuerySchema>;

export const hookTestInputSchema = z.object({ event: appEventNameSchema });
export const hookTestResultSchema = z.object({
  eventId: z.string(),
  runs: z.array(hookRunSchema),
});
export type HookTestResult = z.infer<typeof hookTestResultSchema>;

/* The outbox and replays (part B) ---------------------------------------- */

/**
 * An event as the outbox holds it, with how each of its consumers did:
 * hooks' runs, outbound webhooks' deliveries (part B2) and the automations
 * that reacted to it.
 */
export const outboxEventSchema = z.object({
  id: z.string(),
  name: appEventNameSchema,
  occurredAt: z.string(),
  test: z.boolean(),
  /** Its hooks' runs by status, replays included. */
  runs: z.object({
    pending: z.number().int(),
    succeeded: z.number().int(),
    failed: z.number().int(),
  }),
  /** Its webhook deliveries by status, replays included. */
  deliveries: z.object({
    pending: z.number().int(),
    delivered: z.number().int(),
    failed: z.number().int(),
  }),
  /** Automation runs that reacted to it (a publish notification). */
  automations: z.number().int(),
  /** Runs and deliveries made by replaying it. */
  replays: z.number().int(),
  /**
   * Raised once for what it's about (a first payment, once per
   * organisation), so its hooks may expect never to run twice.
   */
  once: z.boolean(),
});
export type OutboxEvent = z.infer<typeof outboxEventSchema>;
export const outboxEventListSchema = z.object({
  events: z.array(outboxEventSchema),
});
export type OutboxEventList = z.infer<typeof outboxEventListSchema>;
export const outboxQuerySchema = z.object({
  event: appEventNameSchema.optional(),
});
export type OutboxQuery = z.infer<typeof outboxQuerySchema>;
/**
 * Replaying an event, as the admin confirmed it (part B2): the hooks and
 * the integrations' ids the confirmation named. The server refuses (409)
 * if what it would send to has changed since.
 */
export const hookReplayRequestSchema = z.object({
  hooks: z.array(z.string().max(200)).max(200),
  endpoints: z.array(z.string().max(200)).max(200),
});
export type HookReplayRequest = z.infer<typeof hookReplayRequestSchema>;
/**
 * Replaying an event: the new runs, one per hook registered for it now,
 * and how many webhook deliveries it queued, one per integration that got
 * it the first time and still hears it (part B2).
 */
export const hookReplayResultSchema = hookTestResultSchema.extend({
  deliveries: z.number().int(),
});
export type HookReplayResult = z.infer<typeof hookReplayResultSchema>;

/* Scheduled jobs (part B) ------------------------------------------------ */

export const jobLimits = {
  /** A job's time limit: the same rules as a hook's. */
  defaultTimeoutMs: hookLimits.defaultTimeoutMs,
  minTimeoutMs: hookLimits.minTimeoutMs,
  maxTimeoutMs: hookLimits.maxTimeoutMs,
  /** How often each server looks for a job that's due. */
  checkEveryMs: 15_000,
  /** Runs the log lists at once. */
  recentRuns: 50,
  failureWindowDays: hookLimits.failureWindowDays,
  /** Days a run stays in the log. */
  retentionDays: hookLimits.retentionDays,
  /**
   * A server finding another schedule for a job takes it back after this
   * long (at once if it was written before the server started).
   */
  scheduleHealMs: 5 * 60_000,
} as const;

export const jobRunStatuses = [
  "running",
  "succeeded",
  "failed",
  "timed_out",
] as const;
export type JobRunStatus = (typeof jobRunStatuses)[number];

export const jobRunSchema = z.object({
  id: z.string(),
  job: z.string(),
  status: z.enum(jobRunStatuses),
  /** Run now in Admin → Developers, or `pnpm jobs:run`, not the schedule. */
  manual: z.boolean(),
  /** The due time it ran for; when it was asked for, for a manual run. */
  dueAt: z.string(),
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
  durationMs: z.number().int().nullable(),
  /** Admins only; null for viewers. */
  error: z.string().nullable(),
  stack: z.string().nullable(),
  /**
   * Its code is still going after its time limit: the job stays held, so
   * nothing starts a second copy, until it ends or its lease runs out.
   */
  stillGoing: z.boolean(),
});
export type JobRun = z.infer<typeof jobRunSchema>;
export const jobRunListSchema = z.object({ runs: z.array(jobRunSchema) });
export type JobRunList = z.infer<typeof jobRunListSchema>;

export const appJobSchema = z.object({
  name: z.string(),
  cron: z.string(),
  timeZone: z.string(),
  /** The schedule in plain words: "At 03:00 (UTC)". */
  schedule: z.string(),
  timeoutMs: z.number().int(),
  /**
   * When it next falls due; null while the database has another server's
   * schedule for it.
   */
  nextRunAt: z.string().nullable(),
  /**
   * The schedule the database has when it isn't this server's: another
   * server (an older or newer deploy) wrote it. This server doesn't run
   * the job until it takes the schedule back.
   */
  scheduleMismatch: z
    .object({ cron: z.string(), timeZone: z.string() })
    .nullable(),
  /** A server is running it right now. */
  running: z.boolean(),
  lastRun: z
    .object({
      id: z.string(),
      status: z.enum(jobRunStatuses),
      manual: z.boolean(),
      at: z.string(),
    })
    .nullable(),
  /** Runs that failed or timed out in the last 7 days. */
  failures: z.number().int(),
});
export type AppJob = z.infer<typeof appJobSchema>;
export const appJobListSchema = z.object({ jobs: z.array(appJobSchema) });
export type AppJobList = z.infer<typeof appJobListSchema>;
export const jobRunQuerySchema = z.object({
  job: z.string().max(100).optional(),
  status: z.enum(jobRunStatuses).optional(),
});
export type JobRunQuery = z.infer<typeof jobRunQuerySchema>;

/** Runtime health snapshot for one periodic background server task (PRD 163). */
export const backgroundWorkerSchema = z.object({
  name: z.string(),
  intervalMs: z.number().int().positive(),
  overlap: z.enum(["skip", "allow"]),
  running: z.boolean(),
  runCount: z.number().int().nonnegative(),
  errorCount: z.number().int().nonnegative(),
  lastRunAt: z.string().nullable(),
  lastDurationMs: z.number().int().nonnegative().nullable(),
  /** Admins only; null for viewers or when healthy. */
  lastError: z.string().nullable(),
});
export type BackgroundWorker = z.infer<typeof backgroundWorkerSchema>;
export const backgroundWorkerListSchema = z.object({
  workers: z.array(backgroundWorkerSchema),
});
export type BackgroundWorkerList = z.infer<typeof backgroundWorkerListSchema>;
