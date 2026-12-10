/*
 * Automations' emails to people (PRD 123, part A): one email step rendered
 * for one person through the newsletter's renderer, in the email brand
 * (PRD 145), without its headline, with a footer saying why it came and a
 * one-click unsubscribe. The link signs the step's row (`automation_flow_steps`), so an unsubscribe knows
 * which email it came from, and the address, so it still works once the
 * automation (and that row) is deleted. Part B adds an open pixel, signed
 * for opens alone, so a branch can ask whether an email was opened.
 *
 * An abandoned checkout's emails (PRD 151) have two values of their own:
 * `{{url}}`, its resume link, and the message block's words (the cart's
 * lines, total and code), which the server writes for each email.
 */
import {
  checkoutEmailButton,
  type EmailCardData,
  type EmailDesign,
  type EmailFrame,
  type EmailTree,
  escapeInlineMarkdown,
  fillEmail,
  fillEmailTree,
  fillFirstName,
  mapEmailTreeText,
} from "@repo/contracts";
import { renderNewsletterEmail } from "@repo/emails";
import { signatureMatches, signatureOf } from "../community/signature.js";
import { currentEmailDesign } from "../email/brand.js";
import { emailCardsFor } from "../email/cards.js";
import type { OutgoingEmail } from "../email/transport.js";

const encode = (value: string) => Buffer.from(value).toString("base64url");
const decode = (value: string) => Buffer.from(value, "base64url").toString();
const purpose = "automation-email";
const openPurpose = "automation-open";

/**
 * The token in an automation email's unsubscribe link: the step it sent
 * and the address it went to.
 */
export function flowEmailToken(
  secret: string,
  stepRowId: string,
  email: string,
) {
  const signed = `${stepRowId}\n${email}`;
  return `${encode(signed)}.${signatureOf(secret, purpose, signed)}`;
}

/** The step row and address a link was made for; null if it isn't one. */
export function readFlowEmailToken(secret: string, token: string) {
  const [body, given, extra] = token.split(".");
  if (!body || !given || extra !== undefined) return null;
  const signed = decode(body);
  const [stepRowId, email, more] = signed.split("\n");
  if (!stepRowId || !email?.includes("@") || more !== undefined) return null;
  return signatureMatches(given, signatureOf(secret, purpose, signed))
    ? { stepRowId, email }
    : null;
}

/** The token in an email's open pixel: its step row, signed for opens. */
export function flowOpenToken(secret: string, stepRowId: string) {
  return `${encode(stepRowId)}.${signatureOf(secret, openPurpose, stepRowId)}`;
}

/** The step row an open pixel was made for; null if it isn't one. */
export function readFlowOpenToken(secret: string, token: string) {
  const [body, given, extra] = token.replace(/\.gif$/, "").split(".");
  if (!body || !given || extra !== undefined) return null;
  const stepRowId = decode(body);
  return stepRowId &&
    signatureMatches(given, signatureOf(secret, openPurpose, stepRowId))
    ? stepRowId
    : null;
}

export type FlowEmailLinks = { page: string; oneClick: string; open: string };

/** The unsubscribe page, one-click address and open pixel for a sent step. */
export function flowEmailLinks(
  origin: string,
  secret: string,
  stepRowId: string,
  email: string,
): FlowEmailLinks {
  const token = encodeURIComponent(flowEmailToken(secret, stepRowId, email));
  return {
    page: `${origin}/email/automations?token=${token}`,
    oneClick: `${origin}/api/automations/unsubscribe/one-click?token=${token}`,
    open: `${origin}/api/automations/open/${flowOpenToken(secret, stepRowId)}.gif`,
  };
}

/** One email step for one person, ready for the newsletter's transport. */
export async function renderFlowEmail(input: {
  step: {
    subject: string;
    preheader: string;
    body: string;
    /** Built in Design (PRD 146): drawn in place of the body. */
    design?: EmailTree | null;
  };
  name: string | null;
  to: string;
  from: string;
  siteName: string;
  origin: string;
  postalAddress: string;
  /** Null for an admin's test, which has no step row to unsubscribe from. */
  links: FlowEmailLinks | null;
  /** The brand's design now, unless given. */
  design?: EmailDesign;
  /** Its cards (PRD 145, part B), looked up now unless given. */
  cards?: Record<string, EmailCardData>;
  /**
   * An abandoned checkout's resume link and message block (PRD 151). An
   * email written as words, with no design, gets the message after them,
   * and the link too when they don't use `{{url}}`.
   */
  values?: { url: string; message: string };
}): Promise<OutgoingEmail> {
  const subject = fillFirstName(input.step.subject, input.name);
  const values = input.values;
  const linked = (text: string) =>
    values ? text.replaceAll("{{url}}", values.url) : text;
  const design = input.step.design
    ? mapEmailTreeText(input.step.design, (text) =>
        fillFirstName(text, input.name),
      )
    : null;
  const body = linked(fillFirstName(input.step.body, input.name));
  const frame: EmailFrame = {
    siteName: input.siteName,
    origin: input.origin,
    webUrl: null,
    upgradeUrl: input.origin,
    postalAddress: input.postalAddress,
    lifecycle: {
      reason: input.links
        ? `You're getting this because of your account with ${input.siteName}, or something you signed up for there.`
        : "This is a test of an automation's email. Its unsubscribe link does nothing.",
      pixel: !!input.links,
    },
    design: input.design ?? (await currentEmailDesign()),
  };
  const rendered = await renderNewsletterEmail(
    {
      title: subject,
      subtitle: "",
      cover: null,
      body:
        values && !design
          ? [
              body,
              // Its lines keep their breaks in the body's Markdown.
              values.message.replace(/([^\n])\n(?!\n)/g, "$1  \n"),
              input.step.body.includes("{{url}}")
                ? ""
                : `[${checkoutEmailButton}](${values.url})`,
            ]
              .filter(Boolean)
              .join("\n\n")
          : body,
      paidBody: "",
      access: null,
      preheader: fillFirstName(input.step.preheader, input.name),
      authors: [],
      // The design's words carry the first name as the body's do, and an
      // abandoned checkout's link where `{{url}}` is.
      design:
        design && values
          ? fillEmailTree(design, (value, kind) =>
              kind === "markdown"
                ? value.replaceAll("{{url}}", escapeInlineMarkdown(values.url))
                : linked(value),
            )
          : design,
      message: values?.message ?? null,
      cards:
        input.cards ??
        (await emailCardsFor([input.step.body], input.step.design)),
    },
    "full",
    frame,
  );
  const unsubscribe = input.links?.page ?? `${input.origin}/email/automations`;
  const filled = fillEmail(rendered, {
    link: (index) => rendered.links[index] ?? input.origin,
    unsubscribe,
    preferences: unsubscribe,
    // An automation's email never carries a poll.
    vote: () => input.origin,
    pixel: input.links?.open ?? "",
  });
  return {
    from: input.from,
    to: input.to,
    subject: input.links ? subject : `[Test] ${subject}`,
    html: filled.html,
    text: filled.text,
    headers: input.links
      ? {
          "List-Unsubscribe": `<${input.links.oneClick}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        }
      : {},
    stream: "newsletter",
  };
}
