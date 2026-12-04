import { z } from "zod";
import {
  type FormField,
  formatFormValue,
  formFieldKeySchema,
} from "./forms.js";
import {
  checkShortText,
  shortMarkdownCap,
  textFormatSchema,
} from "./short-text.js";
import {
  webhookEndpointSchema,
  webhookLimits,
  webhookUrlSchema,
} from "./webhooks.js";

// Form destinations (PRD 74): where a form's submissions go the moment they
// arrive. Webhooks are PRD 67's endpoints limited to the form; the rest are
// kept per form and sent through a small queue with retries, so each answer
// shows where it went.

export const formDestinationKinds = [
  "email",
  "slack",
  "reply",
  "newsletter",
  "download",
  "stock",
] as const;
export type FormDestinationKind = (typeof formDestinationKinds)[number];

export const formDestinationInfo: Record<
  FormDestinationKind,
  { label: string; description: string }
> = {
  email: {
    label: "Email the team",
    description:
      "Each answer in an email, with reply-to set to the person who sent it.",
  },
  slack: {
    label: "Post to Slack",
    description: "A short summary in a channel, with a link to the answer.",
  },
  reply: {
    label: "Reply to the sender",
    description:
      "An email back to whoever filled it in, once spam is ruled out.",
  },
  newsletter: {
    label: "Add to the newsletter",
    description:
      "People who tick your consent box get the double opt-in email.",
  },
  download: {
    label: "Email a download",
    description:
      "Whoever filled it in gets the link to a file from Admin → Audience → Downloads.",
  },
  stock: {
    label: "Tell them when it's back",
    description:
      "Sent from a sold-out product's page, the address gets one email when the product is back in stock.",
  },
};

export const formDestinationLimits = {
  perForm: 10,
  recipients: 10,
  subject: 200,
  body: 5_000,
  // An auto-reply goes to one address at most once per form in this window.
  replyWindowMinutes: 60,
  // Scheduled tries before a delivery is marked failed.
  attempts: 5,
} as const;

const address = z.string().trim().toLowerCase().email("Enter an email address");
const subject = z
  .string()
  .trim()
  .min(1, "Write a subject")
  .max(formDestinationLimits.subject);

export const emailDestinationSchema = z.object({
  kind: z.literal("email"),
  // Every admin's address at send time, so the list stays current.
  admins: z.boolean(),
  to: z.array(address).max(formDestinationLimits.recipients),
  subject,
});
export const slackDestinationSchema = z.object({
  kind: z.literal("slack"),
  // The channel set in Admin → Alerts, or this form's own webhook.
  channel: z.enum(["alerts", "own"]),
  // Left out when editing to keep the saved address.
  url: webhookUrlSchema.optional(),
});
export const replyDestinationSchema = z.object({
  kind: z.literal("reply"),
  subject,
  body: z
    .string()
    .trim()
    .min(1, "Write the reply")
    .max(shortMarkdownCap(formDestinationLimits.body)),
  // "markdown" once the reply is formatted (PRD 97 part B): it's sent as
  // HTML too. Absent, plain text as typed.
  format: textFormatSchema.optional(),
});
export const newsletterDestinationSchema = z.object({
  kind: z.literal("newsletter"),
  // The checkbox that says they agreed to email.
  field: formFieldKeySchema,
});
export const downloadDestinationSchema = z.object({
  kind: z.literal("download"),
  // A download's slug (Admin → Audience → Downloads). Empty until one is
  // chosen: a starter's (PRD 95), which can't go live until it is.
  slug: z.string().trim().max(80),
});

/**
 * Back in stock (PRD 95, part C): the product is the page the answer was
 * sent from, and the address the form's email field.
 */
export const stockDestinationSchema = z.object({ kind: z.literal("stock") });

export const formDestinationConfigSchema = z
  .discriminatedUnion("kind", [
    emailDestinationSchema,
    slackDestinationSchema,
    replyDestinationSchema,
    newsletterDestinationSchema,
    downloadDestinationSchema,
    stockDestinationSchema,
  ])
  .superRefine((config, ctx) => {
    if (config.kind === "email" && !config.admins && !config.to.length)
      ctx.addIssue({
        code: "custom",
        message: "Send it to the admins or add an address",
        path: ["to"],
      });
    if (config.kind === "reply")
      checkShortText(
        config.body,
        config.format,
        ctx,
        ["body"],
        formDestinationLimits.body,
      );
  });
export type FormDestinationConfig = z.infer<typeof formDestinationConfigSchema>;
export type FormDestinationConfigInput = z.input<
  typeof formDestinationConfigSchema
>;

export const formDestinationCreateSchema = z.object({
  config: formDestinationConfigSchema,
  enabled: z.boolean().default(true),
});
export type FormDestinationCreate = z.input<typeof formDestinationCreateSchema>;

export const formDestinationUpdateSchema = z
  .object({
    config: formDestinationConfigSchema.optional(),
    enabled: z.boolean().optional(),
  })
  .refine(
    (value) => value.config !== undefined || value.enabled !== undefined,
    {
      message: "Nothing to change",
    },
  );
export type FormDestinationUpdate = z.input<typeof formDestinationUpdateSchema>;

export const formDeliveryStatuses = [
  "pending",
  "sent",
  "failed",
  "skipped",
] as const;
export type FormDeliveryStatus = (typeof formDeliveryStatuses)[number];

/** A Slack address is only ever shown by its host and last characters. */
const savedConfigSchema = z.discriminatedUnion("kind", [
  emailDestinationSchema,
  slackDestinationSchema.omit({ url: true }).extend({
    urlHint: z.string().nullable(),
  }),
  replyDestinationSchema,
  newsletterDestinationSchema,
  downloadDestinationSchema,
  stockDestinationSchema,
]);

export const formDestinationSchema = z.object({
  id: z.string(),
  formId: z.string(),
  enabled: z.boolean(),
  config: savedConfigSchema,
  // The latest send or test: what happened, and why when it didn't go.
  lastStatus: z.enum(["sent", "failed", "skipped"]).nullable(),
  lastError: z.string().nullable(),
  lastAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type FormDestination = z.infer<typeof formDestinationSchema>;

export const formConnectSchema = z.object({
  destinations: z.array(formDestinationSchema),
  // Webhooks that hear this form: its own, and any that hear every form.
  webhooks: z.array(webhookEndpointSchema),
  // What the server can send right now, so the tab can say what's missing.
  setup: z.object({
    email: z.boolean(),
    reply: z.boolean(),
    newsletter: z.boolean(),
    download: z.boolean(),
    // The back in stock email, through the order template (PRD 95, part C).
    stock: z.boolean(),
    alertsChannel: z.boolean(),
  }),
});
export type FormConnect = z.infer<typeof formConnectSchema>;

export const formDestinationTestSchema = z.object({
  status: z.enum(["sent", "failed", "skipped"]),
  error: z.string().nullable(),
  destination: formDestinationSchema,
});
export type FormDestinationTest = z.infer<typeof formDestinationTestSchema>;

export const formWebhookCreateSchema = z.object({
  url: webhookUrlSchema,
  description: z.string().trim().max(webhookLimits.description).default(""),
});
export type FormWebhookCreate = z.input<typeof formWebhookCreateSchema>;

/** Where one submission went: each destination, and each webhook. */
export const formDeliverySchema = z.object({
  id: z.string(),
  kind: z.enum([...formDestinationKinds, "webhook"]),
  label: z.string(),
  status: z.enum(formDeliveryStatuses),
  attempts: z.number().int(),
  error: z.string().nullable(),
  at: z.string(),
  // A failed or skipped destination can be sent again from the inbox.
  retryable: z.boolean(),
});
export type FormDelivery = z.infer<typeof formDeliverySchema>;

export const formDeliveryListSchema = z.object({
  deliveries: z.array(formDeliverySchema),
});
export type FormDeliveryList = z.infer<typeof formDeliveryListSchema>;

type FormTemplateContext = {
  formName: string;
  fields: FormField[];
  answers: Record<string, unknown>;
};

/**
 * Fills `{{key}}` with that field's answer as people read it, and `{{form}}`
 * with the form's name. Unknown keys become empty, so a renamed field never
 * leaves braces in an email. `encode`, when given, runs on each value.
 */
export function fillFormTemplate(
  template: string,
  {
    formName,
    fields,
    answers,
    encode,
  }: FormTemplateContext & { encode?: (value: string) => string },
) {
  return template.replace(/\{\{\s*([a-zA-Z0-9_-]+)\s*\}\}/g, (_, key) => {
    const field = fields.find((item) => item.key === key);
    const value =
      key === "form"
        ? formName
        : field
          ? formatFormValue(field, answers[key])
          : "";
    return encode ? encode(value) : value;
  });
}

/**
 * A link's address with its merge tags filled (`?email={{email}}`), as a
 * plain auto-reply fills them anywhere. Each value is URL-encoded, so an
 * answer is only ever part of the address and can't change where it goes:
 * `{{website}}` answered "javascript:…" isn't a scheme, and the link keeps
 * only its words. Tags written URL-encoded (`%7B%7Bemail%7D%7D`) count.
 */
export function fillFormAddress(address: string, context: FormTemplateContext) {
  return fillFormTemplate(
    address.replace(/%7B%7B/gi, "{{").replace(/%7D%7D/gi, "}}"),
    { ...context, encode: encodeURIComponent },
  );
}

/** The answers as "Label: value" lines, skipping empty ones. */
export function formAnswerLines(
  fields: FormField[],
  answers: Record<string, unknown>,
) {
  return fields
    .map((field) => {
      const value = formatFormValue(field, answers[field.key]);
      return value ? `${field.label}: ${value}` : null;
    })
    .filter((line): line is string => line !== null);
}

/** How a destination reads in a list: "Email to admins", "Slack · alerts". */
export function formDestinationLabel(config: FormDestination["config"]) {
  switch (config.kind) {
    case "email": {
      const to = config.to.length;
      if (config.admins)
        return to ? `Email to admins and ${to} more` : "Email to admins";
      return to === 1 ? `Email to ${config.to[0]}` : `Email to ${to} people`;
    }
    case "slack":
      return config.channel === "alerts"
        ? "Slack · alerts channel"
        : `Slack · ${config.urlHint ?? "own channel"}`;
    case "reply":
      return "Reply to the sender";
    case "newsletter":
      return "Add to the newsletter";
    case "download":
      return config.slug
        ? `Email the download “${config.slug}”`
        : "Email a download";
    case "stock":
      return "Email them when it's back in stock";
  }
}
