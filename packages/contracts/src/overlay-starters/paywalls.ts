/*
 * Paywalls (PRD 94): what a Locked block shows visitors without access.
 * `{page title}` and `{plan}` are filled in on the page, from the page
 * and the lock; the gallery shows samples. The email starter never says
 * `{plan}`: an email lock has no plan to name.
 */

import type { OverlaySettings } from "../overlays.js";
import type { BlockSpec } from "../site-template/build.js";
import { section, sx } from "../site-template/presets/kit.js";
import { heading, type Starters, tag } from "./kit.js";

/** A paywall's own blocks: why it's locked, the plans that open it, sign in. */
const why = (value = "") =>
  ({ block: "PaywallWhy", props: { text: value } }) satisfies BlockSpec;
const plansBlock = (props: Record<string, unknown> = {}) =>
  ({
    block: "PaywallPlans",
    props: {
      label: "Choose {plan}",
      freeLabel: "Create a free account",
      features: true,
      ...props,
    },
  }) satisfies BlockSpec;
const signIn = (value = "Already a member?") =>
  ({
    block: "PaywallSignIn",
    props: { text: value, label: "Sign in" },
  }) satisfies BlockSpec;
/** A paywall's copy, centred in its card, with room for nothing to close. */
const paywallCard = (name: string, children: BlockSpec[], padding = 40) =>
  section(
    {
      name,
      style: sx(
        {
          padding,
          gap: 14,
          alignItems: "center",
          textAlign: "center",
        },
        undefined,
        { padding: 24, gap: 12 },
      ),
    },
    children,
  );
const inPlace =
  (fade: boolean) =>
  (base: OverlaySettings): Partial<OverlaySettings> => ({
    paywall: { ...base.paywall, display: "inline", fade },
  });

export const paywallStarters = {
  "paywall-keep-reading": {
    name: "Subscribe to keep reading",
    description:
      "In place of what's locked, the text above fading into it, with the plans that open it.",
    goal: "convert",
    kind: "paywall",
    fit: ["articles"],
    settings: inPlace(true),
    content: ({ title }) => [
      paywallCard(title, [
        tag("Members only"),
        heading("Subscribe to keep reading", "h3"),
        why(),
        plansBlock(),
        signIn(),
      ]),
    ],
  },
  "paywall-members": {
    name: "Members only",
    description:
      "Over the page, which fades behind it: for pages that are all for members.",
    goal: "convert",
    kind: "paywall",
    fit: ["articles"],
    settings: (base) => ({
      paywall: { ...base.paywall, display: "page" },
      width: 560,
    }),
    content: ({ title }) => [
      paywallCard(title, [
        tag("Members only"),
        heading("{page title} is for members", "h3"),
        why(),
        plansBlock(),
        signIn(),
      ]),
    ],
  },
  "paywall-upgrade": {
    name: "Upgrade to Pro",
    description:
      "A short card in place of a locked section, for people already signed in.",
    goal: "convert",
    kind: "paywall",
    fit: ["articles", "signup"],
    settings: inPlace(false),
    content: ({ title }) => [
      paywallCard(
        title,
        [
          tag("{plan}"),
          heading("Upgrade to {plan} to see this", "h4"),
          why(),
          plansBlock({ features: false }),
        ],
        32,
      ),
    ],
  },
  "paywall-free-account": {
    name: "Free with an account",
    description:
      "Sign up to read: for content that's free once someone has an account.",
    goal: "convert",
    kind: "paywall",
    fit: ["articles"],
    settings: inPlace(true),
    content: ({ title }) => [
      paywallCard(title, [
        tag("Free to read"),
        heading("Create a free account to keep reading", "h3"),
        why(),
        plansBlock({ freeLabel: "Sign up free" }),
        signIn(),
      ]),
    ],
  },
  "paywall-free-with-email": {
    name: "Free with your email",
    description:
      "Leave an email to read on: for content that's free to anyone on your list. Email locks without a paywall of their own show it plainly.",
    goal: "convert",
    kind: "paywall",
    fit: ["articles"],
    settings: inPlace(true),
    content: ({ title }) => [
      paywallCard(title, [
        tag("Free to read"),
        heading("Leave your email to keep reading", "h3"),
        why(),
        plansBlock({ emailLabel: "Read on free" }),
      ]),
    ],
  },
} satisfies Starters<string>;
