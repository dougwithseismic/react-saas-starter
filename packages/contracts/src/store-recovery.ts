/*
 * Win back abandoned checkouts (PRD 151). A store checkout that expired
 * unpaid is kept for the people who may be emailed about it (they ticked
 * Stripe's promotional-email box, or they're a newsletter subscriber who
 * agreed to marketing), and the `checkout_abandoned` trigger starts them on
 * an automation. Its emails carry a resume link, good once for 30 days,
 * that fills the cart again from the order's lines at today's prices, and
 * may carry a single-use code. Paid through a link, an order is recovered:
 * Admin → Store → Orders counts those and their revenue.
 *
 * The emails are automation emails with two values of their own, as an
 * account email has: `{{url}}`, the resume link (the "Return to your cart"
 * button), and the message block, which the server writes for each email
 * (the lines, the total, and the code when the step makes one).
 */
import { z } from "zod";
import {
  type EmailTree,
  type EmailTreeSlots,
  emailTreeBuilder,
  emailTreeRoot,
} from "./email-builder.js";
import { escapeInlineMarkdown } from "./inline-markdown.js";
import { formatPrice } from "./store.js";

export const recoveryLimits = {
  /** Days a resume link (and the code made with it) lasts. */
  linkDays: 30,
  /** Someone starts an abandoned-checkout automation once in this many days. */
  runDays: 7,
  /** The percentage a step's code takes off. */
  percentOff: { min: 1, max: 90 },
  /** Orders → Recovered counts this many days back. */
  summaryDays: 30,
  /** Abandoned checkouts listed on the Orders page. */
  recent: 5,
} as const;

/** The resume page: /checkout/resume/<token> (under the app's /checkout). */
export const checkoutResumePath = "/checkout/resume";

/** Why someone may be asked back: the box at checkout, or the newsletter. */
export const recoveryConsents = ["checkout", "subscriber"] as const;
export type RecoveryConsent = (typeof recoveryConsents)[number];

/** The values an abandoned checkout's email may use. */
export const checkoutEmailSlots: EmailTreeSlots = {
  variables: ["first_name", "url", "body"],
  required: [],
};

/** The resume link's button: what the canvas shows the slot as. */
export const checkoutEmailButton = "Return to your cart";

/* The message ----------------------------------------------------------- */

export type RecoveryMessageLine = {
  title: string;
  variantTitle: string;
  quantity: number;
  /** The line's total at today's price; null once it can't be bought. */
  amount: number | null;
};

export type RecoveryMessageCode = {
  code: string;
  percentOff: number;
  expiresAt: Date | string;
};

const dayFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

/** "9 January 2027". */
export const recoveryDate = (value: Date | string) =>
  dayFormat.format(new Date(value));

/**
 * The message block's words for one email, as inline Markdown: the cart's
 * lines and total at today's prices, what the link leaves out (gone or
 * sold out since), and the code when the step made one.
 */
export function checkoutRecoveryMessage(input: {
  lines: readonly RecoveryMessageLine[];
  total: number;
  currency: string;
  code: RecoveryMessageCode | null;
}): string {
  const lines = input.lines.map((line) => {
    const name = line.variantTitle
      ? `${line.title} (${line.variantTitle})`
      : line.title;
    return line.amount === null
      ? `${escapeInlineMarkdown(name)}: can't be bought now, so it's left out`
      : `${line.quantity} × ${escapeInlineMarkdown(name)}: ${formatPrice(line.amount, input.currency)}`;
  });
  // Inline Markdown, a line each: drawn as a text block (DesignedMessage).
  const parts = [
    ["**Your cart**", ...lines].join("\n"),
    `**Total: ${formatPrice(input.total, input.currency)}**`,
  ];
  if (input.code)
    parts.push(
      `The link takes ${input.code.percentOff}% off with the code **${escapeInlineMarkdown(input.code.code)}**, already in your cart when you open it. It works once, until ${recoveryDate(input.code.expiresAt)}.`,
    );
  return parts.join("\n\n");
}

/**
 * What the canvas, a preview and a test show in the message block: an
 * example cart, as an account email's editor shows an example message.
 */
export const checkoutRecoveryExample = {
  lines: [
    {
      title: "Field notebook",
      variantTitle: "Sand",
      quantity: 2,
      amount: 3000,
    },
    {
      title: "The starter course",
      variantTitle: "",
      quantity: 1,
      amount: 4900,
    },
  ],
  total: 7900,
  currency: "usd",
} as const;

/** The example cart's message, with a code when the step makes one. */
export function checkoutExampleMessage(
  percentOff: number | null | undefined,
  now = new Date(),
) {
  return checkoutRecoveryMessage({
    ...checkoutRecoveryExample,
    code: percentOff
      ? {
          code: "COMEBACK-EXAMPLE",
          percentOff,
          expiresAt: new Date(
            now.getTime() + recoveryLimits.linkDays * 24 * 60 * 60 * 1000,
          ),
        }
      : null,
  });
}

/* The ready-made automation's emails ----------------------------------- */

function recoveryDesign(input: {
  heading: string;
  opening: string;
  closing: string;
}): EmailTree {
  const { tree, add, footer } = emailTreeBuilder();
  const section = add("EmailSection", emailTreeRoot);
  add("EmailHeading", section, { text: input.heading });
  add("EmailText", section, { text: input.opening });
  const message = add("EmailMessage", section);
  const button = add("EmailButton", section, {
    label: checkoutEmailButton,
    href: "{{url}}",
  });
  add("EmailText", section, { text: input.closing });
  footer();
  for (const [id, slot] of [
    [message, "body"],
    [button, "url"],
  ] as const) {
    const node = tree[id];
    if (node) node.custom = { slot };
  }
  return tree;
}

/** The first email: the lines, the total and the link. */
export const recoveryFirstDesign = recoveryDesign({
  heading: "You left something in your cart",
  opening:
    "Hi {{first_name}}, your cart is saved just as you left it. Here's what was in it.",
  closing:
    "The link opens your cart again, once, for 30 days. Prices and stock are as they are when you open it.",
});

/** The second: the code when the step makes one, otherwise a reminder. */
export const recoverySecondDesign = recoveryDesign({
  heading: "Your cart is still waiting",
  opening:
    "Hi {{first_name}}, your cart is still saved. If something stopped you, reply and tell us: we read every answer.",
  closing:
    "When you're ready, the button takes you back to checkout with everything in place.",
});

/* The resume page ------------------------------------------------------- */

export const checkoutResumeLineSchema = z.object({
  title: z.string(),
  variantTitle: z.string(),
  image: z.string().nullable(),
  quantity: z.number().int(),
  /** Each, as it's priced today; null once it can't be bought. */
  price: z.number().int().nullable(),
  /** Why it won't come back as it was (gone, sold out, fewer left), or null. */
  note: z.string().nullable(),
});
export type CheckoutResumeLine = z.infer<typeof checkoutResumeLineSchema>;

/**
 * What a resume link opens: the cart as it would come back (`ready`), or
 * why it can't (`used`, `expired`, `missing`, or `bought`: they've placed
 * an order since the checkout it's about).
 */
export const checkoutResumeSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ready"),
    currency: z.string(),
    lines: z.array(checkoutResumeLineSchema),
    /** The code that comes with it, if the email made one. */
    code: z
      .object({ code: z.string(), percentOff: z.number().int() })
      .nullable(),
    expiresAt: z.string(),
  }),
  z.object({ status: z.literal("used") }),
  z.object({ status: z.literal("expired") }),
  z.object({ status: z.literal("missing") }),
  z.object({ status: z.literal("bought") }),
]);
export type CheckoutResume = z.infer<typeof checkoutResumeSchema>;

/** The link taken: the cart is filled; what didn't come back, in words. */
export const checkoutResumedSchema = z.object({
  notices: z.array(z.string()),
});
export type CheckoutResumed = z.infer<typeof checkoutResumedSchema>;

/* Admin → Store → Orders ------------------------------------------------ */

export const orderRecoverySchema = z.object({
  days: z.number().int(),
  /** Checkouts that ended unpaid, once per cart. */
  abandoned: z.number().int(),
  /** Of those, the people who may be asked back. */
  askable: z.number().int(),
  /** Orders paid through a resume link. */
  recovered: z.number().int(),
  /** What they brought, after refunds, by currency. */
  revenue: z.array(
    z.object({ currency: z.string(), amount: z.number().int() }),
  ),
  /** The store's currency, for nothing recovered yet. */
  currency: z.string(),
  /** The newest abandoned checkouts that may be asked back. */
  recent: z.array(
    z.object({
      orderId: z.string(),
      email: z.string(),
      total: z.number().int(),
      currency: z.string(),
      abandonedAt: z.string(),
      /** Their link was opened and paid. */
      recovered: z.boolean(),
    }),
  ),
});
export type OrderRecovery = z.infer<typeof orderRecoverySchema>;

/** On a recovered order's page. */
export const orderRecoveredSchema = z.object({
  /** The abandoned checkout's order it came from. */
  fromOrder: z.object({ id: z.string(), number: z.number().int() }),
  /** When the email with the link went. */
  sentAt: z.string(),
  /** The code that came with it, if any. */
  code: z.string().nullable(),
});
export type OrderRecovered = z.infer<typeof orderRecoveredSchema>;
