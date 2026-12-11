import { z } from "zod";

// Analytics and events (PRD 31). Every event the product sends is named here,
// once: the server's capture, the browser's track, the ingest endpoint, the
// admin screens and experiment goals all read this registry.

export const analyticsLimits = {
  // Events kept before the daily prune deletes them.
  retentionDays: 400,
  // Events the browser sends in one request.
  batch: 20,
  // A browser session ends after this long without an event (GA4's rule).
  sessionIdleMinutes: 30,
  // Visible time on a page before it counts as engaged.
  engagedSeconds: 10,
  // Longest string a property, path or address keeps.
  text: 300,
  // Steps one goal can combine.
  goalSteps: 5,
  // Visitors a measured baseline needs before it is trusted.
  baselineMinVisitors: 100,
  // The window a baseline is measured over.
  baselineDays: 28,
} as const;

export const analyticsWindows = [7, 30, 90] as const;
export const analyticsWindowSchema = z.coerce
  .number()
  .refine((days) => (analyticsWindows as readonly number[]).includes(days))
  .transform((days) => days as AnalyticsWindow)
  .catch(30);
export type AnalyticsWindow = (typeof analyticsWindows)[number];

export const analyticsCategories = {
  site: "Site",
  account: "Accounts",
  organization: "Organisations",
  billing: "Billing",
  affiliate: "Affiliates",
  audience: "Audience",
  form: "Forms",
  course: "Courses",
  store: "Store",
  booking: "Bookings",
  event: "Events",
  newsletter: "Newsletter",
  community: "Community",
  support: "Support",
  gift: "Gifts",
} as const;
export type AnalyticsCategory = keyof typeof analyticsCategories;

type Definition = {
  label: string;
  description: string;
  source: "client" | "server";
  category: AnalyticsCategory;
  // Whether an experiment can count it as a conversion.
  goal: boolean;
  // What a goal step can narrow it by: the page's path, or the property of
  // that name (the link's address, the form, PRD 73, the overlay, PRD 79).
  goalFilter?: "path" | "href" | "form" | "overlay";
  // Properties kept with the event. Anything else is dropped.
  properties: readonly string[];
};

const money = ["organizationId", "plan", "currency", "amount"] as const;

/** The campaign tags a landing address can carry, kept with the first page view. */
export const utmKeys = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
] as const;
export type UtmKey = (typeof utmKeys)[number];

/**
 * The visit a checkout started in (PRD 147, part C3): the referrer it
 * arrived with and its campaign tags, kept on the order for where its
 * sales came from. The browser's own record of the visit.
 */
export const checkoutVisitSchema = z.object({
  referrer: z.string().max(2000).nullable(),
  utm: z.partialRecord(z.enum(utmKeys), z.string().max(200)),
});
export type CheckoutVisit = z.infer<typeof checkoutVisitSchema>;

export const analyticsEvents = {
  // Browser: the site and the app.
  page_viewed: {
    label: "Viewed a page",
    description: "A visitor opened a page. Sent once per address change.",
    source: "client",
    category: "site",
    goal: true,
    goalFilter: "path",
    // The campaign tags of the address the visitor arrived on, first view
    // only, and which ad network's click id it carried (`click_id`: the
    // parameter's name, never its value; PRD 103, part B).
    properties: [...utmKeys, "click_id"],
  },
  page_engaged: {
    label: "Stayed on a page",
    description:
      "The page was visible for 10 seconds. Sent at most once per page view; a session with one is not a bounce.",
    source: "client",
    category: "site",
    goal: true,
    goalFilter: "path",
    properties: [],
  },
  // PRD 141: keeps a reader on one page "on the site now" in Admin → Live.
  engagement: {
    label: "Still on the page",
    description:
      "The page has stayed visible another minute. Sent at most once a minute while the tab is visible, never from a hidden one.",
    source: "client",
    category: "site",
    goal: false,
    properties: [],
  },
  link_clicked: {
    label: "Clicked a link",
    description:
      "A visitor followed a link or button with an address, on the site or away from it.",
    source: "client",
    category: "site",
    goal: true,
    goalFilter: "href",
    properties: ["href", "external"],
  },
  auth_flow_completed: {
    label: "Finished an auth form",
    description:
      "Sign-in, sign-up, a reset request or a reset finished in the browser.",
    source: "client",
    category: "account",
    goal: false,
    // method: email, passkey, google, github, two-factor or backup-code.
    properties: ["action", "method"],
  },
  magic_link_requested: {
    label: "Asked for a sign-in link",
    description: "The sign-in page emailed a magic link.",
    source: "client",
    category: "account",
    goal: false,
    properties: [],
  },
  onboarding_step_completed: {
    label: "Finished an onboarding step",
    description:
      "A step of first-run onboarding was done: about, workspace or invite.",
    source: "client",
    category: "account",
    goal: false,
    // role: what they said they do; choice: joined, existing or created.
    properties: ["step", "role", "choice", "invited"],
  },
  onboarding_completed: {
    label: "Finished onboarding",
    description: "The last onboarding step was reached and saved.",
    source: "client",
    category: "account",
    goal: true,
    properties: [],
  },
  two_factor_enabled: {
    label: "Turned on two-factor",
    description: "Two-factor was confirmed with a code on the account page.",
    source: "client",
    category: "account",
    goal: false,
    properties: [],
  },
  account_deleted: {
    label: "Deleted their account",
    description: "The user deleted their own account.",
    source: "client",
    category: "account",
    goal: false,
    properties: [],
  },
  organisation_created: {
    label: "Created a workspace",
    description:
      "An organisation was created from onboarding or the organisation page.",
    source: "client",
    category: "organization",
    goal: true,
    properties: [],
  },
  organisation_switched: {
    label: "Switched workspace",
    description: "The active organisation changed.",
    source: "client",
    category: "organization",
    goal: false,
    properties: [],
  },
  signed_out: {
    label: "Signed out",
    description: "The user signed out in the browser.",
    source: "client",
    category: "account",
    goal: false,
    properties: [],
  },
  account_action_completed: {
    label: "Changed their account",
    description: "Any change on the account page succeeded.",
    source: "client",
    category: "account",
    goal: false,
    properties: [],
  },
  organisation_action_completed: {
    label: "Changed an organisation",
    description: "Any change on the organisation page succeeded.",
    source: "client",
    category: "organization",
    goal: false,
    properties: [],
  },
  billing_plans_viewed: {
    label: "Viewed billing plans",
    description: "The billing page loaded for a signed-in member.",
    source: "client",
    category: "billing",
    goal: true,
    properties: ["plan"],
  },
  affiliate_referral_visit: {
    label: "Arrived through an affiliate",
    description: "The server accepted a ?ref= code on the visit.",
    source: "client",
    category: "affiliate",
    goal: false,
    properties: [],
  },
  affiliate_applied: {
    label: "Applied to the affiliate program",
    description: "An affiliate application was sent.",
    source: "client",
    category: "affiliate",
    goal: true,
    properties: [],
  },
  tool_used: {
    label: "Used a free tool",
    description:
      "A visitor changed an input on a free tool at /tools. Sent once per tool page view, with the tool's slug.",
    source: "client",
    category: "site",
    goal: true,
    goalFilter: "path",
    properties: ["slug"],
  },
  tool_result_emailed: {
    label: "Emailed a tool's result",
    description:
      "A visitor asked a free tool to email them the link to their result. Sent with the tool's slug and whether they also subscribed.",
    source: "client",
    category: "site",
    goal: true,
    goalFilter: "path",
    properties: ["slug", "subscribed"],
  },
  booking_opened: {
    label: "Opened the booking calendar",
    description:
      "A visitor opened a Book a call section's calendar, or its contact fallback when no calendar is set. The slug is the tool's when it was on a tool page.",
    source: "client",
    category: "site",
    goal: true,
    goalFilter: "path",
    properties: ["slug"],
  },
  // Video analytics (PRD 132): the site's player, whatever it wraps.
  video_started: {
    label: "Started a video",
    description:
      "A visitor pressed play on a Video block (a library video, YouTube or Vimeo). Sent once per video per page view, with the video's key.",
    source: "client",
    category: "site",
    goal: true,
    goalFilter: "path",
    properties: ["video"],
  },
  video_progress: {
    label: "Watched part of a video",
    description:
      "A visitor's playing reached 25, 50, 75 or 90% of a video. Sent once per milestone per view, with the video's key and the milestone.",
    source: "client",
    category: "site",
    goal: true,
    goalFilter: "path",
    properties: ["video", "milestone"],
  },
  video_completed: {
    label: "Finished a video",
    description:
      "A visitor played a video to 95% or to its end. Sent once per view, with the video's key.",
    source: "client",
    category: "site",
    goal: true,
    goalFilter: "path",
    properties: ["video"],
  },
  // The audience (PRD 35), sent by the site's forms once the server accepts.
  subscribed: {
    label: "Signed up for email",
    description:
      "A visitor sent an email signup. They count as a subscriber once they confirm.",
    source: "client",
    category: "audience",
    goal: true,
    // source: the block's tag, like footer or home-hero.
    properties: ["source"],
  },
  subscription_confirmed: {
    label: "Confirmed their email",
    description: "A subscriber opened the confirmation link.",
    source: "client",
    category: "audience",
    goal: true,
    properties: [],
  },
  enquiry_sent: {
    label: "Sent an enquiry",
    description: "A visitor sent the contact form.",
    source: "client",
    category: "audience",
    goal: true,
    properties: ["topic"],
  },
  download_requested: {
    label: "Asked for a download",
    description: "A visitor asked for a gated download to be emailed.",
    source: "client",
    category: "audience",
    goal: true,
    // download: the download's slug.
    properties: ["download"],
  },
  // Forms (PRD 73), sent by the Form block with the form's id.
  form_viewed: {
    label: "Saw a form",
    description:
      "A Form block came into view. Sent once per form per page view, with closed when it showed its Closed screen.",
    source: "client",
    category: "form",
    goal: true,
    goalFilter: "form",
    properties: ["form", "closed"],
  },
  form_started: {
    label: "Started a form",
    description:
      "A visitor typed or picked their first answer in a form. Sent once per form per page view.",
    source: "client",
    category: "form",
    goal: true,
    goalFilter: "form",
    properties: ["form"],
  },
  form_step_completed: {
    label: "Finished a form step",
    description:
      "A visitor passed a step of a multi-step form with Next. Sent with the step's id.",
    source: "client",
    category: "form",
    goal: false,
    properties: ["form", "step"],
  },
  // Overlays (PRD 79, part C), by the overlay's id.
  overlay_shown: {
    label: "Saw an overlay",
    description:
      "A modal, drawer or banner opened, on the page it opened on. Sent with what opened it (a link, the page opening, exit, delay, scroll, a section in view, idle, the visit's pages, time on the site, a form sent, a click, its teaser, the address or code), the device and where the visit came from.",
    source: "client",
    category: "site",
    goal: true,
    goalFilter: "overlay",
    properties: ["overlay", "trigger", "path", "device", "source"],
  },
  overlay_closed: {
    label: "Closed an overlay",
    description:
      "A visitor closed an overlay: with its close button, Escape, a click outside, a close link, or by sending its form.",
    source: "client",
    category: "site",
    goal: false,
    properties: ["overlay", "how"],
  },
  overlay_converted: {
    label: "Acted on an overlay",
    description:
      "A visitor sent the form in an overlay or followed a link in it. Sent once per showing, with what opened it, the device and where the visit came from.",
    source: "client",
    category: "site",
    goal: true,
    goalFilter: "overlay",
    properties: ["overlay", "action", "trigger", "device", "source"],
  },
  // Members-only content (PRD 94): a paywall seen and clicked, by the
  // site; the subscription it started is the server's paywall_converted.
  paywall_shown: {
    label: "Saw a paywall",
    description:
      "A visitor without access reached a lock and saw its paywall. Sent once per page view with the paywall, what locked it (the page, its folder, a Locked block or code), the device and where the visit came from.",
    source: "client",
    category: "site",
    goal: true,
    goalFilter: "path",
    properties: ["paywall", "lock", "path", "device", "source"],
  },
  paywall_clicked: {
    label: "Clicked a paywall",
    description:
      "A visitor picked a plan on a paywall, or its Sign in link. Sent with the plan, the device and where the visit came from.",
    source: "client",
    category: "site",
    goal: true,
    goalFilter: "path",
    properties: ["paywall", "target", "plan", "path", "device", "source"],
  },
  // The glossary (PRD 96), by the term's slug.
  glossary_link_clicked: {
    label: "Followed a term link",
    description:
      "A visitor followed a link to a glossary term from a mention on another page, or its definition card's Read more.",
    source: "client",
    category: "site",
    goal: true,
    goalFilter: "path",
    // from: link (the mention itself) or card (its Read more).
    properties: ["term", "from"],
  },
  glossary_searched: {
    label: "Searched the glossary",
    description:
      "A visitor searched the glossary's index. Sent once they stop typing, with the search and how many terms it found.",
    source: "client",
    category: "site",
    goal: false,
    properties: ["q", "results"],
  },
  // Site search, events, newsletter & support soft events (PRD 162).
  site_searched: {
    label: "Searched the site",
    description:
      "A visitor searched the site's search dialog. Sent once they stop typing, with the query and result count.",
    source: "client",
    category: "site",
    goal: false,
    properties: ["q", "results"],
  },
  event_viewed: {
    label: "Viewed an event",
    description:
      "A visitor opened an event page. Sent once per event page view, with the event's id.",
    source: "client",
    category: "event",
    goal: true,
    goalFilter: "path",
    properties: ["event"],
  },
  newsletter_post_viewed: {
    label: "Read a newsletter issue",
    description:
      "A visitor opened a newsletter issue on the web, with the issue's slug and whether it is paid.",
    source: "client",
    category: "newsletter",
    goal: true,
    goalFilter: "path",
    properties: ["post", "paid"],
  },
  newsletter_poll_voted: {
    label: "Voted in a newsletter poll",
    description: "A reader submitted a vote in a newsletter post poll.",
    source: "client",
    category: "newsletter",
    goal: true,
    properties: ["post", "poll"],
  },
  newsletter_podcast_played: {
    label: "Played a podcast episode",
    description: "A listener started playing a newsletter podcast episode.",
    source: "client",
    category: "newsletter",
    goal: true,
    properties: ["post"],
  },
  support_started: {
    label: "Started a support chat",
    description:
      "A visitor or member sent their first message in the support chat.",
    source: "client",
    category: "support",
    goal: true,
    properties: ["surface"],
  },
  support_rated: {
    label: "Rated a support chat",
    description: "A visitor or member rated a resolved support conversation.",
    source: "client",
    category: "support",
    goal: false,
    properties: ["score"],
  },

  // Server: facts the server is sure of.
  paywall_converted: {
    label: "Subscribed from a paywall",
    description:
      "A subscription started from a paywall's checkout, attributed by Stripe's webhook from the checkout's metadata, with its plan and monthly amount, whether it's a trial, the Stripe subscription it started and, when it started on a course's page or lesson, the course's id.",
    source: "server",
    category: "billing",
    goal: true,
    // `course` and `subscription` (PRD 135) tie it to the course whose
    // revenue it is and to the subscription billing keeps.
    properties: [
      "paywall",
      "path",
      "device",
      "source",
      ...money,
      "trial",
      "course",
      "subscription",
    ],
  },
  // Courses (PRD 99, part A): by the course's id, for the completion
  // funnel (part B).
  "course.enrolled": {
    label: "Enrolled in a course",
    description:
      "A member opened a course they have access to for the first time, or an admin enrolled them. Sent once per member and course, with how they got in.",
    source: "server",
    category: "course",
    goal: true,
    properties: ["course", "how"],
  },
  "course.lesson_completed": {
    label: "Finished a lesson",
    description:
      "A member marked a lesson complete, or watched its video to 90%. Sent once per member and lesson.",
    source: "server",
    category: "course",
    goal: false,
    properties: ["course", "lesson"],
  },
  "course.completed": {
    label: "Finished a course",
    description:
      "A member finished the last of a course's lessons. Sent once per member and course.",
    source: "server",
    category: "course",
    goal: true,
    properties: ["course"],
  },
  // The store's funnel starts in the browser (PRD 93, part C).
  "store.product_viewed": {
    label: "Viewed a product",
    description:
      "A visitor opened a product's page, with the product, the variant in the address if any, and its price.",
    source: "client",
    category: "store",
    goal: true,
    properties: ["product", "variant", "amount", "currency"],
  },
  // The store (PRD 93, part B), from the server: what the browser can't fake.
  "store.added_to_cart": {
    label: "Added to cart",
    description:
      "A visitor put an item in their cart, with the product, the variant, how many and what they cost.",
    source: "server",
    category: "store",
    goal: true,
    properties: ["product", "variant", "quantity", "amount", "currency"],
  },
  "store.checkout_started": {
    label: "Started checkout",
    description:
      "A visitor opened checkout and Stripe's form was made for their cart, with its subtotal and how many items.",
    source: "server",
    category: "store",
    goal: true,
    properties: ["order", "amount", "currency", "items"],
  },
  "store.purchased": {
    label: "Bought from the store",
    description:
      "Stripe's webhook said a store order was paid, with its total (tax and shipping in) and how many items. Counted for the visitor who checked out.",
    source: "server",
    category: "store",
    goal: true,
    properties: ["order", "amount", "currency", "items"],
  },
  "form.submitted": {
    label: "Submitted a form",
    description:
      "The server accepted a form's answers. Suspected spam is never counted.",
    source: "server",
    category: "form",
    goal: true,
    goalFilter: "form",
    properties: ["form"],
  },
  "account.created": {
    label: "Signed up",
    description: "An account was created.",
    source: "server",
    category: "account",
    goal: true,
    properties: [],
  },
  "account.updated": {
    label: "Account updated",
    description: "A user row changed.",
    source: "server",
    category: "account",
    goal: false,
    properties: [],
  },
  "account.deleted": {
    label: "Account deleted",
    description: "A user deleted their account.",
    source: "server",
    category: "account",
    goal: false,
    properties: [],
  },
  "session.created": {
    label: "Signed in",
    description: "A session started: sign-in, or sign-up's first session.",
    source: "server",
    category: "account",
    goal: true,
    properties: [],
  },
  "session.deleted": {
    label: "Session ended",
    description: "Sign-out or a revoked session.",
    source: "server",
    category: "account",
    goal: false,
    properties: [],
  },
  "organization.created": {
    label: "Created an organisation",
    description: "A new organisation was created.",
    source: "server",
    category: "organization",
    goal: true,
    properties: ["organizationId"],
  },
  "organization.updated": {
    label: "Organisation updated",
    description: "An organisation's name or slug changed.",
    source: "server",
    category: "organization",
    goal: false,
    properties: ["organizationId"],
  },
  "organization.deleted": {
    label: "Organisation deleted",
    description: "An organisation was deleted.",
    source: "server",
    category: "organization",
    goal: false,
    properties: ["organizationId"],
  },
  "organization.member_added": {
    label: "Member added",
    description: "Someone joined an organisation.",
    source: "server",
    category: "organization",
    goal: false,
    properties: ["organizationId", "role"],
  },
  "organization.member_removed": {
    label: "Member removed",
    description: "Someone left or was removed from an organisation.",
    source: "server",
    category: "organization",
    goal: false,
    properties: ["organizationId", "role"],
  },
  "organization.member_role_updated": {
    label: "Member role changed",
    description: "A member's role changed.",
    source: "server",
    category: "organization",
    goal: false,
    properties: ["organizationId", "role"],
  },
  "organization.invitation_created": {
    label: "Invited a teammate",
    description: "An invitation to an organisation was sent.",
    source: "server",
    category: "organization",
    goal: true,
    properties: ["organizationId", "role"],
  },
  "organization.invitation_accepted": {
    label: "Accepted an invitation",
    description: "An invitation was accepted.",
    source: "server",
    category: "organization",
    goal: false,
    properties: ["organizationId", "role"],
  },
  "organization.invitation_cancelled": {
    label: "Invitation cancelled",
    description: "An invitation was cancelled.",
    source: "server",
    category: "organization",
    goal: false,
    properties: ["organizationId"],
  },
  "organization.invitation_rejected": {
    label: "Invitation rejected",
    description: "An invitation was rejected.",
    source: "server",
    category: "organization",
    goal: false,
    properties: ["organizationId"],
  },
  "billing.checkout_started": {
    label: "Started checkout",
    description: "A Stripe Checkout session was created.",
    source: "server",
    category: "billing",
    goal: true,
    properties: ["organizationId", "plan"],
  },
  "billing.yearly_switch_requested": {
    label: "Asked to switch to yearly",
    description:
      "An owner chose Switch to yearly, and Stripe was asked to change the subscription.",
    source: "server",
    category: "billing",
    goal: true,
    properties: ["organizationId", "plan"],
  },
  "billing.subscribed": {
    label: "Subscribed",
    description: "Checkout completed and the subscription started.",
    source: "server",
    category: "billing",
    goal: true,
    properties: money,
  },
  "billing.cancelled": {
    label: "Cancelled",
    description: "A subscription was deleted in Stripe.",
    source: "server",
    category: "billing",
    goal: false,
    properties: ["organizationId", "plan"],
  },
  "billing.payment_failed": {
    label: "Payment failed",
    description: "An invoice payment failed.",
    source: "server",
    category: "billing",
    goal: false,
    properties: money,
  },
  "affiliate.referred_signup": {
    label: "Referred sign-up",
    description: "Someone signed up through an affiliate.",
    source: "server",
    category: "affiliate",
    goal: false,
    properties: ["affiliateId"],
  },
  "affiliate.referred_subscription": {
    label: "Referred subscription",
    description: "A referred organisation paid its first invoice.",
    source: "server",
    category: "affiliate",
    goal: false,
    properties: ["affiliateId", ...money],
  },
  "affiliate.commission_earned": {
    label: "Commission earned",
    description: "A commission above zero was written for an affiliate.",
    source: "server",
    category: "affiliate",
    goal: false,
    properties: ["affiliateId", "currency", "amount"],
  },
  // Bookings, events, community, newsletter referrals & gifts (PRD 162).
  "booking.booked": {
    label: "Booked a session",
    description:
      "A booking was confirmed (free, paid through Stripe, or redeemed from a package).",
    source: "server",
    category: "booking",
    goal: true,
    properties: ["type", "amount", "currency"],
  },
  "booking.cancelled": {
    label: "Cancelled a booking",
    description: "A confirmed booking was cancelled by the guest or host.",
    source: "server",
    category: "booking",
    goal: false,
    properties: ["type"],
  },
  "booking.rescheduled": {
    label: "Rescheduled a booking",
    description: "A confirmed booking was moved to a new slot.",
    source: "server",
    category: "booking",
    goal: false,
    properties: ["type"],
  },
  "booking.package_purchased": {
    label: "Bought a session package",
    description:
      "Stripe's webhook confirmed a paid booking session package order.",
    source: "server",
    category: "booking",
    goal: true,
    properties: ["package", "amount", "currency"],
  },
  "event.registered": {
    label: "Registered for an event",
    description: "A visitor or member registered or RSVP'd for an event.",
    source: "server",
    category: "event",
    goal: true,
    properties: ["event", "kind"],
  },
  "event.ticket_purchased": {
    label: "Bought an event ticket",
    description: "Stripe's webhook confirmed a paid event ticket order.",
    source: "server",
    category: "event",
    goal: true,
    properties: ["event", "order", "amount", "currency", "quantity"],
  },
  "event.checked_in": {
    label: "Checked in to an event",
    description: "An attendee ticket was checked in at the door.",
    source: "server",
    category: "event",
    goal: false,
    properties: ["event"],
  },
  "newsletter.referral_converted": {
    label: "Referred a newsletter subscriber",
    description:
      "A referred subscriber confirmed their email and credited the referrer.",
    source: "server",
    category: "newsletter",
    goal: true,
    properties: ["referrer"],
  },
  "community.joined": {
    label: "Joined the community",
    description: "A member joined the community (directly or upon approval).",
    source: "server",
    category: "community",
    goal: true,
    properties: ["how"],
  },
  "community.post_created": {
    label: "Created a community post",
    description: "A member published a new post in a community space.",
    source: "server",
    category: "community",
    goal: true,
    properties: ["space"],
  },
  "community.reply_created": {
    label: "Replied in the community",
    description: "A member posted a reply or chat message in a space.",
    source: "server",
    category: "community",
    goal: false,
    properties: ["space"],
  },
  "gift.purchased": {
    label: "Bought a gift membership",
    description: "Stripe's webhook confirmed a paid gift membership checkout.",
    source: "server",
    category: "gift",
    goal: true,
    properties: ["plan", "amount", "currency"],
  },
  "gift.redeemed": {
    label: "Redeemed a gift membership",
    description: "A recipient redeemed a gift membership link.",
    source: "server",
    category: "gift",
    goal: true,
    properties: ["plan"],
  },
} as const satisfies Record<string, Definition>;

export type AnalyticsEventName = keyof typeof analyticsEvents;
type Events = typeof analyticsEvents;
export type ServerEventName = {
  [K in AnalyticsEventName]: Events[K]["source"] extends "server" ? K : never;
}[AnalyticsEventName];
export type ClientEventName = {
  [K in AnalyticsEventName]: Events[K]["source"] extends "client" ? K : never;
}[AnalyticsEventName];

export const analyticsEventDefinition = (name: string) =>
  Object.hasOwn(analyticsEvents, name)
    ? (analyticsEvents[name as AnalyticsEventName] as Definition)
    : null;

export const isGoalEvent = (name: string) =>
  analyticsEventDefinition(name)?.goal === true;

export type EventPropertyValue = string | number | boolean | null;
export type EventProperties = Record<string, EventPropertyValue>;

const sensitive = /password|token|secret|email|authorization|cookie/i;

/**
 * Keeps the properties the registry allows for this event, scalar values
 * only, strings cut short. Unknown events keep nothing.
 */
export function eventProperties(
  name: string,
  properties: Record<string, unknown> | undefined,
): EventProperties {
  return scalars(properties, analyticsEventDefinition(name)?.properties ?? []);
}

/**
 * A hook's own event (PRD 105, `track` in a hook's context): any keys, the
 * first 20, kept by the same rules.
 */
export function customEventProperties(
  properties: Record<string, unknown> | undefined,
): EventProperties {
  return scalars(properties, Object.keys(properties ?? {}).slice(0, 20));
}

function scalars(
  properties: Record<string, unknown> | undefined,
  allowed: readonly string[],
): EventProperties {
  const kept: EventProperties = {};
  if (!properties) return kept;
  for (const key of allowed) {
    const value = properties[key];
    if (sensitive.test(key) || value === undefined) continue;
    if (typeof value === "string")
      kept[key] = value.slice(0, analyticsLimits.text);
    else if (
      value === null ||
      typeof value === "boolean" ||
      (typeof value === "number" && Number.isFinite(value))
    )
      kept[key] = value;
  }
  return kept;
}

const text = z.string().max(analyticsLimits.text * 4);

// What the browser posts to /api/events. Names are checked against the
// registry on the server; unknown ones are dropped, not refused.
export const analyticsIngestSchema = z.object({
  events: z
    .array(
      z.object({
        name: z.string().max(80),
        // How long ago it happened, in ms, by the browser's clock: the server
        // dates it from its own clock, so a wrong client clock can't move it.
        age: z.number().int().min(0).max(86_400_000).optional(),
        sessionId: z
          .string()
          .regex(/^[A-Za-z0-9-]{8,64}$/)
          .optional(),
        path: text.optional(),
        referrer: text.optional(),
        properties: z
          .record(
            z.string().max(60),
            z.union([z.string(), z.number(), z.boolean(), z.null()]),
          )
          .optional(),
      }),
    )
    .max(analyticsLimits.batch),
});
export type AnalyticsIngest = z.infer<typeof analyticsIngestSchema>;

// A goal: one event, or several combined with any or all. A step can narrow
// a page view by its path, or a link click by its address.
/** A form or overlay step names one, by id (PRD 73, PRD 79). */
const pickedById = (name: string) => {
  const field = analyticsEventDefinition(name)?.goalFilter;
  return field === "form" || field === "overlay";
};

export const goalFilterSchema = z.object({
  op: z.enum(["equals", "starts_with"]),
  value: z.string().trim().min(1).max(analyticsLimits.text),
});
export type GoalFilter = z.infer<typeof goalFilterSchema>;

export const goalStepSchema = z
  .object({
    name: z.string().refine(isGoalEvent, "Choose an event that can be a goal"),
    filter: goalFilterSchema.optional(),
  })
  .refine(
    (step) => !step.filter || analyticsEventDefinition(step.name)?.goalFilter,
    { message: "This event can't be narrowed", path: ["filter"] },
  )
  .refine(
    (step) =>
      analyticsEventDefinition(step.name)?.goalFilter !== "path" ||
      !step.filter ||
      step.filter.value.startsWith("/"),
    { message: "Start the path with /", path: ["filter", "value"] },
  )
  .refine(
    (step) =>
      !pickedById(step.name) || !step.filter || step.filter.op === "equals",
    { message: "Pick one form or overlay", path: ["filter", "op"] },
  );
export type GoalStep = z.infer<typeof goalStepSchema>;

export const eventGoalShape = {
  match: z.enum(["any", "all"]),
  events: z.array(goalStepSchema).min(1).max(analyticsLimits.goalSteps),
};
export const eventGoalSchema = z.object(eventGoalShape);
export type EventGoal = z.infer<typeof eventGoalSchema>;

/** Does this event, with its path and properties, satisfy the step? */
export function stepMatches(
  step: GoalStep,
  event: { name: string; path?: string | null; properties?: EventProperties },
) {
  if (step.name !== event.name) return false;
  if (!step.filter) return true;
  // "path" narrows by the page; any other filter names the property.
  const field = analyticsEventDefinition(step.name)?.goalFilter;
  const value =
    field === "path" ? event.path : field ? event.properties?.[field] : null;
  if (typeof value !== "string") return false;
  return step.filter.op === "equals"
    ? value === step.filter.value
    : value.startsWith(step.filter.value);
}

/** Does any step pick a form (or overlay), so its label needs their names? */
export const goalNames = (goal: EventGoal, field: "form" | "overlay") =>
  goal.events.some(
    (step) => analyticsEventDefinition(step.name)?.goalFilter === field,
  );

/**
 * How a goal reads in a sentence: "Signed up or Clicked a link to /pricing".
 * `names` turns a form or overlay step's id into its name.
 */
export function describeGoal(
  goal: EventGoal,
  names: Record<string, string> = {},
) {
  const steps = goal.events.map((step) => {
    const definition = analyticsEventDefinition(step.name);
    const label = definition?.label ?? step.name;
    if (!step.filter) return label;
    if (pickedById(step.name))
      return `${label} “${names[step.filter.value] ?? step.filter.value}”`;
    const where = definition?.goalFilter === "href" ? "to" : "on";
    const how = step.filter.op === "equals" ? "" : "anything under ";
    return `${label} ${where} ${how}${step.filter.value}`;
  });
  return steps.join(goal.match === "all" ? " and " : " or ");
}

const count = z.number().int().nonnegative();

export const analyticsOverviewSchema = z.object({
  days: z.number().int(),
  // Made-up numbers: what a read-only account (the demo) sees.
  sample: z.boolean().optional(),
  totals: z.object({
    visitors: count,
    sessions: count,
    pageViews: count,
    bounces: count,
    bounceRate: z.number(),
    pagesPerSession: z.number(),
    events: count,
  }),
  daily: z.array(
    z.object({
      day: z.string(),
      visitors: count,
      sessions: count,
      pageViews: count,
      bounces: count,
    }),
  ),
  pages: z.array(
    z.object({
      path: z.string(),
      views: count,
      visitors: count,
      // Sessions that started on this page, and how many of them bounced.
      entrances: count,
      bounceRate: z.number(),
    }),
  ),
  referrers: z.array(z.object({ host: z.string(), sessions: count })),
  // Every registered event, including ones never seen.
  events: z.array(
    z.object({
      name: z.string(),
      count: count,
      visitors: count,
      lastSeenAt: z.string().nullable(),
    }),
  ),
});
export type AnalyticsOverview = z.infer<typeof analyticsOverviewSchema>;

// The measured baseline: of the visitors who viewed a page, how many then
// reached the goal.
export const analyticsConversionQuerySchema = z.object({
  path: z.string().regex(/^\//).max(analyticsLimits.text),
  goal: eventGoalSchema,
  days: z.number().int().min(1).max(90).default(analyticsLimits.baselineDays),
});
export type AnalyticsConversionQuery = z.input<
  typeof analyticsConversionQuerySchema
>;

export const analyticsConversionSchema = z.object({
  path: z.string(),
  days: z.number().int(),
  visitors: count,
  converted: count,
  rate: z.number(),
  visitorsPerDay: z.number(),
  // Whether enough visitors were measured to trust the rate.
  reliable: z.boolean(),
});
export type AnalyticsConversion = z.infer<typeof analyticsConversionSchema>;

// Measuring content (PRD 38).

export const contentLimits = {
  // A published page not changed for this long is flagged as stale.
  staleAfterDays: 180,
  // A page is falling when its new visitors drop to this share of the
  // previous window or less, counted only from this many earlier visitors.
  fallingShare: 0.5,
  fallingFrom: 10,
  // Rows in the content report.
  pages: 200,
} as const;

/** Events that count as taking the next step on a page, beside a click to another page. */
export const nextStepEvents = [
  "tool_used",
  "tool_result_emailed",
  "booking_opened",
  "download_requested",
  "subscribed",
  "enquiry_sent",
] as const satisfies readonly ClientEventName[];

/** The funnel's middle step: trying a tool, booking a call or taking a download or the newsletter. */
export const funnelStepEvents = [
  "tool_used",
  "booking_opened",
  "download_requested",
  "subscribed",
] as const satisfies readonly ClientEventName[];

// Where a visitor first came from: kept on the visitor, copied to the account
// at sign-up and to the organisation at its first payment.
export const firstTouchSchema = z.object({
  landingPath: z.string(),
  referrer: z.string().nullable(),
  utm: z.partialRecord(z.enum(utmKeys), z.string()),
  firstSeenAt: z.string(),
  signedUpAt: z.string().nullable(),
  paidAt: z.string().nullable(),
});
export type FirstTouch = z.infer<typeof firstTouchSchema>;

export const firstTouchQuerySchema = z
  .object({
    userId: z.string().min(1).max(200).optional(),
    organizationId: z.string().min(1).max(200).optional(),
  })
  .refine((query) => Boolean(query.userId) !== Boolean(query.organizationId), {
    message: "Name a user or an organisation",
  });

export const firstTouchResponseSchema = z.object({
  firstTouch: firstTouchSchema.nullable(),
});

export const contentQuerySchema = z.object({
  days: z.string().optional(),
  // Narrows the funnel to visitors who first landed on this page.
  page: z.string().regex(/^\//).max(analyticsLimits.text).optional(),
});

export const analyticsContentSchema = z.object({
  days: z.number().int(),
  page: z.string().nullable(),
  staleAfterDays: z.number().int(),
  // Visitors whose first visit fell in the window, and how far they got.
  funnel: z.object({
    landed: count,
    tookStep: count,
    signedUp: count,
    paid: count,
    // Sign-ups among those who took the middle step, and among those who didn't.
    signedUpAfterStep: count,
    signedUpWithoutStep: count,
  }),
  pages: z.array(
    z.object({
      path: z.string(),
      // The site page or answer at this address, when there is one; other is
      // an address the app routes itself, like a free tool.
      title: z.string().nullable(),
      kind: z.enum(["page", "answer", "other"]),
      // Visitors who first arrived on this page in the window, and in the
      // window before it.
      newVisitors: count,
      earlierVisitors: count,
      // New visitors fell to half the previous window's or less.
      falling: z.boolean(),
      // Sessions that viewed the page, those that went on from it, and those that left from it.
      sessions: count,
      nextSteps: count,
      exits: count,
      // Accounts and paying organisations in the window whose first page this was.
      signUps: count,
      paid: count,
      updatedAt: z.string().nullable(),
      // Days since it changed, when that's longer than staleAfterDays.
      staleDays: z.number().int().nullable(),
    }),
  ),
});
export type AnalyticsContent = z.infer<typeof analyticsContentSchema>;
export type ContentPage = AnalyticsContent["pages"][number];
