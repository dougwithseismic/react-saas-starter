/*
 * A post as an email (PRD 100): what a copy is, the frame it's drawn in,
 * the per-recipient slots and how they're filled, and the pre-send check.
 * The renderer itself is React Email's, in `@repo/emails`
 * (`renderNewsletterEmail`, PRD 145), so a post is drawn in the site's
 * email brand like every other email.
 */
import { z } from "zod";
import { markdownText } from "./answers.js";
import { emailCardsIn, emailPartsOf } from "./email-blocks.js";
import {
  type EmailTree,
  emailTreeCards,
  emailTreePlain,
  emailTreeProblems,
  emailTreeSchema,
} from "./email-builder.js";
import { type EmailCardData, emailCardKey } from "./email-cards.js";
import type { EmailDesign } from "./email-design.js";
import {
  newsletterLimits,
  type PostAccess,
  type PresendIssue,
  postAccessSchema,
} from "./newsletter.js";
import type { PostCover } from "./newsletter-site.js";
import { type PollSettings, pollLimits, pollResultsSchema } from "./polls.js";
import { escapeHtml } from "./seo.js";

/** What a copy is: the whole post, or the free part with the break's call to action. */
export type EmailCopy = "full" | "free";

export type EmailPost = {
  title: string;
  subtitle: string;
  cover: PostCover | null;
  body: string;
  paidBody: string;
  access: PostAccess | null;
  /** The inbox's preview line; empty uses the subtitle. */
  preheader: string;
  authors: string[];
  /**
   * A podcast episode (PRD 122): the email can't play it, so it links to
   * the post's page, whose player (or paywall) the reader gets.
   */
  episode?: { duration: number; paid: boolean } | null;
  /**
   * What the words' cards show (PRD 145, part B), by `emailCardKey`, looked
   * up before drawing. A card that isn't here (a post since unpublished, a
   * product gone) is left out.
   */
  cards?: Record<string, EmailCardData>;
  /**
   * A campaign (PRD 145, part C): its name is only the admin's, so the
   * email has no headline or byline, and its HTML title is `subject`.
   */
  campaign?: boolean;
  /** The subject line, the HTML title of a campaign's email. */
  subject?: string;
  /**
   * A design (PRD 146): its blocks are the email's words, in place of the
   * body; a designed email has no paywall break.
   */
  design?: EmailTree | null;
  /**
   * The design's message block (PRD 151): Markdown the server writes for
   * each email, like an abandoned checkout's cart. Without it, the block
   * draws nothing.
   */
  message?: string | null;
  /** A poll (PRD 120), at the end of what each copy reads. */
  poll?: Pick<
    PollSettings,
    "question" | "answers" | "multiple" | "closesAt" | "results"
  > | null;
};

export type EmailFrame = {
  siteName: string;
  origin: string;
  /** The post on the web, for "Read it on the web"; null for an email-only post. */
  webUrl: string | null;
  /** Where the break's call to action goes. */
  upgradeUrl: string;
  postalAddress: string;
  /** Referrals are on (part B): the footer links to the reader's page. */
  referrals?: boolean;
  /**
   * An email to one person rather than an issue (PRD 123's automations):
   * no headline or byline (and no open pixel unless asked for), the footer
   * says why they're getting it, and it offers only an unsubscribe.
   */
  lifecycle?: {
    reason: string;
    /** An automation's email carries the open pixel too (PRD 123, part B). */
    pixel?: boolean;
  };
  /** The email brand (PRD 145); without one, the template's. */
  design?: EmailDesign;
};

/** The per-recipient parts of a rendered email. */
export const emailSlots = {
  unsubscribe: "%%UNSUBSCRIBE%%",
  preferences: "%%PREFERENCES%%",
  referrals: "%%REFERRALS%%",
  pixel: "%%PIXEL%%",
  link: (index: number) => `%%LINK_${index}%%`,
  /** The poll's nth answer: a one-click vote, signed for the reader. */
  vote: (index: number) => `%%VOTE_${index}%%`,
} as const;

export type RenderedEmail = {
  html: string;
  text: string;
  /** Every distinct link, in order: `%%LINK_<n>%%` is the nth. */
  links: string[];
  images: { src: string; alt: string }[];
  words: number;
};

/** A rendered email for one recipient: its slots filled in. */
export function fillEmail(
  rendered: Pick<RenderedEmail, "html" | "text">,
  values: {
    link: (index: number) => string;
    unsubscribe: string;
    preferences: string;
    /** The reader's referral page; the preferences page without one. */
    referrals?: string;
    /** The poll's nth answer's vote link. */
    vote: (index: number) => string;
    pixel: string;
  },
) {
  const named: Record<string, string> = {
    UNSUBSCRIBE: values.unsubscribe,
    PREFERENCES: values.preferences,
    REFERRALS: values.referrals ?? values.preferences,
    PIXEL: values.pixel,
  };
  const fill = (source: string, html: boolean) =>
    source.replace(
      /%%(LINK_(\d+)|VOTE_(\d+)|UNSUBSCRIBE|PREFERENCES|REFERRALS|PIXEL)%%/g,
      (_, key: string, link?: string, vote?: string) => {
        const value =
          link !== undefined
            ? values.link(Number(link))
            : vote !== undefined
              ? values.vote(Number(vote))
              : (named[key] ?? "");
        return html ? escapeHtml(value) : value;
      },
    );
  return { html: fill(rendered.html, true), text: fill(rendered.text, false) };
}

/** An email filled without an open pixel, with the pixel's empty image taken out. */
export function withoutPixel(html: string) {
  return html.replace(/<img\b[^>]*\bsrc=""[^>]*>/g, "");
}

/**
 * The post editor's draft, for its email preview (PRD 145): drawn by the
 * server in the email brand. Loose on purpose, since a draft mid-typing
 * still previews.
 */
export const newsletterEmailPreviewSchema = z.object({
  post: z.object({
    title: z.string().max(newsletterLimits.title),
    subtitle: z.string().max(newsletterLimits.subtitle),
    cover: z
      .object({ src: z.string().max(1000), alt: z.string().max(300) })
      .nullable(),
    body: z.string().max(newsletterLimits.body),
    paidBody: z.string().max(newsletterLimits.body),
    access: postAccessSchema.nullable(),
    preheader: z.string().max(newsletterLimits.preheader),
    authors: z.array(z.string().max(200)).max(newsletterLimits.authors),
    episode: z
      .object({ duration: z.number().int().min(0), paid: z.boolean() })
      .nullable(),
    poll: z
      .object({
        question: z.string().max(pollLimits.question),
        answers: z
          .array(z.object({ label: z.string().max(pollLimits.answer) }))
          .max(pollLimits.maxAnswers),
        multiple: z.boolean(),
        closesAt: z.string().max(40).nullable(),
        results: pollResultsSchema,
      })
      .nullable(),
    /** A campaign's design (PRD 146), drawn in place of the body. */
    design: emailTreeSchema.nullable().optional(),
    /** A campaign (PRD 145, part C): no headline, its subject the title. */
    campaign: z.boolean().optional(),
    subject: z.string().max(newsletterLimits.subject).optional(),
  }),
  /** The post's page; null for an email-only post. */
  webPath: z.string().max(300).nullable(),
  copy: z.enum(["full", "free"]),
});
export type NewsletterEmailPreview = z.infer<
  typeof newsletterEmailPreviewSchema
>;
export const newsletterEmailHtmlSchema = z.object({ html: z.string() });

/* The pre-send check ---------------------------------------------------- */

/** Phrases spam filters weigh against a message. */
export const spamPhrases = [
  "act now",
  "100% free",
  "risk-free",
  "risk free",
  "no obligation",
  "click here",
  "buy now",
  "order now",
  "limited time offer",
  "urgent",
  "winner",
  "you have been selected",
  "cash bonus",
  "double your",
  "earn money",
  "make money fast",
  "free money",
  "guaranteed",
  "no credit check",
  "lowest price",
  "dear friend",
  "this is not spam",
  "this isn't spam",
  "call now",
  "while supplies last",
  "once in a lifetime",
  "miracle",
] as const;

/**
 * What to fix before a post goes out: errors block the send, warnings
 * don't. Missing alt text, the size against Gmail's clip, mostly images,
 * spammy phrasing, a missing postal address, links the server found
 * broken (`brokenLinks`), email blocks that aren't written right and cards
 * whose post or product isn't there (PRD 145, part B).
 */
export function presendIssues({
  post,
  subject,
  rendered,
  postalAddress,
  brokenLinks = [],
}: {
  post: Pick<EmailPost, "body" | "paidBody" | "cover" | "cards" | "design">;
  subject: string;
  /** The largest copy: the whole post. */
  rendered: Pick<RenderedEmail, "html" | "images" | "words">;
  postalAddress: string;
  brokenLinks?: readonly { url: string; problem: string }[];
}): PresendIssue[] {
  const issues: PresendIssue[] = [];
  if (!postalAddress.trim())
    issues.push({
      kind: "address",
      level: "error",
      message:
        "Add your postal address in Sending settings: the law (CAN-SPAM) and the sending provider require one in every newsletter.",
    });
  const design = post.design ?? null;
  if (design)
    // A design's own checks (PRD 146): empty, a button without a link…
    for (const problem of emailTreeProblems(design))
      issues.push({
        kind: problem.kind,
        level: problem.level,
        message: problem.message,
      });
  else if (!post.body.trim() && !post.paidBody.trim())
    issues.push({
      kind: "content",
      level: "error",
      message: "The post is empty.",
    });

  const missingAlt = rendered.images.filter((image) => !image.alt.trim());
  if (missingAlt.length)
    issues.push({
      kind: "alt",
      level: "warning",
      message: `${missingAlt.length === 1 ? "An image has" : `${missingAlt.length} images have`} no alt text, so readers with images off or using a screen reader miss ${missingAlt.length === 1 ? "it" : "them"}: ${missingAlt
        .slice(0, 3)
        .map((image) => image.src.split("/").pop())
        .join(", ")}.`,
    });

  const bytes = new TextEncoder().encode(rendered.html).length;
  if (bytes > newsletterLimits.clipWarnBytes)
    issues.push({
      kind: "size",
      level: "warning",
      message: `The email is ${Math.round(bytes / 1000)} KB. Gmail clips anything over about 102 KB behind "View entire message", where the unsubscribe link and opens are lost. Shorten it${bytes > newsletterLimits.clipBytes ? " before sending" : ""}.`,
    });

  const imageCount = rendered.images.length;
  if (imageCount > 0 && rendered.words < imageCount * 60)
    issues.push({
      kind: "images",
      level: "warning",
      message: `Mostly images: ${imageCount} ${imageCount === 1 ? "image" : "images"} to ${rendered.words} words. Spam filters and readers with images off see little; aim for at least 60 words an image.`,
    });

  const words = (
    design
      ? `${subject}\n${emailTreePlain(design)}`
      : markdownText(`${subject}\n${post.body}\n${post.paidBody}`)
  ).toLowerCase();
  const found = spamPhrases.filter((phrase) => words.includes(phrase));
  if (found.length)
    issues.push({
      kind: "spam",
      level: "warning",
      message: `Phrasing spam filters weigh against you: ${found.map((phrase) => `"${phrase}"`).join(", ")}.`,
    });
  const letters = subject.replace(/[^a-z]/gi, "");
  if (letters.length >= 4 && letters === letters.toUpperCase())
    issues.push({
      kind: "subject",
      level: "warning",
      message:
        "The subject is in capitals, which reads as shouting and as spam.",
    });
  else if (/!{2,}|\${2,}/.test(subject))
    issues.push({
      kind: "subject",
      level: "warning",
      message: "Repeated ! or $ in the subject reads as spam.",
    });
  if (subject.length > 70)
    issues.push({
      kind: "subject",
      level: "warning",
      message: `The subject is ${subject.length} characters; inboxes cut it at about 60 to 70.`,
    });

  const parts = design ? [] : [post.body, post.paidBody];
  for (const [index, markdown] of parts.entries())
    for (const { line, problem } of emailPartsOf(markdown).problems.slice(0, 3))
      issues.push({
        kind: "content",
        level: "warning",
        message: `${index ? "The paid part's line" : "Line"} ${line} shows as text: ${problem}`,
      });
  if (post.cards) {
    const missing = [
      ...parts.flatMap(emailCardsIn),
      ...emailTreeCards(design),
    ].filter((card) => !post.cards?.[emailCardKey(card)]);
    for (const card of missing.slice(0, 5))
      issues.push({
        kind: "links",
        level: "warning",
        message:
          card.kind === "post"
            ? `The card for the post "${card.label || card.ref}" is left out: no published post on the web has the address ${card.ref}.`
            : `The card for "${card.label || card.ref}" is left out: no product in the shop has the address ${card.ref}.`,
      });
  }

  for (const link of brokenLinks.slice(0, 5))
    issues.push({
      kind: "links",
      level: "warning",
      message: `A link looks broken (${link.problem}): ${link.url}`,
    });
  if (brokenLinks.length > 5)
    issues.push({
      kind: "links",
      level: "warning",
      message: `${brokenLinks.length - 5} more links look broken.`,
    });
  return issues;
}
