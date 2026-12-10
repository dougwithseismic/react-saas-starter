/*
 * The account emails as code (PRD 116): one React Email template per kind,
 * rendered to HTML and a plain-text part from the same tree, so the two
 * never disagree. The server's sender is the only caller. Each .tsx file
 * names the automatic JSX runtime itself, so the server's test runner and
 * bundler compile it as this package does.
 */
import {
  type EmailBrand,
  type EmailData,
  type EmailKind,
  type EmailTemplateDoc,
  type EmailTree,
  emailTemplateVariables,
  emailVariables,
} from "@repo/contracts";
import type { ComponentType, ReactElement } from "react";
import { createElement } from "react";
import { render, toPlainText } from "react-email";
import { designedAccountWords } from "./account-design.js";
import { editedWords, fill, variableValues } from "./edited.js";
import { LayoutContext, type LayoutMode, withOutlook } from "./layout.js";
import { sampleEventFields } from "./sample-event.js";
import { previewBrand, type TemplateProps } from "./template.js";
import Affiliate, { subject as affiliate } from "./templates/affiliate.js";
import Booking, { subject as booking } from "./templates/booking.js";
import BookingReminder, {
  subject as bookingReminder,
} from "./templates/booking-reminder.js";
import ConfirmSubscription, {
  subject as confirmSubscription,
} from "./templates/confirm-subscription.js";
import Course, { subject as course } from "./templates/course.js";
import Download, { subject as download } from "./templates/download.js";
import Enquiry, { subject as enquiry } from "./templates/enquiry.js";
import Event, { subject as event } from "./templates/event.js";
import EventFollowUp, {
  subject as eventFollowUp,
} from "./templates/event-follow-up.js";
import FormNotification, {
  subject as formNotification,
} from "./templates/form-notification.js";
import FormReply, { subject as formReply } from "./templates/form-reply.js";
import Gift, { subject as gift } from "./templates/gift.js";
import Invitation, { subject as invitation } from "./templates/invitation.js";
import MagicLink, { subject as magicLink } from "./templates/magic-link.js";
import Notice, { subject as notice } from "./templates/notice.js";
import Order, { subject as order } from "./templates/order.js";
import PaywallLink, {
  subject as paywallLink,
} from "./templates/paywall-link.js";
import ResetPassword, {
  subject as resetPassword,
} from "./templates/reset-password.js";
import Review, { subject as review } from "./templates/review.js";
import Ticket, { subject as ticket } from "./templates/ticket.js";
import ToolResult, { subject as toolResult } from "./templates/tool-result.js";
import VerifyEmail, {
  subject as verifyEmail,
} from "./templates/verify-email.js";

type Template = {
  component: ComponentType<TemplateProps> & { PreviewProps?: TemplateProps };
  subject: (props: TemplateProps) => string;
};

export const templates: Record<EmailKind, Template> = {
  resetPassword: { component: ResetPassword, subject: resetPassword },
  verifyEmail: { component: VerifyEmail, subject: verifyEmail },
  invitation: { component: Invitation, subject: invitation },
  magicLink: { component: MagicLink, subject: magicLink },
  affiliate: { component: Affiliate, subject: affiliate },
  notice: { component: Notice, subject: notice },
  confirmSubscription: {
    component: ConfirmSubscription,
    subject: confirmSubscription,
  },
  download: { component: Download, subject: download },
  enquiry: { component: Enquiry, subject: enquiry },
  toolResult: { component: ToolResult, subject: toolResult },
  paywallLink: { component: PaywallLink, subject: paywallLink },
  formNotification: { component: FormNotification, subject: formNotification },
  formReply: { component: FormReply, subject: formReply },
  order: { component: Order, subject: order },
  course: { component: Course, subject: course },
  gift: { component: Gift, subject: gift },
  review: { component: Review, subject: review },
  event: { component: Event, subject: event },
  ticket: { component: Ticket, subject: ticket },
  eventFollowUp: { component: EventFollowUp, subject: eventFollowUp },
  booking: { component: Booking, subject: booking },
  bookingReminder: { component: BookingReminder, subject: bookingReminder },
};

/**
 * An admin's edit of a kind, sent in place of its template: the words they
 * wrote (PRD 116, part B), or the design they built on the canvas (PRD 146,
 * part C), which wins when it has both.
 */
export type EmailEdit = {
  subject: string;
  preview: string;
  content?: EmailTemplateDoc | null;
  design?: EmailTree | null;
};

function inMode(mode: LayoutMode, element: ReactElement) {
  return createElement(LayoutContext.Provider, { value: mode }, element);
}

/**
 * One email of a kind, ready to send: its subject, HTML and text. With an
 * edit, its words and subject replace the template's inside the same frame.
 */
export async function renderEmail(
  kind: EmailKind,
  data: EmailData,
  brand: EmailBrand,
  edit?: EmailEdit | null,
): Promise<{ subject: string; html: string; text: string }> {
  const template = templates[kind];
  const props = { data, brand };
  const element = createElement(template.component, props);
  if (!edit) {
    const html = withOutlook(await render(element));
    return {
      subject: oneLine(template.subject(props)),
      html,
      text: toPlainText(html),
    };
  }
  const values = variableValues(data, brand);
  const preview = oneLine(fill(edit.preview, values));
  const mode: LayoutMode = edit.design
    ? {
        mode: "designed",
        preview,
        ...designedAccountWords(edit.design, data, brand),
      }
    : {
        mode: "edited",
        words: edit.content ? editedWords(edit.content, data, brand) : null,
        preview,
      };
  const html = withOutlook(await render(inMode(mode, element)));
  return {
    subject:
      oneLine(fill(edit.subject, values)) || oneLine(template.subject(props)),
    html,
    text: toPlainText(html),
  };
}

/** Every field as its `{{name}}`, so a template shows where values go. */
const variableData = Object.fromEntries(
  Object.keys(emailVariables).map((name) => [name, `{{${name}}}`]),
) as unknown as EmailData;

/**
 * A kind's template in code as the editor starts from it: its subject and
 * preview line, and its words as plain tags, with `{{name}}` where values go.
 */
export async function templateDefault(kind: EmailKind, origin: string) {
  const template = templates[kind];
  const props = {
    data: variableData,
    brand: { name: "{{siteName}}", origin },
  };
  const seen: Extract<LayoutMode, { mode: "words" }>["seen"] = {};
  const html = await render(
    inMode({ mode: "words", seen }, createElement(template.component, props)),
  );
  return {
    subject: oneLine(template.subject(props)),
    preview: oneLine(seen.preview ?? ""),
    html: html.replace(/^<!DOCTYPE[^>]*>/i, "").trim(),
    /** Why the reader gets it and the footer's links, as the frame draws them. */
    footer: {
      reason: seen.reason ?? "",
      reasonLink: seen.reasonLink ?? true,
      links: seen.links ?? [],
    },
  };
}

/**
 * The values a kind's previews and test sends show, linking to `origin`:
 * an event's email's fields too, from a sample event (PRD 155, part E).
 */
export function sampleData(kind: EmailKind, origin: string): EmailData {
  const sample = templates[kind].component.PreviewProps?.data ?? {
    url: origin,
    name: "Sam",
  };
  const data = JSON.parse(
    JSON.stringify(sample).replaceAll(previewBrand.origin, origin),
  ) as EmailData;
  return emailTemplateVariables[kind].sources?.includes("event")
    ? { ...data, fields: sampleEventFields(origin) }
    : data;
}

/**
 * A subject is one line: a stray newline would end the header. A preview
 * line is one too, and both are capped, however long what filled them
 * (an event's description) was.
 */
export function oneLine(value: string) {
  return value.replace(/\s+/g, " ").trim().slice(0, 300);
}

export { variableValues } from "./edited.js";
export { renderNewsletterEmail } from "./newsletter.js";
