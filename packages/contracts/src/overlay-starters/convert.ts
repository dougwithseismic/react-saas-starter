/*
 * Convert: starters that move a visitor towards signing up, booking a
 * call or buying. The paywalls (PRD 94) are in paywalls.ts.
 */
import { button, text } from "../site-template/presets/kit.js";
import {
  actions,
  bar,
  body,
  card,
  countdown,
  dark,
  email,
  form,
  formBlock,
  heading,
  noThanks,
  onPages,
  planQuiz,
  returning,
  type Starters,
  signedOut,
  socialProof,
  tag,
} from "./kit.js";

export const convertStarters = {
  "book-demo": {
    name: "Book a demo",
    description:
      "A short form to book a call, sliding in once visitors are well down the page.",
    goal: "convert",
    kind: "drawer",
    fit: ["pricing", "any"],
    settings: (base) => ({
      width: 440,
      phone: "sheet",
      triggers: { ...base.triggers, scroll: 60 },
      frequency: { ...base.frequency, cap: "days", days: 7 },
    }),
    form: () =>
      form(
        [
          { key: "name", type: "text", label: "Name", required: true },
          email("Work email"),
          { key: "company", type: "text", label: "Company" },
        ],
        {
          submitLabel: "Book my demo",
          successTitle: "Thanks, we'll be in touch",
          successMessage:
            "Expect an email within one working day to pick a time that suits you.",
        },
      ),
    content: ({ formId }) => [
      formBlock(formId, {
        kicker: "Demo",
        title: "See it working on your own site",
        text: "A short call with someone from the team. Bring your questions and we'll show you the parts that matter to you.",
      }),
    ],
  },
  "pricing-nudge": {
    name: "Pricing nudge",
    description:
      "A small card on the pricing page for visitors still deciding. Once a visit.",
    goal: "convert",
    kind: "corner",
    fit: ["pricing"],
    settings: (base) => ({
      audience: {
        match: "all",
        conditions: [
          { type: "page", op: "is", not: false, values: ["/pricing"] },
        ],
      },
      triggers: { ...base.triggers, delay: 10 },
    }),
    content: () => [
      card(
        "Nudge",
        [
          heading("Questions about plans?", "h5"),
          body(
            "Not sure which plan fits? Tell us what you need and we'll point you to the right one.",
          ),
          actions([
            button(
              { label: "Talk to us", href: "/contact" },
              { variant: "dark" },
            ),
            noThanks(),
          ]),
        ],
        28,
      ),
    ],
  },
  "exit-offer": {
    name: "Exit offer",
    description:
      "A discount code on the first month for visitors heading to leave. Once a week at most.",
    goal: "convert",
    kind: "modal",
    fit: ["pricing", "any"],
    look: dark,
    settings: (base) => ({
      width: 500,
      phone: "sheet",
      triggers: { ...base.triggers, exitIntent: true },
      frequency: { ...base.frequency, cap: "days", days: 7 },
    }),
    content: () => [
      card("Offer", [
        tag("Before you go"),
        heading("Take {discount} off your first month", "h3"),
        body(
          "Start today and use the code {code} at checkout for {discount} off your first month on any plan.",
          "var(--fog)",
        ),
        actions([
          button(
            { label: "Claim {discount} off", href: "/pricing" },
            { variant: "accent" },
          ),
          noThanks("No thanks", "#ffffff"),
        ]),
      ]),
    ],
  },
  "bottom-bar": {
    name: "Bottom bar",
    description:
      "A trial offer across the bottom once visitors start reading. Once a visit.",
    goal: "convert",
    kind: "banner",
    fit: ["any", "articles"],
    settings: (base) => ({
      triggers: { ...base.triggers, scroll: 30 },
    }),
    content: () => [
      bar("Bottom bar", [
        text("Try every feature free for {trial length}.", {
          preset: "body",
        }),
        button(
          { label: "Start free trial", href: "/sign-up" },
          { variant: "accent" },
        ),
      ]),
    ],
  },
  "start-free": {
    name: "Start free, no card",
    description:
      "A small card on feature pages inviting visitors who aren't signed in to try it free. Once a visit.",
    goal: "convert",
    kind: "corner",
    fit: ["any"],
    settings: (base) => ({
      ...onPages("/features", "/features/*"),
      audience: { match: "all", conditions: [signedOut] },
      triggers: { ...base.triggers, scroll: 40 },
    }),
    content: () => [
      card(
        "Start free",
        [
          heading("Try it free", "h5"),
          body("Create an account and look around. You won't need a card."),
          actions([
            button(
              { label: "Start free", href: "/sign-up" },
              { variant: "accent" },
            ),
            noThanks("Not now"),
          ]),
        ],
        28,
      ),
    ],
  },
  // Social proof and the plan quiz (PRD 95, part B).
  "social-proof": {
    name: "Join the others",
    description:
      "A small card with how many people have signed up, a real count, and a button to start free. It waits until there are at least 100.",
    goal: "convert",
    kind: "corner",
    fit: ["any"],
    settings: (base) => ({
      audience: { match: "all", conditions: [signedOut] },
      triggers: { ...base.triggers, scroll: 30 },
      frequency: { ...base.frequency, cap: "session" },
    }),
    content: () => [
      card(
        "Social proof",
        [
          socialProof(),
          actions([
            button(
              { label: "Start free", href: "/sign-up" },
              { variant: "accent" },
            ),
            noThanks("Not now"),
          ]),
        ],
        28,
      ),
    ],
  },
  "plan-quiz": {
    name: "Which plan is right for you?",
    description:
      "Three quick questions on the pricing page, then the plan that fits and why, worked out from your plans.",
    goal: "convert",
    kind: "modal",
    fit: ["pricing"],
    settings: (base) => ({
      width: 560,
      phone: "sheet",
      ...onPages("/pricing"),
      triggers: { ...base.triggers, delay: 20 },
      frequency: { ...base.frequency, cap: "days", days: 7 },
    }),
    content: () => [card("Plan quiz", [planQuiz()])],
  },
  switching: {
    name: "Switching from another tool?",
    description:
      "An offer of help moving over, with a link to book a call, on comparison and alternatives pages.",
    goal: "convert",
    kind: "corner",
    fit: ["any", "pricing"],
    settings: (base) => ({
      width: 380,
      ...onPages("/compare/*", "/alternatives", "/alternatives/*"),
      triggers: { ...base.triggers, scroll: 40 },
      frequency: { ...base.frequency, cap: "days", days: 7 },
    }),
    content: () => [
      card(
        "Switching",
        [
          heading("Switching from another tool?", "h5"),
          body(
            "Tell us what you use now and we'll help you move your work over.",
          ),
          actions([
            button(
              { label: "Book a call", href: "/contact" },
              { variant: "dark" },
            ),
            noThanks("Not now"),
          ]),
        ],
        28,
      ),
    ],
  },
  "talk-to-human": {
    name: "Questions? Talk to a human",
    description:
      "A small card offering a call or an email, for visitors who've been looking around for a minute.",
    goal: "convert",
    kind: "corner",
    fit: ["pricing", "any"],
    settings: (base) => ({
      width: 380,
      triggers: { ...base.triggers, siteTime: 60 },
    }),
    content: () => [
      card(
        "Talk to us",
        [
          heading("Questions? Talk to a human", "h5"),
          body("Book a call with the team, or send us an email."),
          actions([
            button(
              { label: "Book a call", href: "/contact" },
              { variant: "dark" },
            ),
            button(
              // Their address: only the admin knows it.
              { label: "Email us", href: "" },
              { variant: "link" },
            ),
          ]),
        ],
        28,
      ),
    ],
  },
  "limited-offer": {
    name: "Limited-time offer",
    description:
      "A discount code with a live countdown to when it ends. It stops showing once the time is up.",
    goal: "convert",
    kind: "modal",
    fit: ["any", "pricing"],
    look: dark,
    settings: (base) => ({
      width: 520,
      phone: "sheet",
      entrance: { ...base.entrance, type: "pop", easing: "spring" },
      triggers: { ...base.triggers, delay: 5 },
      frequency: { ...base.frequency, cap: "session" },
    }),
    content: (make) => [
      card("Offer", [
        tag("Limited-time offer", "var(--lime)"),
        heading("Take {discount} off before it ends", "h3"),
        body(
          "Use the code {code} at checkout. The offer ends when the timer runs out.",
          "var(--fog)",
        ),
        countdown(make, { align: "left", ending: "overlay" }),
        actions([
          button(
            { label: "See plans", href: "/pricing" },
            { variant: "accent" },
          ),
          noThanks("No thanks", "#ffffff"),
        ]),
      ]),
    ],
  },
  "pick-up": {
    name: "Pick up where you left off",
    description:
      "A bar for returning visitors who aren't signed in, inviting them to sign in or finish signing up. Once a visit.",
    goal: "convert",
    kind: "banner",
    fit: ["any", "signup"],
    settings: (base) => ({
      position: "bottom",
      audience: { match: "all", conditions: [returning, signedOut] },
      triggers: { ...base.triggers, delay: 3 },
    }),
    content: () => [
      bar("Pick up", [
        // Returning and signed out takes in customers who signed out too,
        // so it offers both.
        text("Welcome back. Pick up where you left off.", { preset: "body" }),
        button(
          { label: "Sign in", href: "/sign-in" },
          { variant: "outline-dark" },
        ),
        button(
          { label: "Create your account", href: "/sign-up" },
          { variant: "accent" },
        ),
      ]),
    ],
  },
} satisfies Starters<string>;
