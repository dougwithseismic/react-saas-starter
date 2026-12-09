/*
 * A platform WithSeismic Starter is compared with (PRD 115). One entry makes its
 * page at /compare/starter-vs-<key>, its "Alternatives to" page at
 * /alternatives/<key> (part B), its card and its alternatives entry on
 * /compare, its link in the footer (with `footer`) and, with `cost`, its
 * bars in the cost charts. Every claim about the
 * platform comes from docs/MARKET.md or the ledgers in docs/market/, with its
 * source and the date it was read; a claim they mark unconfirmed stays off
 * the page.
 */
import type { OwnTopic } from "../../versus.js";

/** The hub's groups, in the order /compare shows them. */
export const competitorGroups = [
  "creators",
  "newsletters",
  "sites",
  "commerce",
  "builders",
  "kits",
] as const;
export type CompetitorGroup = (typeof competitorGroups)[number];

/**
 * Where a claim was read, and when (YYYY-MM-DD). `fees`: it backs the cost
 * chart's figures, so the chart lists it under the bars.
 */
export type Source = {
  label: string;
  href: string;
  read: string;
  fees?: boolean;
};

export type Verdict = "yes" | "partly" | "no";

/** A row of the comparison matrix: a feature, and each side's verdict. */
export type CompetitorRow = {
  feature: string;
  note?: string;
  us: Verdict;
  /** Our verdict in words, like "You host it". */
  usText?: string;
  them: Verdict;
  themText?: string;
};

/** One of a platform's plans, as a bar in the cost chart. */
export type CompetitorCost = {
  /** The bar's name, like "Skool Pro", when there's more than one; the platform's name otherwise. */
  name?: string;
  plan: string;
  /** The plan's price a month. */
  monthly: number;
  /** Its cut plus card fees, in percent of revenue. */
  percent: number;
  /** A fee per order, like a card's 30¢. */
  perOrder: number;
  note?: string;
};

/**
 * Its "Alternatives to <name>" page (PRD 115, part B), and its line on the
 * other platforms' alternatives pages.
 */
export type CompetitorAlternatives = {
  /** What it's best for, in a few words, as its line on other platforms' alternatives pages. */
  bestFor: string;
  /**
   * Why people look for an alternative to it, two to four: a heading of a
   * few words and a sentence, every one from its sources.
   */
  reasons: { title: string; text: string }[];
  /**
   * The other platforms its page lists after WithSeismic Starter, by key,
   * closest first: three to six, each in the competitors list.
   */
  others: string[];
  /** It's free itself, so its page doesn't offer WithSeismic Starter as the free alternative. */
  free?: boolean;
};

export type Competitor = {
  /** The address's last part: /compare/starter-vs-<key> and /alternatives/<key>. */
  key: string;
  /** As the platform writes it, in plain text: never a logo. */
  name: string;
  group: CompetitorGroup;
  /** A feature icon for its card on /compare (kit/glyph.tsx). */
  icon: string;
  /** What it is, in a line, for its card on /compare. */
  what: string;
  /** The page's title and description, for search and link previews. */
  title: string;
  description: string;
  hero: {
    /** The one-line answer, under the two names. */
    title: string;
    text: string;
    /** Up to three tiles. */
    stats: { value: string; label: string }[];
  };
  /**
   * What you rent on their platform, per topic. `us` replaces what
   * WithSeismic Starter's side says by default (ownedHere in pages.ts).
   */
  rent: { topic: OwnTopic; them: string; us?: string }[];
  /** Feature keys from the catalogue whose clips answer this platform. */
  clips: string[];
  /** The matrix. The platform must win at least three rows. */
  rows: CompetitorRow[];
  /** "Choose WithSeismic Starter if…" and "Choose <name> if…". */
  picks: { us: string; them: string };
  /**
   * Its published fees, for the cost chart: a bar per plan worth showing
   * (the cheapest that fits, and one that wins at higher sales), on annual
   * billing where it's offered and US cards. Leave it out where no fees
   * apply.
   */
  cost?: CompetitorCost[];
  /** The example agent session, when the page's default doesn't fit. */
  session?: { ask: string; steps: string[]; result: string };
  /** How to move over, step by step. */
  switching: { title: string; text: string; icon: string }[];
  faqs: { question: string; answer: string }[];
  /** Where every claim about the platform on its page was read. */
  sources: Source[];
  alternatives: CompetitorAlternatives;
  /** Listed in the site footer's Compare column. */
  footer?: boolean;
};
