// Starting templates for a newsletter post or an automation email (PRD 145,
// part B): six shapes an email commonly takes, written in plain words an
// admin replaces, with the email blocks each one needs. A starter is drawn
// from what the site has, so a digest starts with its latest posts and an
// offer with one of its products.
import { z } from "zod";
import { flowLimits } from "./automation-flows.js";
import {
  type EmailCard,
  emailButtonLine,
  emailCardLine,
} from "./email-blocks.js";
import { type EmailTree, emailTreeSchema } from "./email-builder.js";
import { newsletterLimits } from "./newsletter.js";
import { shopPath } from "./store.js";

export const emailStarterKeys = [
  "announcement",
  "product-update",
  "digest",
  "offer",
  "event",
  "letter",
] as const;
export type EmailStarterKey = (typeof emailStarterKeys)[number];

/** What a starter is drawn from: the site and what it has to show. */
export type EmailStarterContext = {
  siteName: string;
  /** Newest first. */
  posts: { slug: string; title: string }[];
  products: { slug: string; title: string }[];
};

/** An email's words: what a starter fills in and a saved template keeps. */
export type EmailStarterContent = {
  subject: string;
  preheader: string;
  body: string;
  /** A template built in Design (PRD 146): what starting from it copies. */
  design?: EmailTree | null;
};

export type EmailStarter = EmailStarterContent & {
  key: EmailStarterKey;
  name: string;
  description: string;
};

/** Where a placeholder screenshot lives, for the admin to replace. */
export const emailPlaceholderImage = "/email/screenshot-placeholder.png";

const lines = (...parts: (string | false | null | undefined)[]) =>
  parts.filter((part): part is string => typeof part === "string").join("\n\n");

/** Two columns as the editor writes them: each part on lines of its own. */
const columns = (left: string, right: string) =>
  lines(":::columns", left, "+++", right, ":::");

const card = (kind: EmailCard["kind"], item: { slug: string; title: string }) =>
  emailCardLine({ kind, ref: item.slug, label: item.title });

const starters: Record<
  EmailStarterKey,
  {
    name: string;
    description: string;
    build: (context: EmailStarterContext) => EmailStarterContent;
  }
> = {
  announcement: {
    name: "Announcement",
    description: "One piece of news, why it matters and one thing to do.",
    build: ({ siteName }) => ({
      subject: `Big news from ${siteName}`,
      preheader: "One thing changed today, and here's what it means for you.",
      body: lines(
        "Today we're announcing something we've been working on for months.",
        "## What's new",
        "Say what it is in one sentence, then who it's for. Keep it to a short paragraph: the details can live on the site.",
        "## Why it matters",
        "- The first thing it makes easier\n- The second\n- The third",
        emailButtonLine({ label: "See what's new", href: "/" }),
        "Thanks for reading,  \nThe team",
      ),
    }),
  },
  "product-update": {
    name: "Product update",
    description: "What shipped, each with a screenshot beside its words.",
    build: ({ siteName }) => ({
      subject: `What's new in ${siteName}`,
      preheader: "Everything we shipped this month, with pictures.",
      body: lines(
        "Here's everything that shipped this month.",
        "## The first thing",
        columns(
          `![A screenshot of the first thing](${emailPlaceholderImage})`,
          "What it does, in a sentence or two, and where to find it.",
        ),
        "## The second thing",
        columns(
          "What it does, in a sentence or two, and where to find it.",
          `![A screenshot of the second thing](${emailPlaceholderImage})`,
        ),
        "## Smaller fixes",
        "- A fix people asked for\n- Another one",
        "---",
        emailButtonLine({ label: "Read the changelog", href: "/changelog" }),
      ),
    }),
  },
  digest: {
    name: "Digest",
    description: "Your latest posts as cards, with a line on each.",
    build: ({ siteName, posts }) => ({
      subject: `This week at ${siteName}`,
      preheader: "The posts you might have missed.",
      body: lines(
        "Here's what we published recently, in case you missed it.",
        ...(posts.length
          ? posts
              .slice(0, 4)
              .flatMap((post) => [
                card("post", post),
                "Why it's worth reading, in a sentence.",
              ])
          : [
              "Add a card for each post from the editor's + menu: it shows the post's picture, title and summary.",
            ]),
        "---",
        "Know someone who'd like these? Forward this on.",
      ),
    }),
  },
  offer: {
    name: "Offer",
    description: "A discount with its code, what it's on and when it ends.",
    build: ({ products }) => {
      const product = products[0];
      return {
        subject: "20% off, this week only",
        preheader: "Use the code inside before Sunday.",
        body: lines(
          "For one week, everything is 20% off.",
          "> Use the code **SAVE20** at checkout. It ends on Sunday at midnight.",
          product
            ? card("product", product)
            : "Say what the offer is on, and who it's for.",
          emailButtonLine({
            label: "Shop the offer",
            href: product ? shopPath : "/pricing",
          }),
          "The code works once per person and can't be combined with other offers.",
        ),
      };
    },
  },
  event: {
    name: "Event invite",
    description: "When and where, what happens, and a button to sign up.",
    build: ({ siteName }) => ({
      subject: `You're invited: a live session with ${siteName}`,
      preheader: "Thursday at 5pm, online. Save your seat.",
      body: lines(
        "We're holding a live session, and we'd like you to come.",
        columns(
          "**When**  \nThursday at 5pm (London)",
          "**Where**  \nOnline: the link comes when you sign up",
        ),
        "## What happens",
        "- A short tour of what's new\n- Your questions, answered live\n- A recording afterwards for everyone who signs up",
        emailButtonLine({ label: "Save my seat", href: "/" }),
        "Can't make it? Sign up anyway and we'll send you the recording.",
      ),
    }),
  },
  letter: {
    name: "Plain letter",
    description: "Words and nothing else, like a note from a person.",
    build: () => ({
      subject: "A quick note",
      preheader: "",
      body: lines(
        "Hi,",
        "Write this the way you'd write to one person: what happened, what you think, and what you'd like them to do.",
        "Reply to this email if you'd like to talk. I read every reply.",
        "Thanks,  \nYour name",
      ),
    }),
  },
};

/** Every starter, drawn from what the site has. */
export function emailStarters(context: EmailStarterContext): EmailStarter[] {
  return emailStarterKeys.map((key) => {
    const { name, description, build } = starters[key];
    return { key, name, description, ...build(context) };
  });
}

/* Saved templates ------------------------------------------------------ */

export const emailTemplateLimits = {
  name: 80,
  subject: newsletterLimits.subject,
  preheader: newsletterLimits.preheader,
  body: newsletterLimits.body,
  /** Saved templates a site keeps. */
  saved: 200,
} as const;

export const emailSavedTemplateIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,64}$/);

/** A template as an admin saves it: a name, and the email's words. */
export const emailSavedTemplateInputSchema = z.object({
  name: z.string().trim().min(1).max(emailTemplateLimits.name),
  subject: z.string().trim().max(emailTemplateLimits.subject),
  preheader: z.string().trim().max(emailTemplateLimits.preheader),
  body: z.string().max(emailTemplateLimits.body),
  /** Built in Design (PRD 146); left as it is when not sent. */
  design: emailTreeSchema.nullable().optional(),
});
export type EmailSavedTemplateInput = z.infer<
  typeof emailSavedTemplateInputSchema
>;

export const emailSavedTemplateSchema = emailSavedTemplateInputSchema.extend({
  id: emailSavedTemplateIdSchema,
  design: emailTreeSchema.nullable(),
  /** Who saved it last, by name; null once they're gone. */
  updatedBy: z.string().nullable(),
  updatedAt: z.string(),
});
export type EmailSavedTemplate = z.infer<typeof emailSavedTemplateSchema>;

export const emailStarterSchema = z.object({
  key: z.enum(emailStarterKeys),
  name: z.string(),
  description: z.string(),
  subject: z.string(),
  preheader: z.string(),
  body: z.string(),
});

/** What a post or an automation email can start from. */
export const emailTemplateLibrarySchema = z.object({
  starters: z.array(emailStarterSchema),
  saved: z.array(emailSavedTemplateSchema),
});
export type EmailTemplateLibrary = z.infer<typeof emailTemplateLibrarySchema>;

/** A template's words as an automation email takes them, or why it can't. */
export function templateForFlowEmail(
  content: EmailStarterContent,
): EmailStarterContent | { problem: string } {
  if (content.body.length > flowLimits.bodyMax)
    return {
      problem: `It's longer than an automation email can be (${flowLimits.bodyMax.toLocaleString("en")} characters).`,
    };
  return {
    subject: content.subject.slice(0, flowLimits.subjectMax),
    preheader: content.preheader.slice(0, flowLimits.preheaderMax),
    body: content.body,
    // Built in Design (PRD 146): the design comes too, and a template
    // written in Markdown leaves the email written.
    design: content.design ?? null,
  };
}
