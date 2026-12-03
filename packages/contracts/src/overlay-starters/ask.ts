/*
 * Ask your visitors: one question, or two, each with the score its
 * results show (PRD 95): an NPS from a 0–10 rating, a CSAT from five
 * faces, a share of thumbs up, product–market fit, and each choice's share.
 * The question is the field's label, so the results read it back.
 */
import {
  articlePages,
  form,
  formBlock,
  onPages,
  options,
  returning,
  type Starters,
  signedIn,
  unanswered,
  visitsAtLeast,
  when,
} from "./kit.js";

const thanks = {
  submitLabel: "Send",
  successTitle: "Thank you",
  successMessage: "Thanks for taking the time.",
};

export const askStarters = {
  nps: {
    name: "NPS survey",
    description:
      "How likely they are to recommend you, from 0 to 10, then why. For signed-in or returning visitors, asked again 90 days after they answer.",
    goal: "ask",
    kind: "corner",
    fit: ["signup", "any"],
    settings: (base) => ({
      width: 440,
      phone: "sheet",
      audience: {
        match: "all",
        conditions: [
          { type: "group", match: "any", conditions: [signedIn, returning] },
          unanswered(90),
        ],
      },
      triggers: { ...base.triggers, delay: 20 },
      frequency: {
        ...base.frequency,
        cap: "days",
        days: 90,
        stopWhen: "never",
      },
    }),
    form: () =>
      form(
        [
          {
            key: "recommend",
            type: "rating",
            label:
              "How likely are you to recommend us to a friend or colleague?",
            required: true,
            min: 0,
            max: 10,
            style: "numbers",
            lowLabel: "Not likely",
            highLabel: "Very likely",
          },
          {
            key: "improve",
            type: "textarea",
            label: "What would make it a 10?",
            showIf: when("f1", "lt", "9"),
          },
          {
            key: "love",
            type: "textarea",
            label: "What do you love most?",
            showIf: when("f1", "gt", "8"),
          },
        ],
        thanks,
      ),
    content: ({ formId }) => [formBlock(formId, { title: "Got a moment?" })],
  },
  "heard-about": {
    name: "How did you hear about us?",
    description:
      "Where visitors first heard of you, with a box for anywhere else. On their second page, asked once.",
    goal: "ask",
    kind: "corner",
    fit: ["any", "signup"],
    settings: (base) => ({
      width: 400,
      phone: "sheet",
      audience: { match: "all", conditions: [unanswered()] },
      triggers: { ...base.triggers, visitPages: 2 },
      frequency: { ...base.frequency, cap: "once" },
    }),
    form: () =>
      form(
        [
          {
            key: "heard_from",
            type: "radio",
            label: "How did you hear about us?",
            required: true,
            audience: true,
            options: options(
              ["search", "Search engine"],
              ["friend", "A friend or colleague"],
              ["social", "Social media"],
              ["podcast", "A podcast or YouTube"],
              ["ai", "An AI assistant (ChatGPT, Claude, Perplexity…)"],
              ["article", "An article or newsletter"],
            ),
            other: true,
          },
        ],
        { ...thanks, successTitle: "Thanks for telling us" },
      ),
    content: ({ formId }) => [formBlock(formId, { title: "Quick question" })],
  },
  feedback: {
    name: "One-question feedback",
    description:
      "A one-to-five rating in the corner, once visitors near the end. Once a month.",
    goal: "ask",
    kind: "corner",
    fit: ["articles", "any"],
    settings: (base) => ({
      triggers: { ...base.triggers, scroll: 70 },
      frequency: { ...base.frequency, cap: "days", days: 30 },
    }),
    form: () =>
      form(
        [
          {
            key: "ease",
            type: "rating",
            label: "Your answer",
            required: true,
            min: 1,
            max: 5,
            lowLabel: "Very hard",
            highLabel: "Very easy",
          },
        ],
        {
          submitLabel: "Send",
          successTitle: "Thank you",
          successMessage: "Every answer is read by the team.",
        },
      ),
    content: ({ formId }) => [
      formBlock(formId, { title: "How easy was it to find what you needed?" }),
    ],
  },
  "what-brings-you": {
    name: "What brings you here?",
    description:
      "One tap on why they came, without cookies or anything personal. Asked once.",
    goal: "ask",
    kind: "modal",
    fit: ["any"],
    settings: (base) => ({
      width: 440,
      phone: "sheet",
      triggers: { ...base.triggers, delay: 15 },
      frequency: { ...base.frequency, cap: "once", days: 7 },
    }),
    form: () =>
      form(
        [
          {
            key: "reason",
            type: "radio",
            label: "I'm here because I'm…",
            required: true,
            options: [
              { value: "looking", label: "Just looking around" },
              { value: "comparing", label: "Comparing tools" },
              { value: "ready", label: "Ready to sign up" },
              { value: "customer", label: "Already a customer" },
            ],
          },
        ],
        {
          submitLabel: "Send",
          successTitle: "Thanks for telling us",
          successMessage: "Here's to finding what you came for.",
        },
      ),
    content: ({ formId }) => [
      formBlock(formId, {
        title: "What brings you here today?",
        text: "One tap helps us show you the right things. No cookies, nothing personal.",
      }),
    ],
  },
  csat: {
    name: "Satisfaction (CSAT)",
    description:
      "How satisfied they are, as five faces, for signed-in visitors a few pages in. Once a month.",
    goal: "ask",
    kind: "corner",
    fit: ["signup"],
    settings: (base) => ({
      width: 400,
      phone: "sheet",
      audience: { match: "all", conditions: [signedIn] },
      triggers: { ...base.triggers, visitPages: 3 },
      frequency: { ...base.frequency, cap: "days", days: 30 },
    }),
    form: () =>
      form(
        [
          {
            key: "satisfied",
            type: "rating",
            label: "How satisfied are you with us so far?",
            required: true,
            min: 1,
            max: 5,
            style: "faces",
            lowLabel: "Very unsatisfied",
            highLabel: "Very satisfied",
          },
          {
            key: "better",
            type: "textarea",
            label: "What could we do better?",
            showIf: when("f1", "lt", "4"),
          },
        ],
        thanks,
      ),
    content: ({ formId }) => [
      formBlock(formId, { title: "How are we doing?" }),
    ],
  },
  "page-helpful": {
    name: "Was this page helpful?",
    description:
      "Thumbs up or down near the end of articles and docs, and what was missing after a thumbs down.",
    goal: "ask",
    kind: "corner",
    fit: ["articles"],
    settings: (base) => ({
      width: 340,
      ...onPages(...articlePages),
      triggers: { ...base.triggers, scroll: 80 },
      frequency: { ...base.frequency, cap: "session", stopWhen: "never" },
    }),
    form: () =>
      form(
        [
          {
            key: "helpful",
            type: "rating",
            label: "Was this page helpful?",
            required: true,
            style: "thumbs",
            min: 0,
            max: 1,
            lowLabel: "Not really",
            highLabel: "Yes",
          },
          {
            key: "missing",
            type: "textarea",
            label: "What was missing?",
            showIf: when("f1", "lt", "1"),
          },
        ],
        { ...thanks, successMessage: "It helps us make these pages better." },
      ),
    content: ({ formId }) => [formBlock(formId, { title: "Quick question" })],
  },
  "what-stopped-you": {
    name: "What stopped you today?",
    description:
      "An exit survey on the pricing page: what's holding visitors back, with a box for anything else. Once a month.",
    goal: "ask",
    kind: "modal",
    fit: ["pricing"],
    settings: (base) => ({
      width: 480,
      phone: "sheet",
      ...onPages("/pricing"),
      triggers: { ...base.triggers, exitIntent: true },
      frequency: { ...base.frequency, cap: "days", days: 30 },
    }),
    form: () =>
      form(
        [
          {
            key: "stopped",
            type: "radio",
            label: "What stopped you from signing up today?",
            required: true,
            options: options(
              ["price", "It's too expensive"],
              ["feature", "It's missing something I need"],
              ["looking", "I'm just looking"],
              ["team", "I need to ask my team"],
            ),
            other: true,
          },
          {
            key: "missing",
            type: "text",
            label: "What's missing?",
            showIf: when("f1", "equals", "feature"),
          },
        ],
        {
          ...thanks,
          successMessage: "Your answer helps us make this page clearer.",
        },
      ),
    content: ({ formId }) => [
      formBlock(formId, {
        kicker: "Before you go",
        title: "Can we ask what stopped you?",
        text: "One tap, and it helps us make this page better for the next person.",
      }),
    ],
  },
  "pricing-clarity": {
    name: "Pricing clarity check",
    description:
      "Asks whether anything about pricing is unclear, after 30 seconds on the pricing page.",
    goal: "ask",
    kind: "corner",
    fit: ["pricing"],
    settings: (base) => ({
      width: 380,
      phone: "sheet",
      ...onPages("/pricing"),
      triggers: { ...base.triggers, delay: 30 },
      frequency: { ...base.frequency, cap: "days", days: 30 },
    }),
    form: () =>
      form(
        [
          {
            key: "unclear",
            type: "radio",
            label: "Is anything unclear about our pricing?",
            required: true,
            options: options(
              ["no", "No, it's clear"],
              ["yes", "Yes, something is"],
            ),
          },
          {
            key: "what",
            type: "textarea",
            label: "What's unclear?",
            showIf: when("f1", "equals", "yes"),
          },
        ],
        thanks,
      ),
    content: ({ formId }) => [formBlock(formId, { title: "Quick question" })],
  },
  "describes-you": {
    name: "Which best describes you?",
    description:
      "A visitor's role in one tap, with a box for anything else. On their second visit, asked once.",
    goal: "ask",
    kind: "corner",
    fit: ["any"],
    settings: (base) => ({
      width: 380,
      phone: "sheet",
      audience: { match: "all", conditions: [visitsAtLeast(2), unanswered()] },
      triggers: { ...base.triggers, delay: 10 },
      frequency: { ...base.frequency, cap: "once" },
    }),
    form: () =>
      form(
        [
          {
            key: "role",
            type: "radio",
            label: "Which best describes you?",
            required: true,
            audience: true,
            options: options(
              ["founder", "Founder or owner"],
              ["marketing", "Marketing"],
              ["product", "Product or design"],
              ["engineering", "Engineering"],
              ["sales", "Sales or support"],
            ),
            other: true,
          },
        ],
        {
          ...thanks,
          successMessage: "That helps us show you what's most useful.",
        },
      ),
    content: ({ formId }) => [formBlock(formId, { title: "Help us help you" })],
  },
  "build-next": {
    name: "What should we build next?",
    description:
      "An open question for signed-in visitors about what they'd like next. Every two months at most.",
    goal: "ask",
    kind: "corner",
    fit: ["signup"],
    settings: (base) => ({
      width: 400,
      phone: "sheet",
      audience: { match: "all", conditions: [signedIn] },
      triggers: { ...base.triggers, delay: 30 },
      frequency: { ...base.frequency, cap: "days", days: 60 },
    }),
    form: () =>
      form(
        [
          {
            key: "next",
            type: "textarea",
            label: "What should we build next?",
            required: true,
            placeholder: "A feature, an integration, a fix…",
          },
        ],
        { ...thanks, successMessage: "Every idea goes on our list." },
      ),
    content: ({ formId }) => [
      formBlock(formId, {
        kicker: "Your ideas",
        title: "Help shape what's next",
      }),
    ],
  },
  pmf: {
    name: "Product–market fit",
    description:
      "How they'd feel if they could no longer use you, then why. For signed-in visitors, asked once.",
    goal: "ask",
    kind: "modal",
    fit: ["signup"],
    settings: (base) => ({
      width: 480,
      phone: "sheet",
      audience: { match: "all", conditions: [signedIn] },
      triggers: { ...base.triggers, delay: 20 },
      frequency: { ...base.frequency, cap: "once" },
    }),
    form: () =>
      form(
        [
          {
            key: "disappointed",
            type: "radio",
            label: "How would you feel if you could no longer use us?",
            required: true,
            options: options(
              ["very", "Very disappointed"],
              ["somewhat", "Somewhat disappointed"],
              ["not", "Not disappointed"],
            ),
          },
          {
            key: "why",
            type: "textarea",
            label: "What's the main reason for your answer?",
            showIf: when("f1", "filled"),
          },
        ],
        thanks,
      ),
    content: ({ formId }) => [
      formBlock(formId, {
        kicker: "Two quick questions",
        title: "Help us understand what matters to you",
      }),
    ],
  },
} satisfies Starters<string>;
