import { createMiddleware } from "hono/factory";
import type { AppEnv } from "../lib/context.js";
import type { Logger } from "../lib/logger.js";

// A preview link's token is its whole secret (PRD 81, part B): the shell
// Caddy forwards (/preview/<token>) and the draft it loads
// (/api/preview/<token>) are logged without it, as are a compare share
// link's (PRD 110, part B: /preview/compare/<token>) and a shared email's
// (PRD 146, part C: /preview/email/<token>). So is a product
// feed's (PRD 103): /feeds/<id>/<token>.xml is logged as
// /feeds/<id>/:token.xml. And a member's private podcast feed (PRD 122):
// /newsletter/podcast/<token>.xml and its audio, /newsletter/podcast/
// <token>/<file>. A gift's link (PRD 121) is the secret that redeems it:
// /gift/<token> and /api/gifts/redeem/<token> are logged as :token. So is
// a ticket's (PRD 147): /tickets/<token> and /api/tickets/<token>/…, and
// a waitlist place's; and a door staff link (part C1) keeps only its
// event: /api/door/<event>.<version>.<signature> as /api/door/<event>.:link.
// An abandoned checkout's resume link (PRD 151) refills a cart with its
// code: /checkout/resume/<token> and /api/store/checkout/resume/<token>.
// An after-event feedback link (part C2) is an attendee's: /feedback/<token>
// and /api/event-feedback/<token> are logged as :token. So is an order's
// invoice link (part C3): /invoices/<token> and /api/store/invoices/<token>.
// A booking's link (PRD 153) moves and cancels it and shows the booker's
// name: /bookings/<token> and /api/bookings/<token>/… are logged as :token.
const previewToken = /^(\/api)?\/preview\/(compare\/|email\/)?[^/]+/;
const feedToken = /^\/feeds\/([^/]+)\/[^/]*?(\.(xml|csv|tsv))?$/;
const podcastToken =
  /^\/newsletter\/podcast\/(?!audio\/|artwork\/)[^/]+?(\.xml)?(?=\/|$)/;
const giftToken = /^(\/gift|\/api\/gifts\/redeem)\/[^/]+/;
const ticketToken = /^(\/api)?\/tickets\/(waitlist\/)?[^/]+/;
const doorLink = /^(\/api)?\/door\/([^/.]+)\.[^/]+/;
const resumeToken = /^(\/api\/store)?\/checkout\/resume\/[^/]+/;
const feedbackToken = /^(\/feedback|\/api\/event-feedback)\/[^/]+/;
const bookingToken = /^(\/api)?\/bookings\/[^/]+/;
const invoiceToken = /^(\/invoices|\/api\/store\/invoices)\/[^/]+/;

/** The path as it's logged: a preview link's or a feed's token left out. */
export const loggedPath = (path: string) =>
  path
    .replace(
      previewToken,
      (_, api = "", compare = "") => `${api}/preview/${compare}:token`,
    )
    .replace(
      feedToken,
      (_, id: string, extension = "") => `/feeds/${id}/:token${extension}`,
    )
    .replace(
      podcastToken,
      (_, extension = "") => `/newsletter/podcast/:token${extension}`,
    )
    .replace(giftToken, (_, base: string) => `${base}/:token`)
    .replace(
      ticketToken,
      (_, api = "", waitlist = "") => `${api}/tickets/${waitlist}:token`,
    )
    .replace(
      doorLink,
      (_, api = "", event: string) => `${api}/door/${event}.:link`,
    )
    .replace(resumeToken, (_, api = "") => `${api}/checkout/resume/:token`)
    .replace(feedbackToken, (_, base: string) => `${base}/:token`)
    .replace(bookingToken, (_, api = "") => `${api}/bookings/:token`)
    .replace(invoiceToken, (_, base: string) => `${base}/:token`);

export function requestLog(logger: Logger) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const start = performance.now();
    await next();
    logger.info(
      {
        requestId: c.get("requestId"),
        method: c.req.method,
        path: loggedPath(c.req.path),
        status: c.res.status,
        durationMs: Math.round(performance.now() - start),
      },
      "request completed",
    );
  });
}
