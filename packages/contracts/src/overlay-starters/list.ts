/*
 * Grow your list: starters that ask for an email. Words in braces, like
 * {download}, are for the admin to fill in; publishing waits until they
 * are, and the gallery shows a sample in their place. Each thank-you says
 * only what happens: the forms that promise an email make the step that
 * sends it (the newsletter's confirmation, or a download's link).
 */
import { defaultFormSettings } from "../forms.js";
import type { OverlayCondition } from "../overlay-rules.js";
import {
  above,
  articlePages,
  below,
  confirmThanks,
  consent,
  countdown,
  downloadThanks,
  email,
  form,
  formBlock,
  noThanks,
  onPages,
  paper,
  type Starters,
  toDownload,
  toNewsletter,
} from "./kit.js";

/**
 * The visit came on a newsletter referral link. The key is the
 * newsletter's `referralParam`, written out here because importing it
 * would loop back through the page contracts; a test keeps them equal.
 */
const fromAFriend: OverlayCondition = {
  type: "query",
  key: "friend",
  op: "present",
  value: "",
  not: false,
};

export const listStarters = {
  newsletter: {
    name: "Newsletter signup",
    description:
      "An email field and a consent line, as visitors head to leave. Once a week at most.",
    goal: "list",
    kind: "modal",
    fit: ["any", "articles"],
    settings: (base) => ({
      phone: "sheet",
      triggers: { ...base.triggers, exitIntent: true },
      frequency: { ...base.frequency, cap: "days", days: 7 },
    }),
    form: () =>
      form([email(), consent()], {
        submitLabel: "Subscribe",
        ...confirmThanks,
      }),
    destinations: [toNewsletter],
    content: ({ formId }) => [
      formBlock(formId, {
        kicker: "Newsletter",
        title: "Get the next post in your inbox",
        text: "New posts by email as they come out. You can leave any time.",
      }),
    ],
  },
  "lead-magnet": {
    name: "Free guide",
    description:
      "A download for a name and an email, sliding in halfway down the page. The form emails the link.",
    goal: "list",
    kind: "drawer",
    fit: ["articles", "any"],
    settings: (base) => ({
      width: 420,
      phone: "sheet",
      triggers: { ...base.triggers, scroll: 50 },
      frequency: { ...base.frequency, cap: "days", days: 14 },
    }),
    form: () =>
      form(
        [
          { key: "name", type: "text", label: "First name", required: true },
          email(),
        ],
        { submitLabel: "Send me the guide", ...downloadThanks },
      ),
    destinations: [toDownload],
    content: ({ formId }) => [
      formBlock(formId, {
        kicker: "Free guide",
        title: "Get {download}",
        text: "Leave your email and we'll send you the link.",
      }),
    ],
  },
  discount: {
    name: "Discount for an email",
    description:
      "A discount code for an email, shown as soon as it's sent, after eight seconds. Once a month at most.",
    goal: "list",
    kind: "modal",
    fit: ["any", "pricing"],
    settings: (base) => ({
      width: 460,
      phone: "sheet",
      entrance: { ...base.entrance, type: "pop", easing: "spring" },
      triggers: { ...base.triggers, delay: 8 },
      frequency: { ...base.frequency, cap: "days", days: 30 },
    }),
    form: () =>
      form(
        [
          email(),
          consent("Email me news and offers. Unsubscribe any time.", false),
        ],
        {
          submitLabel: "Show my code",
          successTitle: "Your code: {code}",
          successMessage: "Use it at checkout for {discount} off.",
        },
      ),
    destinations: [toNewsletter],
    content: ({ formId }) => [
      formBlock(formId, {
        kicker: "{discount} off",
        title: "Take {discount} off your first order",
        text: "Leave your email and your code shows here straight away.",
      }),
    ],
  },
  "content-upgrade": {
    name: "Content upgrade",
    description:
      "A download that goes with the article, offered right after it as part of the page, not a popup. The form emails the link.",
    goal: "list",
    kind: "inline",
    fit: ["articles"],
    look: paper,
    settings: () => ({
      ...onPages(...articlePages),
      inPlace: { at: "article" },
    }),
    form: () =>
      form([email()], { submitLabel: "Send it to me", ...downloadThanks }),
    destinations: [toDownload],
    content: ({ formId }) => [
      formBlock(formId, {
        kicker: "Free download",
        title: "Get {download} for this post",
        text: "Leave your email and we'll send you the link.",
      }),
    ],
  },
  "before-you-go": {
    name: "Before you go",
    description:
      "A newsletter signup for visitors heading to leave, on computers only. Once a fortnight at most.",
    goal: "list",
    kind: "modal",
    fit: ["any", "articles"],
    settings: (base) => ({
      width: 480,
      phone: "hidden",
      triggers: { ...base.triggers, exitIntent: true },
      frequency: { ...base.frequency, cap: "days", days: 14 },
    }),
    form: () =>
      form([email(), consent()], {
        submitLabel: "Keep me posted",
        ...confirmThanks,
      }),
    destinations: [toNewsletter],
    content: ({ formId }) => [
      formBlock(formId, {
        kicker: "Before you go",
        title: "Get the next post by email",
        text: "New posts as they come out, and nothing else.",
      }),
    ],
  },
  waitlist: {
    name: "Waitlist",
    description:
      "Early access sign-up, opened by a link or button you point at it, like “Join the waitlist”.",
    goal: "list",
    kind: "modal",
    fit: ["any"],
    settings: () => ({ width: 460, phone: "sheet" }),
    form: () =>
      form([{ key: "name", type: "text", label: "First name" }, email()], {
        submitLabel: "Join the waitlist",
        successTitle: "You're on the list",
        successMessage: "We'll email you as soon as there's a place for you.",
      }),
    content: ({ formId }) => [
      formBlock(formId, {
        kicker: "Early access",
        title: "Be first in when {product} opens",
        text: "Join the waitlist and we'll let you know as soon as there's a place for you.",
      }),
    ],
  },
  webinar: {
    name: "Webinar sign-up",
    description:
      "A seat at a live session, with a countdown to it. It stops showing once the session starts.",
    goal: "list",
    kind: "modal",
    fit: ["any", "articles"],
    settings: (base) => ({
      width: 520,
      phone: "sheet",
      triggers: { ...base.triggers, delay: 10 },
      frequency: { ...base.frequency, cap: "days", days: 3 },
    }),
    form: () =>
      form(
        [
          { key: "name", type: "text", label: "First name", required: true },
          email(),
        ],
        {
          submitLabel: "Save my seat",
          successTitle: "Your seat is saved",
          successMessage: "We'll email you the link before it starts.",
        },
      ),
    content: (make) => [
      above("When", [countdown(make, { align: "left", ending: "overlay" })]),
      formBlock(make.formId, {
        kicker: "Live webinar",
        title: "{event}",
        text: "Live on {date}. Save your seat and bring your questions.",
      }),
    ],
  },
  "two-step": {
    name: "Two-step opt-in",
    description:
      "A yes first, then the email field: “Not right now” just closes it. In the corner, halfway down the page. The form emails the link.",
    goal: "list",
    kind: "corner",
    fit: ["articles", "any"],
    settings: (base) => ({
      width: 380,
      phone: "sheet",
      triggers: { ...base.triggers, scroll: 50 },
      frequency: { ...base.frequency, cap: "days", days: 14 },
    }),
    // Yes is the first step's Next, so only a yes reaches the email field
    // and only an email sent counts as acting on it; no is a close link.
    form: () => ({
      steps: [
        {
          id: "s1",
          fields: [
            {
              id: "f1",
              key: "intro",
              type: "paragraph",
              label: "It's free. Say yes and we'll email you the link.",
            },
          ],
        },
        { id: "s2", fields: [{ id: "f2", ...email() }] },
      ],
      settings: {
        ...defaultFormSettings,
        nextLabel: "Yes, please",
        submitLabel: "Send it to me",
        progress: "none",
        ...downloadThanks,
      },
    }),
    destinations: [toDownload],
    content: ({ formId }) => [
      formBlock(formId, {
        kicker: "Free guide",
        title: "Want our guide to {topic}?",
      }),
      below("Not now", [noThanks("Not right now")]),
    ],
  },
  "sticky-signup": {
    name: "Sticky signup bar",
    description:
      "An email field across the bottom of the page, once visitors start reading. Once a visit.",
    goal: "list",
    kind: "banner",
    fit: ["articles", "any"],
    settings: (base) => ({
      position: "bottom",
      triggers: { ...base.triggers, scroll: 25 },
    }),
    form: () =>
      form([email(), consent()], {
        submitLabel: "Subscribe",
        ...confirmThanks,
      }),
    destinations: [toNewsletter],
    content: ({ formId }) => [
      formBlock(formId, { title: "Get new posts by email" }, "bar"),
    ],
  },
  // The newsletter's referrals (PRD 100, part B): a visitor who arrives on
  // a subscriber's link is told a friend sent them. Only that first page
  // carries the code in its address, so it shows there and nowhere after;
  // the code is kept for the visit, so signing up anywhere still counts.
  "sent-by-a-friend": {
    name: "Sent by a friend",
    description:
      "For visitors who arrive on a subscriber's referral link: a signup in the corner that says a friend sent them. While referrals are on, it counts for the friend once they confirm.",
    goal: "list",
    kind: "corner",
    fit: ["any"],
    settings: (base) => ({
      width: 380,
      phone: "sheet",
      triggers: { ...base.triggers, delay: 3 },
      frequency: { ...base.frequency, cap: "days", days: 7 },
      audience: { match: "all", conditions: [fromAFriend] },
    }),
    form: () =>
      form([email(), consent()], {
        submitLabel: "Subscribe",
        ...confirmThanks,
      }),
    destinations: [toNewsletter],
    content: ({ formId }) => [
      formBlock(formId, {
        kicker: "Sent by a friend",
        title: "A friend thought you'd like this",
        text: "They read our newsletter and passed it on. Subscribe and new posts come to you by email too.",
      }),
    ],
  },
} satisfies Starters<string>;
