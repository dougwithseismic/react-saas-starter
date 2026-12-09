/*
 * The comparison pages against named platforms (PRD 115), built from the
 * competitors list: a page per platform, an "Alternatives to" page per
 * platform (part B), and the hub at /compare listing every comparison by
 * group, every alternatives page and the creators' cost chart. Each
 * comparison runs hero → own vs rent → the clips that answer the platform
 * → the matrix → the cost chart (where fees apply) → an example agent
 * session → how to switch → questions → the usual closing call to action.
 * Each alternatives page runs hero → why people look → the alternatives,
 * WithSeismic Starter first → the cost chart across them (where fees
 * apply) → questions → the closing call to action. The research behind
 * each entry is in docs/market/ and docs/MARKET.md.
 */
import { featureByKey } from "../../feature-catalogue.js";
import {
  type CostPlatform,
  isOwnTopic,
  type OwnTopic,
  ownTopicLabels,
} from "../../versus.js";
import type { BlockSpec, TemplatePage } from "../build.js";
import { canyon, canyonSlides, closingBand, featureClip } from "../features.js";
import {
  alternativesPath,
  codeAndDemo,
  sitemap,
  versusPath,
} from "../sitemap.js";
import { competitors } from "./competitors.js";
import {
  type Competitor,
  type CompetitorGroup,
  competitorGroups,
  type Source,
} from "./types.js";

const us = "WithSeismic Starter";

/**
 * Every comparison opens on a photograph (PRD 133, part B), one canyon per
 * group, and its two buttons: the code, free on GitHub, then the demo
 * (docs/DECISIONS.md, 2026-12-07).
 */
const groupCanyon: Record<CompetitorGroup, number> = {
  creators: 4,
  newsletters: 4,
  sites: 1,
  commerce: 3,
  builders: 2,
  kits: 2,
};

/** What WithSeismic Starter's side of the ownership grid says, unless an entry says otherwise. */
export const ownedHere: Record<OwnTopic, string> = {
  code: "Every line, in your own Git repository. Change any of it, with Claude Code or by hand.",
  members:
    "Your members, their progress and their orders, in your own Postgres database.",
  payments:
    "Your own Stripe account, in your name, with no cut on top of Stripe's fees.",
  domain:
    "Your domain, with email sent from it through your own provider, so the reputation is yours.",
  roadmap:
    "Yours. Build what you need with an agent, and take new features from WithSeismic Starter when you want them.",
  design:
    "Every block, colour and font, restyled in the editor or in the code.",
  leaving:
    "Nothing to leave. It's your code and your database, on any host you like.",
};

/**
 * Our bar in the cost charts. WithSeismic Starter is free (PRD 133), so the bar
 * is hosting and Stripe's fees in your own account. $20 is Railway Pro's
 * minimum, which covers a typical always-on app with Postgres (about $18.75
 * of usage; docs/market/sites-commerce.md, "Railway").
 */
export const ourCost: CostPlatform = {
  name: us,
  plan: "Free, hosted on Railway",
  monthly: 20,
  percent: 3.6,
  perOrder: 0.3,
  note: "The code is free. The $20 is Railway Pro's minimum, which covers a typical app with Postgres, plus Stripe's 2.9% + 30¢ a card and 0.7% for Stripe Billing on subscriptions, in your own account. Email is the only thing left out.",
  us: true,
};

const ourSources: Source[] = [
  {
    label: "Stripe's pricing",
    href: "https://stripe.com/pricing",
    read: "2026-12-01",
  },
  {
    label: "Stripe Billing's pricing",
    href: "https://stripe.com/billing/pricing",
    read: "2026-12-01",
  },
  {
    label: "Railway's pricing",
    href: "https://railway.com/pricing",
    read: "2026-12-03",
  },
  {
    label: "Railway's plans",
    href: "https://docs.railway.com/reference/pricing/plans",
    read: "2026-12-03",
  },
];

/** The cost charts' slider: monthly sales, in dollars. */
const revenue = { min: 1000, max: 50000, step: 1000, default: 10000 };
const averageOrder = 10;
const footnote =
  "Assumes US cards, annual billing, the cheapest plan that fits and an average order of $10, like a $10 monthly membership. WithSeismic Starter is free, so our bar is $20 a month of hosting on Railway and Stripe's fees, and leaves out only email, which you pay your provider for directly.";

/** The connect line for this site's agent tools: the public ones need no token. */
export const agentCommand =
  "claude mcp add --transport http starter https://mcp.starter.withseismic.com";

/** The example session on a page whose entry doesn't bring its own. */
const defaultSession = {
  ask: "Add a “Book a call” section to the pricing page, and test it against the page as it is.",
  steps: [
    "Read docs/handbook/23-site-editor.md",
    "Read docs/handbook/24-experiments.md",
    "Draft the section on /pricing with the site's tools",
    "Start an A/B test: the page as it is against the new section",
    "Run pnpm verify: types, lint and tests pass",
  ],
  result:
    "Done. The test is running at 50/50, and Admin → Experiments shows which one wins.",
};

const groupInfo: Record<
  CompetitorGroup,
  { kicker: string; title: string; text: string }
> = {
  creators: {
    kicker: "Creators",
    title: "Courses, memberships and communities.",
    text: "The platforms creators and experts rent today, against a site they own.",
  },
  newsletters: {
    kicker: "Newsletters",
    title: "Newsletters and publishing.",
    text: "Where you'd send the newsletter and sell paid posts, against sending from your own domain.",
  },
  sites: {
    kicker: "Sites",
    title: "Site builders and publishing tools.",
    text: "Where you'd build the marketing site, against an editor on code you own.",
  },
  commerce: {
    kicker: "Commerce",
    title: "Stores and checkouts.",
    text: "Where you'd sell products, against a store in your own Stripe account.",
  },
  builders: {
    kicker: "Builders",
    title: "AI and no-code builders.",
    text: "Where you'd build an app from a prompt or a visual editor, against a tested codebase you own.",
  },
  kits: {
    kicker: "Starter kits",
    title: "Other starter kits, and building it yourself.",
    text: "For people who'd write the code anyway: what WithSeismic Starter saves you, and what it doesn't.",
  },
};

/**
 * WithSeismic Starter's line on an alternatives page, by the group of the
 * platform the page is about.
 */
const ourAlternative: Record<CompetitorGroup, string> = {
  creators:
    "Courses, memberships, a community, a newsletter and a store in one free codebase you own, with members in your own database and payments in your own Stripe account. You host it and extend it with Claude Code.",
  newsletters:
    "A newsletter sent from your own domain, with paid posts, courses, a community and a store beside it, in one free codebase you own. No cut of your subscriptions; you host it.",
  sites:
    "An editor owners use without code, on a free codebase you own, with members, plans, courses and a store on your own Stripe already built. You host it and extend it with Claude Code.",
  commerce:
    "A store, digital downloads, plans and courses on your own Stripe, with no platform fee, in one free codebase you own. You host it and extend it with Claude Code.",
  builders:
    "A tested business codebase you own: billing, the admin, the editor and the store already built, extended with Claude Code or any agent. No credits; you host it.",
  kits: "A free, MIT-licensed codebase with the site, editor, billing, courses, community and store already built and tested, with a handbook page for every part.",
};

const score = { yes: 2, partly: 1, no: 0 } as const;
/** The rows where the platform comes out ahead of us. */
export const theirWins = (entry: Competitor) =>
  entry.rows.filter((row) => score[row.them] > score[row.us]).length;

const dateText = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

/** "Rent" and its forms, as a word, not inside "current" or "parent". */
const rentWord = /\brent(?:s|ed|ing|al)?\b/i;

/**
 * What's wrong with a competitor entry, a line each: an address that isn't
 * one, a clip the catalogue doesn't have, a matrix that doesn't give the
 * platform the rows it wins, a source without its date.
 */
export function competitorIssues(entry: Competitor): string[] {
  const issues: string[] = [];
  const at = `Competitor "${entry.key}"`;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(entry.key))
    issues.push(`${at}: its key must be lowercase words joined by hyphens`);
  if (!entry.name.trim()) issues.push(`${at}: it needs a name`);
  if (!competitorGroups.includes(entry.group))
    issues.push(`${at}: "${entry.group}" isn't a group`);
  for (const key of entry.clips)
    if (!featureByKey(key))
      issues.push(`${at}: no feature "${key}" in the catalogue for its clip`);
  const wins = theirWins(entry);
  if (wins < 3)
    issues.push(
      `${at}: ${entry.name} wins ${wins} row${wins === 1 ? "" : "s"} of the matrix; give it the rows it really wins, at least three`,
    );
  if (entry.hero.stats.length > 3)
    issues.push(`${at}: the hero holds three stats at most`);
  const topics = entry.rent.map((item) => item.topic);
  for (const topic of topics)
    if (!isOwnTopic(topic)) issues.push(`${at}: "${topic}" isn't a topic`);
  if (new Set(topics).size !== topics.length)
    issues.push(`${at}: each topic goes in the ownership grid once`);
  if (!entry.sources.length)
    issues.push(`${at}: every claim needs its source, and it has none`);
  for (const source of entry.sources) {
    if (!/^https:\/\//.test(source.href))
      issues.push(`${at}: "${source.label}" needs an https address`);
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(source.read) ||
      Number.isNaN(Date.parse(source.read))
    )
      issues.push(`${at}: "${source.label}" needs the date it was read`);
  }
  const { bestFor, reasons, others } = entry.alternatives;
  if (!bestFor.trim())
    issues.push(`${at}: its alternatives page needs what it's best for`);
  if (reasons.length < 2 || reasons.length > 4)
    issues.push(
      `${at}: give two to four reasons people look for an alternative`,
    );
  if (reasons.some((reason) => !reason.title.trim() || !reason.text.trim()))
    issues.push(`${at}: each reason needs a heading and a sentence`);
  if (others.length < 3 || others.length > 6)
    issues.push(`${at}: its alternatives page lists three to six others`);
  if (others.includes(entry.key))
    issues.push(`${at}: it can't be its own alternative`);
  if (new Set(others).size !== others.length)
    issues.push(`${at}: each alternative goes on its page once`);
  if (entry.cost?.length) {
    for (const plan of entry.cost)
      for (const [name, value] of Object.entries({
        monthly: plan.monthly,
        percent: plan.percent,
        perOrder: plan.perOrder,
      }))
        if (!Number.isFinite(value) || value < 0)
          issues.push(
            `${at}: the cost of "${plan.plan}" needs its ${name} as a number, 0 or more`,
          );
    if (entry.cost.length > 1 && entry.cost.some((plan) => !plan.name))
      issues.push(`${at}: with more than one plan, each bar needs its name`);
    if (!entry.sources.some((source) => source.fees))
      issues.push(`${at}: its fees need a source marked fees: true`);
  }
  // Another starter kit's code is owned too, so neither of its pages says
  // "rent", and its licence grid labels its own columns.
  if (entry.group === "kits") {
    const page = versusPage(entry);
    if (rentWord.test(JSON.stringify([page, alternativesPage(entry, [entry])])))
      issues.push(
        `${at}: a starter kit's code is owned too, so its pages can't say "rent"`,
      );
    const grid = page.sections.find(
      (section) => section.block === "OwnVsRent",
    )?.props;
    if (!grid?.themLabel || !grid?.usLabel)
      issues.push(
        `${at}: its licence grid needs its own column labels, or they read "you rent"`,
      );
  }
  return issues;
}

/**
 * Throws on the first broken entry, two with one key, or an alternatives
 * page listing a platform that isn't in the list.
 */
export function checkCompetitors(list: Competitor[]) {
  const issues = list.flatMap(competitorIssues);
  const keys = list.map((entry) => entry.key);
  for (const key of new Set(keys))
    if (keys.filter((each) => each === key).length > 1)
      issues.push(`Competitor "${key}" is listed twice`);
  for (const entry of list)
    for (const key of entry.alternatives.others)
      if (!keys.includes(key))
        issues.push(
          `Competitor "${entry.key}": its alternative "${key}" isn't in the list`,
        );
  if (issues.length) throw new Error(issues.join("\n"));
}

/** A bar per plan the entry shows. */
const costPlatforms = (entry: Competitor): CostPlatform[] =>
  (entry.cost ?? []).map((plan) => ({
    name: plan.name ?? entry.name,
    plan: plan.plan,
    monthly: plan.monthly,
    percent: plan.percent,
    perOrder: plan.perOrder,
    ...(plan.note ? { note: plan.note } : {}),
  }));

const sourceProps = (sources: Source[]) =>
  sources.map(({ label, href, read }) => ({ label, href, read }));

function costCurve(
  props: { kicker: string; title: string; text: string },
  entries: Competitor[],
): BlockSpec | null {
  const platforms = entries.flatMap(costPlatforms);
  if (!platforms.length) return null;
  return {
    block: "CostCurve",
    props: {
      ...props,
      currency: "USD",
      revenue,
      averageOrder,
      platforms: [ourCost, ...platforms],
      footnote,
      sources: sourceProps([
        ...ourSources,
        ...entries.flatMap((entry) =>
          entry.sources.filter((source) => source.fees),
        ),
      ]),
    },
  };
}

/**
 * Every page's answer on updates: a copy is the owner's, and they take
 * WithSeismic Starter's new features when they want them (docs/public/04).
 */
const updatesFaq = {
  question: "Do I get updates?",
  answer:
    "Yes, when you want them. Your copy has no tie to WithSeismic Starter, so nothing changes it behind your back. When the Starter ships a feature you want, bring that one across with git or ask your agent to, and leave the rest.",
  link: {
    label: "How to take new features",
    href: `${sitemap.docs}/take-new-features`,
  },
};

/** "A, B and C". */
const listed = (items: string[]) =>
  items.length > 1
    ? `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`
    : (items[0] ?? "");

/** "Kajabi's pricing (read 1 December 2026), …" */
const datedSources = (entry: Competitor) =>
  listed(
    entry.sources.map(
      (source) => `${source.label} (read ${dateText(source.read)})`,
    ),
  );

/** Where a page's claims come from. */
function sourcesAnswer(entry: Competitor) {
  return `From ${entry.name}'s own pages and published reviews: ${datedSources(entry)}. We check them again before this page changes, and leave out anything we couldn't confirm.`;
}

/** The questions block every page ends on, before the closing band. */
const faqBlock = (intro: string, items: object[]): BlockSpec => ({
  block: "FaqList",
  props: {
    tone: "light",
    anchor: "faqs",
    title: "Questions",
    note: "Straight answers before you switch",
    intro,
    askLabel: "Still have questions?",
    cta: { label: "Ask a question", href: sitemap.contact },
    items,
  },
});

/** The page for one platform, at /compare/starter-vs-<key>. */
/** The own-or-rent grid's head on a platform you'd rent. */
const platformOwnHead = (name: string) => ({
  kicker: "Own or rent",
  title: `What you rent on ${name}, and own here.`,
  text: "The code, the members, the payments and the roadmap: who holds each one, and what happens when you want to change it.",
});

/**
 * The same grid on another starter kit's page: both give you code you own,
 * so it compares the licence and the upkeep, and never says "rent".
 */
const kitOwnHead = (name: string) => ({
  kicker: "Licence and upkeep",
  title: `What comes with ${name}, and what comes with WithSeismic Starter.`,
  text: "Both give you code you own. What differs is what the licence lets you do with it, what it's built on and who keeps it up to date.",
  themLabel: `On ${name}…`,
  usLabel: "Here…",
});

export function versusPage(entry: Competitor): TemplatePage {
  const { name } = entry;
  const kit = entry.group === "kits";
  const session = entry.session ?? defaultSession;
  const wins = theirWins(entry);
  const cost = costCurve(
    {
      kicker: "What it costs",
      title: `What you'd pay a month, here and on ${name}.`,
      text: "Move the slider to your monthly sales. Each bar is the plan's price, plus the percentage taken from every sale, plus the fee on every order.",
    },
    [entry],
  );
  return {
    slug: versusPath(entry.key).slice(1),
    title: entry.title,
    description: entry.description,
    nav: "transparent",
    sections: [
      {
        block: "VersusHero",
        props: {
          kicker: "Compare",
          us,
          them: name,
          title: entry.hero.title,
          text: entry.hero.text,
          stats: entry.hero.stats,
          ...codeAndDemo,
          ...canyon(groupCanyon[entry.group]),
        },
      },
      {
        block: "OwnVsRent",
        props: {
          ...(kit ? kitOwnHead(name) : platformOwnHead(name)),
          them: name,
          items: entry.rent.map((item) => ({
            topic: item.topic,
            label: ownTopicLabels[item.topic],
            them: item.them,
            us: item.us ?? ownedHere[item.topic],
          })),
        },
      },
      ...entry.clips.map((key, index) =>
        featureClip(key, index % 2 ? "dark" : "light"),
      ),
      {
        block: "Comparison",
        props: {
          kicker: "Row by row",
          title: `WithSeismic Starter and ${name}, row by row.`,
          text: `${name} wins ${wins} of these rows, and we've said so. ${kit ? "The rest is what comes built here." : "The rest is where owning it pays."}`,
          us,
          them: name,
          rows: entry.rows,
          picks: [
            { title: "Choose WithSeismic Starter if…", text: entry.picks.us },
            { title: `Choose ${name} if…`, text: entry.picks.them },
          ],
        },
      },
      ...(cost ? [cost] : []),
      {
        block: "AgentSession",
        props: {
          kicker: "Extend it with an agent",
          title: "Ask for a change. Review it. Ship it.",
          text: "The codebase follows best practice and documents itself, so Claude Code or any agent can change it safely. Connect yours to this site's own tools with the line below.",
          label: "Example session",
          ask: session.ask,
          // The editor's lists hold items, so each step is { text }.
          steps: session.steps.map((text) => ({ text })),
          result: session.result,
          command: agentCommand,
        },
      },
      {
        block: "ProcessSteps",
        props: {
          title: `Moving over\nfrom ${name}`,
          text: `How a ${name} business moves onto WithSeismic Starter, at your own pace.`,
          stepLabel: "Step",
          steps: entry.switching,
        },
      },
      faqBlock(`What people ask before they move from ${name}.`, [
        ...entry.faqs,
        updatesFaq,
        {
          question: `Where do these facts about ${name} come from?`,
          answer: sourcesAnswer(entry),
        },
      ]),
      closingBand(),
    ],
  };
}

/** The icons for an alternatives page's reasons, in turn. */
const reasonIcons = ["card", "key", "database", "layers"];

/** The platforms an entry's alternatives page lists after us, in its order. */
const alternativesOf = (entry: Competitor, list: Competitor[]) =>
  entry.alternatives.others.flatMap((key) => {
    const other = list.find((each) => each.key === key);
    return other ? [other] : [];
  });

/**
 * The "Alternatives to <name>" page, at /alternatives/<key> (PRD 115,
 * part B): why people look, WithSeismic Starter and the platforms its entry
 * lists, each with what it's best for and a link to its comparison, what
 * staying costs, the cost chart across them where fees apply, and
 * questions.
 */
export function alternativesPage(
  entry: Competitor,
  list: Competitor[] = competitors,
): TemplatePage {
  const { name } = entry;
  const others = alternativesOf(entry, list);
  const count = others.length + 1;
  const cost = costCurve(
    {
      kicker: "What it costs",
      title: `What ${name} and its alternatives cost as you grow.`,
      text: "Move the slider to your monthly sales. Each bar is the plan's price, plus the percentage taken from every sale, plus the fee on every order.",
    },
    [entry, ...others],
  );
  const firstStep = entry.switching[0];
  return {
    slug: alternativesPath(entry.key).slice(1),
    title: `Alternatives to ${name}`,
    description: `${count} alternatives to ${name}, from WithSeismic Starter, the free codebase you own, to ${listed(others.map((other) => other.name))}: what each is best for${cost ? ", what it costs as you grow" : ""}, and when to stay.`,
    nav: "transparent",
    sections: [
      {
        block: "PhotoHero",
        props: {
          size: "page",
          crumbs: [
            { label: "Compare", href: sitemap.compare.hub },
            { label: `Alternatives to ${name}`, href: "" },
          ],
          title: `Alternatives\nto ${name}`,
          text: `The ${count} closest alternatives to ${name}, starting with WithSeismic Starter, the free codebase you own. What each is best for${cost ? ", what it costs as you grow" : ""}, and when to stay on ${name}.`,
          ...codeAndDemo,
          slides: canyonSlides(groupCanyon[entry.group]),
        },
      },
      {
        block: "SolutionPoints",
        props: {
          kicker: "Why people look",
          title: `Why people look for an alternative to ${name}.`,
          text: `From ${name}'s own pages and published reviews, with the dates we read them in the last question below.`,
          items: entry.alternatives.reasons.map((reason, index) => ({
            icon: reasonIcons[index % reasonIcons.length],
            title: reason.title,
            text: reason.text,
          })),
        },
      },
      {
        block: "Alternatives",
        props: {
          kicker: "The alternatives",
          title: `${count} alternatives to ${name}, and what each is best for.`,
          text: "None of these is right for everyone. Pick by who will run it, how much of it you want to own, and what you'll pay as you grow.",
          items: [
            {
              name: us,
              bestFor: "Owning all of it",
              text: ourAlternative[entry.group],
              link: {
                label: `WithSeismic Starter vs ${name}`,
                href: versusPath(entry.key),
              },
              ours: true,
            },
            ...others.map((other) => ({
              name: other.name,
              bestFor: other.alternatives.bestFor,
              text: other.what,
              link: {
                label: `WithSeismic Starter vs ${other.name}`,
                href: versusPath(other.key),
              },
              ours: false,
            })),
            {
              name: `Staying on ${name}`,
              bestFor: entry.alternatives.bestFor,
              text: `Stay if ${entry.picks.them}`,
              link: { label: "", href: "" },
              ours: false,
            },
          ],
        },
      },
      ...(cost ? [cost] : []),
      faqBlock(`What people ask when they look beyond ${name}.`, [
        {
          question: `What's the best alternative to ${name}?`,
          answer: `It depends on what you want to own. Choose WithSeismic Starter if ${entry.picks.us} If not, each option above says what it's best for, and each has its own comparison with WithSeismic Starter.`,
        },
        {
          question: `When should I stay on ${name}?`,
          answer: `Stay on ${name} if ${entry.picks.them}`,
        },
        ...(entry.alternatives.free
          ? []
          : [
              {
                question: `Is there a free alternative to ${name}?`,
                answer:
                  "WithSeismic Starter. The code is free on GitHub, with no platform fee and no cut of your sales. You pay for hosting (about $20 a month on Railway for a typical app with its database), Stripe's fees in your own account and your email provider, straight to each of them.",
              },
            ]),
        ...(firstStep
          ? [
              {
                question: `Can I move from ${name} to WithSeismic Starter?`,
                answer: `Yes, at your own pace. ${firstStep.text} The comparison walks through every step.`,
                link: {
                  label: `Moving over from ${name}`,
                  href: versusPath(entry.key),
                },
              },
            ]
          : []),
        {
          question: "Where do these facts come from?",
          answer: `From each platform's own pages and published reviews, read on the dates listed on its comparison. For ${name}: ${datedSources(entry)}. We check them again before this page changes, and leave out anything we couldn't confirm.`,
        },
      ]),
      closingBand(),
    ],
  };
}

type HubCard = {
  label: string;
  icon: string;
  title: string;
  text: string;
  link: { label: string; href: string };
};

/** The comparisons that aren't with a named platform: the starter kits' group. */
const kitCards: HubCard[] = [
  {
    label: "Starter kits",
    icon: "code",
    title: "WithSeismic Starter vs building it yourself",
    text: "What you get on day one, and what you'd build yourself, row by row.",
    link: { label: "Compare", href: sitemap.compare.diy },
  },
  {
    label: "Starter kits",
    icon: "compare",
    title: "Alternatives to building from scratch",
    text: "Five ways to launch a paid product, and what each leaves you to do.",
    link: { label: "See the alternatives", href: sitemap.compare.alternatives },
  },
];

/**
 * /compare: every comparison as cards by group, every alternatives page,
 * and the creators' cost chart.
 */
export function buildVersusHub(list: Competitor[]): TemplatePage {
  const cards = (group: CompetitorGroup): HubCard[] => [
    ...list
      .filter((entry) => entry.group === group)
      .map((entry) => ({
        label: groupInfo[group].kicker,
        icon: entry.icon,
        title: entry.title,
        text: entry.what,
        link: { label: "Compare", href: versusPath(entry.key) },
      })),
    ...(group === "kits" ? kitCards : []),
  ];
  const cost = costCurve(
    {
      kicker: "What it costs",
      title: "What each creator platform costs as you grow.",
      text: "Move the slider to your monthly sales. Each bar is the plan's price, plus the percentage taken from every sale, plus the fee on every order.",
    },
    list.filter((entry) => entry.group === "creators"),
  );
  return {
    slug: sitemap.compare.hub.slice(1),
    title: "Compare WithSeismic Starter",
    description:
      "WithSeismic Starter against the platforms you'd otherwise rent, from Kajabi to building it yourself: what each costs, who it suits and where it wins.",
    nav: "transparent",
    sections: [
      {
        block: "VersusHero",
        props: {
          kicker: "Compare",
          us,
          them: "Renting it",
          title:
            "Everything you'd stitch together from Framer, Substack, Kajabi and Skool.",
          text: "One free codebase you own, with the site, courses, newsletter, community and store in it. Each comparison says where the other platform wins, too.",
          stats: [
            {
              value: "$0",
              label:
                "for the code, with no platform fee and no cut of your sales",
            },
            {
              value: "100%",
              label: "of the code, in your own Git repository",
            },
            {
              value: "1 codebase",
              label: "for the site, courses, newsletter, community and store",
            },
          ],
          ...codeAndDemo,
          ...canyon(groupCanyon.creators),
        },
      },
      ...competitorGroups.flatMap((group): BlockSpec[] => {
        const groupCards = cards(group);
        if (!groupCards.length) return [];
        const info = groupInfo[group];
        return [
          {
            block: "SolutionCards",
            name: `${info.kicker} comparisons`,
            props: { ...info, cards: groupCards },
          },
        ];
      }),
      {
        block: "CardGroup",
        name: "Alternatives pages",
        props: {
          anchor: "alternatives",
          eyebrow: "Alternatives",
          title: "Alternatives to the platforms you know",
          text: "A page for each platform: its closest alternatives, what each is best for, and when to stay.",
          rows: list.map((entry) => ({
            name: `Alternatives to ${entry.name}`,
            text: listed([
              us,
              ...alternativesOf(entry, list).map((other) => other.name),
            ]),
            href: alternativesPath(entry.key),
          })),
          rowsAcross: "4",
        },
      },
      ...(cost ? [cost] : []),
      closingBand(),
    ],
  };
}

checkCompetitors(competitors);

/** Every comparison page with a named platform. */
export const versusPages: TemplatePage[] = competitors.map(versusPage);
/** Every "Alternatives to" page (PRD 115, part B). */
export const alternativesPages: TemplatePage[] = competitors.map((entry) =>
  alternativesPage(entry),
);
/** The hub, /compare. */
export const versusHubPage: TemplatePage = buildVersusHub(competitors);
