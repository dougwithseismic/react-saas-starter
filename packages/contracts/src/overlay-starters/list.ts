/*
 * Grow your list: starters that ask for an email. Words in braces, like
 * {download}, are for the admin to fill in; publishing warns while any
 * are left, and the gallery shows a sample in their place.
 */
import {
  above,
  articlePages,
  countdown,
  email,
  form,
  formBlock,
  onPages,
  options,
  paper,
  type Starters,
  when,
} from "./kit.js";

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
      form(
        [
          email(),
          {
            key: "consent",
            type: "checkbox",
            label: "Email me new posts. Unsubscribe any time.",
            required: true,
          },
        ],
        {
          submitLabel: "Subscribe",
          successTitle: "Check your inbox",
          successMessage: "Confirm your address and you're in.",
        },
      ),
    content: ({ formId }) => [
      formBlock(formId, {
        kicker: "Newsletter",
        title: "Get the next post in your inbox",
        text: "One email a month with what we've shipped and what we learned. No spam, and you can leave any time.",
      }),
    ],
  },
  "lead-magnet": {
    name: "Free guide",
    description:
      "A download for a name and an email, sliding in halfway down the page.",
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
        {
          submitLabel: "Send me the guide",
          successTitle: "It's on its way",
          successMessage:
            "Look for an email from us in the next few minutes. Check spam if it's not there.",
        },
      ),
    content: ({ formId }) => [
      formBlock(formId, {
        kicker: "Free guide",
        title: "The launch checklist we use for every release",
        text: "Forty-two checks across copy, pricing, analytics and support, on one page. We'll email it to you.",
      }),
    ],
  },
  discount: {
    name: "Discount for an email",
    description:
      "10% off for joining the list, after eight seconds. Once a month at most.",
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
      form([email()], {
        submitLabel: "Send my code",
        successTitle: "Your code is on its way",
        successMessage:
          "It's in your inbox in a minute, and it works for 30 days.",
      }),
    content: ({ formId }) => [
      formBlock(formId, {
        kicker: "10% off",
        title: "Take 10% off your first order",
        text: "Join the list and we'll send you a code straight away, plus a first look at anything new.",
      }),
    ],
  },
  "content-upgrade": {
    name: "Content upgrade",
    description:
      "A download that goes with the article, offered right after it as part of the page, not a popup.",
    goal: "list",
    kind: "inline",
    fit: ["articles"],
    look: paper,
    settings: () => ({
      ...onPages(...articlePages),
      inPlace: { at: "article" },
    }),
    form: () =>
      form([email()], {
        submitLabel: "Send it to me",
        successTitle: "It's on its way",
        successMessage:
          "Look for an email from us in the next few minutes. Check spam if it's not there.",
      }),
    content: ({ formId }) => [
      formBlock(formId, {
        kicker: "Free download",
        title: "Get {download} for this post",
        text: "Leave your email and we'll send it straight over.",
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
      form([email()], {
        submitLabel: "Keep me posted",
        successTitle: "You're on the list",
        successMessage:
          "Thanks. We'll write when there's something worth reading.",
      }),
    content: ({ formId }) => [
      formBlock(formId, {
        kicker: "Before you go",
        title: "Get the next post by email",
        text: "New posts as they come out, and nothing else. Unsubscribe any time.",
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
      "A yes or no first, then the email field for those who say yes. In the corner, halfway down the page.",
    goal: "list",
    kind: "corner",
    fit: ["articles", "any"],
    settings: (base) => ({
      width: 380,
      phone: "sheet",
      triggers: { ...base.triggers, scroll: 50 },
      frequency: { ...base.frequency, cap: "days", days: 14 },
    }),
    form: () =>
      form(
        [
          {
            key: "wants",
            type: "radio",
            label: "Shall we send it?",
            required: true,
            options: options(["yes", "Yes, please"], ["no", "Not right now"]),
          },
          { ...email(), showIf: when("f1", "equals", "yes") },
        ],
        {
          submitLabel: "Send",
          successTitle: "Thanks",
          successMessage:
            "If you asked for it, look for an email from us in the next few minutes.",
        },
      ),
    content: ({ formId }) => [
      formBlock(formId, {
        kicker: "Free guide",
        title: "Want our guide to {topic}?",
      }),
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
      form([email()], {
        submitLabel: "Subscribe",
        successTitle: "You're on the list",
        successMessage: "Thanks. Look out for the next one.",
      }),
    content: ({ formId }) => [
      formBlock(formId, { title: "Get new posts by email" }, "bar"),
    ],
  },
} satisfies Starters<string>;
