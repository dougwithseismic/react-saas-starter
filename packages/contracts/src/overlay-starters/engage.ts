/*
 * Engage: starters that keep people around, like referring a friend
 * through the affiliate program (PRD 21, on its real terms) or following
 * along elsewhere.
 */
import { affiliateTerms } from "../affiliates.js";
import { button } from "../site-template/presets/kit.js";
import { sitemap } from "../site-template/sitemap.js";
import {
  actions,
  articlePages,
  body,
  card,
  heading,
  noThanks,
  onPages,
  type Starters,
  signedIn,
  tag,
} from "./kit.js";

/** "20% of what they pay for their first 12 months", from the program's terms. */
function commission() {
  const { commissionPercent, commissionMonths } = affiliateTerms;
  const months =
    commissionMonths === null
      ? "for as long as they stay"
      : commissionMonths === 1
        ? "for their first month"
        : `for their first ${commissionMonths} months`;
  return `${commissionPercent}% of what they pay ${months}`;
}

export const engageStarters = {
  "refer-friend": {
    name: "Refer a friend",
    description:
      "Your affiliate program's terms and a link to join it, for signed-in visitors. Once a month at most.",
    goal: "engage",
    kind: "corner",
    fit: ["signup"],
    settings: (base) => ({
      width: 380,
      audience: { match: "all", conditions: [signedIn] },
      triggers: { ...base.triggers, visitPages: 2 },
      frequency: {
        ...base.frequency,
        cap: "days",
        days: 30,
        stopWhen: "acted",
      },
    }),
    content: () => [
      card(
        "Refer a friend",
        [
          tag("Refer a friend"),
          heading("Know someone who'd like this?", "h5"),
          body(`Join the affiliate program and earn ${commission()}.`),
          actions([
            button(
              { label: "Join the program", href: sitemap.affiliates },
              { variant: "dark" },
            ),
            noThanks("Not now"),
          ]),
        ],
        28,
      ),
    ],
  },
  "follow-along": {
    name: "Follow along",
    description:
      "Links to your social profiles near the end of articles. Point each one at your own.",
    goal: "engage",
    kind: "corner",
    fit: ["articles"],
    settings: (base) => ({
      width: 380,
      ...onPages(...articlePages),
      triggers: { ...base.triggers, scroll: 75 },
      frequency: {
        ...base.frequency,
        cap: "days",
        days: 14,
        stopWhen: "acted",
      },
    }),
    content: () => [
      card(
        "Follow along",
        [
          heading("Enjoying this?", "h5"),
          body("Follow along for new posts and what we're working on."),
          actions([
            button(
              { label: "X", href: "https://x.com" },
              { variant: "outline-dark" },
            ),
            button(
              { label: "LinkedIn", href: "https://www.linkedin.com" },
              { variant: "outline-dark" },
            ),
            button(
              { label: "GitHub", href: "https://github.com" },
              { variant: "outline-dark" },
            ),
          ]),
        ],
        28,
      ),
    ],
  },
} satisfies Starters<string>;
