/*
 * The emails an order sends after its confirmation (PRD 93, part C): on its
 * way (with tracking), refunded, and the download links digital items
 * carry. They go through the order template (packages/emails), which
 * shows `subject`, `body` (or `html`) and `url`.
 */
import { escapeHtml, formatPrice } from "@repo/contracts";
import { lineText } from "./cart.js";

type Line = { title: string; variantTitle: string; quantity: number };
export type DownloadLink = { title: string; url: string; expiresAt: Date };

const day = (at: Date) =>
  at.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

/**
 * The download links' part of an email, text and HTML. Where fresh links
 * come from once these expire: the buyer's Account → Orders, or for a
 * buyer who checked out signed out, a reply to the email (an admin resends
 * them from the order).
 */
export function downloadsPart(links: DownloadLink[], guest = false) {
  if (!links.length) return { body: [] as string[], html: "" };
  const until = day(
    new Date(Math.min(...links.map((link) => link.expiresAt.getTime()))),
  );
  const fresh = guest
    ? "reply to this email for fresh ones after that"
    : "your account's orders page always has fresh ones";
  return {
    body: [
      "",
      `Your downloads (the links work until ${until}; ${fresh}):`,
      ...links.map((link) => `${link.title}: ${link.url}`),
    ],
    html: [
      `<p>Your downloads. The links work until ${escapeHtml(until)}; ${escapeHtml(fresh)}.</p>`,
      "<ul>",
      ...links.map(
        (link) =>
          `<li><a href="${escapeHtml(link.url)}">${escapeHtml(link.title)}</a></li>`,
      ),
      "</ul>",
    ].join(""),
  };
}

/** A license key the confirmation lists (PRD 150). */
export type LicenseKeyLine = {
  key: string;
  product: string;
  expiresAt: Date | null;
  activationLimit: number | null;
};

/** "On 3 devices, until 3 March 2027": what a key allows, in words. */
function licenseTerms(line: LicenseKeyLine) {
  const devices =
    line.activationLimit === null
      ? null
      : `on ${line.activationLimit} ${line.activationLimit === 1 ? "device" : "devices"}`;
  const until = line.expiresAt ? `until ${day(line.expiresAt)}` : null;
  return [devices, until].filter(Boolean).join(", ");
}

/**
 * The license keys' part of the confirmation, text and HTML: each key with
 * its product and what it allows, and where to find them again.
 */
export function licenseKeysPart(keys: LicenseKeyLine[], guest = false) {
  if (!keys.length) return { body: [] as string[], html: "" };
  const again = guest
    ? "Keep this email: it's where your keys are."
    : "Your account's orders page always shows them.";
  const heading = keys.length === 1 ? "Your license key" : "Your license keys";
  const label = (line: LicenseKeyLine) => {
    const terms = licenseTerms(line);
    return terms ? `${line.product} (${terms})` : line.product;
  };
  return {
    body: [
      "",
      `${heading} (${again.charAt(0).toLowerCase()}${again.slice(1, -1)}):`,
      ...keys.map((line) => `${label(line)}: ${line.key}`),
    ],
    html: [
      `<p>${heading}. ${escapeHtml(again)}</p>`,
      '<table role="presentation" cellpadding="6" style="border-collapse:collapse;width:100%">',
      ...keys.map(
        (line) =>
          `<tr><td>${escapeHtml(label(line))}</td><td style="text-align:right;font-family:ui-monospace,Menlo,Consolas,monospace;letter-spacing:0.04em;white-space:nowrap">${escapeHtml(line.key)}</td></tr>`,
      ),
      "</table>",
    ].join(""),
  };
}

/** Fresh download links an admin sent for an order. */
export function downloadsEmail(
  order: { number: number },
  name: string,
  links: DownloadLink[],
  guest: boolean,
) {
  const files = downloadsPart(links, guest);
  const line = `Hi ${name}, here are fresh download links for your order #${order.number}.`;
  return {
    subject: `Your downloads for order #${order.number}`,
    body: [line, ...files.body].join("\n"),
    html: `<p>${escapeHtml(line)}</p>${files.html}`,
  };
}

/** "Order #1042 is on its way", with the tracking when there is some. */
export function shippedEmail(
  order: { number: number; items: Line[] },
  name: string,
  tracking: { number: string; url: string },
) {
  const items = order.items.map((item) => lineText(item));
  const trackLine = tracking.number
    ? `Tracking number: ${tracking.number}`
    : null;
  const body = [
    `Good news, ${name}: your order #${order.number} is on its way.`,
    "",
    ...items,
    ...(trackLine ? ["", trackLine] : []),
    ...(tracking.url ? [`Track it: ${tracking.url}`] : []),
  ].join("\n");
  const html = [
    `<p>Good news, ${escapeHtml(name)}: your order #${order.number} is on its way.</p>`,
    `<ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`,
    ...(trackLine ? [`<p>${escapeHtml(trackLine)}</p>`] : []),
    ...(tracking.url
      ? [`<p><a href="${escapeHtml(tracking.url)}">Track your parcel</a></p>`]
      : []),
  ].join("");
  return { subject: `Order #${order.number} is on its way`, body, html };
}

/** "We've refunded £5.00 of order #1042". */
export function refundedEmail(
  order: { number: number; currency: string; total: number },
  amount: number,
  refundedInAll: number,
  name: string,
) {
  const money = (value: number) => formatPrice(value, order.currency);
  const all = refundedInAll >= order.total;
  const line = all
    ? `We've refunded ${money(amount)} for order #${order.number}: the whole order.`
    : `We've refunded ${money(amount)} of order #${order.number}. ${money(refundedInAll)} of ${money(order.total)} has now come back to you.`;
  const timing =
    "It goes back to the card or account you paid with, and usually shows within 5 to 10 working days.";
  return {
    subject: `Refund for order #${order.number}`,
    body: [`Hi ${name},`, "", line, timing].join("\n"),
    html: `<p>Hi ${escapeHtml(name)},</p><p>${escapeHtml(line)}</p><p>${escapeHtml(timing)}</p>`,
  };
}
