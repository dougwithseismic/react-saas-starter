// Use-case and integration pages (PRD 55): the pages buyers search for
// ("A/B testing for a SaaS pricing page", "Stripe affiliate program"). Each
// is built from the same blocks: an opening with a facts card, the points
// that matter, "Try it in the demo" steps beside the matching docs, an FAQ
// and cards to the neighbouring pages. Every claim is checked against the
// handbook and the code; figures are read from the contracts. The demo is
// the read-only login the sign-in page offers.
import { affiliateTerms } from "../../affiliates.js";
import { alertEvents, alertLimits } from "../../alerts.js";
import { docPath } from "../../docs.js";
import { experimentTemplates } from "../../experiment-templates.js";
import type { BlockSpec, TemplatePage } from "../build.js";
import { homeProps } from "../home.js";
import { railwayTemplate, sitemap } from "../sitemap.js";
import { facts } from "./common.js";

type Card = {
  label: string;
  icon: string;
  title: string;
  text: string;
  link: { label: string; href: string };
};

const useCaseCards: Card[] = [
  {
    label: "Use case",
    icon: "chart",
    title: "Test your pricing page",
    text: "Split or bandit tests on the pricing page, scored on sign-ups, clicks or revenue.",
    link: { label: "Read the use case", href: sitemap.useCase.pricingTests },
  },
  {
    label: "Use case",
    icon: "handshake",
    title: "Launch an affiliate programme",
    text: "Referral links and coupon codes, with commissions paid from Stripe invoices.",
    link: { label: "Read the use case", href: sitemap.useCase.affiliateLaunch },
  },
  {
    label: "Use case",
    icon: "bot",
    title: "Let your agent run growth",
    text: "Your own agent drafts and runs tests over MCP. You approve each change.",
    link: { label: "Read the use case", href: sitemap.useCase.agentGrowth },
  },
  {
    label: "Use case",
    icon: "users",
    title: "Self-serve onboarding",
    text: "From sign-up to a team and a first payment, with no sales call.",
    link: { label: "Read the use case", href: sitemap.useCase.onboarding },
  },
];

const integrationCards: Card[] = [
  {
    label: "Integration",
    icon: "card",
    title: "Stripe",
    text: "Checkout, the Customer Portal and a webhook that is the only writer of subscriptions.",
    link: { label: "See the integration", href: sitemap.integration.stripe },
  },
  {
    label: "Integration",
    icon: "bell",
    title: "Slack",
    text: "A message when a test is ready, an agent is waiting or a payment fails.",
    link: { label: "See the integration", href: sitemap.integration.slack },
  },
  {
    label: "Integration",
    icon: "terminal",
    title: "Claude Code and MCP clients",
    text: "Connect Claude Code, Cursor or VS Code with one command and a token.",
    link: { label: "See the integration", href: sitemap.integration.mcp },
  },
  {
    label: "Integration",
    icon: "server",
    title: "Railway",
    text: "One click creates Postgres, the API and the web service on one network.",
    link: { label: "See the integration", href: sitemap.integration.railway },
  },
];

/** The cards for every page but this one: same kind first, then the other. */
function related(href: string, kind: "use case" | "integration") {
  const own = kind === "use case" ? useCaseCards : integrationCards;
  const other = kind === "use case" ? integrationCards : useCaseCards;
  return [...own, ...other]
    .filter((card) => card.link.href !== href)
    .slice(0, 3);
}

const demoNote =
  "The demo is a shared read-only account: you can open every screen, but nothing saves.";

type Solution = {
  kind: "use case" | "integration";
  href: string;
  title: string;
  description: string;
  hero: {
    title: string;
    text: string;
    icon: string;
    partnerIcon?: string;
    /** The first button; "Try it in the demo" when left out. */
    cta?: { label: string; href: string };
    cardTitle: string;
    facts: { label: string; value: string }[];
  };
  points: {
    kicker: string;
    title: string;
    text: string;
    items: { icon: string; title: string; text: string }[];
  };
  demo: {
    title: string;
    text: string;
    steps: { title: string; text: string }[];
  };
  docs: { label: string; href: string }[];
  faqs: { question: string; answer: string }[];
};

function solutionPage(page: Solution): TemplatePage {
  const integration = page.kind === "integration";
  const primaryDoc = page.docs[0] ?? { label: "Docs", href: sitemap.docs };
  const sections: BlockSpec[] = [
    {
      block: "SolutionHero",
      props: {
        parent: integration
          ? { label: "Integrations", href: sitemap.integrations }
          : { label: "Use cases", href: sitemap.useCases },
        label:
          [...useCaseCards, ...integrationCards].find(
            (card) => card.link.href === page.href,
          )?.title ?? page.title,
        title: page.hero.title,
        text: page.hero.text,
        cta: page.hero.cta ?? { label: "Try it in the demo", href: "#demo" },
        docs: { label: "Read the docs", href: primaryDoc.href },
        icon: page.hero.icon,
        partnerIcon: page.hero.partnerIcon ?? "",
        cardTitle: page.hero.cardTitle,
        facts: page.hero.facts,
      },
    },
    { block: "SolutionPoints", props: page.points },
    {
      block: "DemoSteps",
      props: {
        kicker: "Try it in the demo",
        title: page.demo.title,
        text: page.demo.text,
        cta: { label: "Open the demo", href: sitemap.demo },
        note: demoNote,
        steps: page.demo.steps,
        docsTitle: "Read the docs",
        docs: page.docs,
      },
    },
    {
      block: "FaqList",
      props: {
        tone: "light",
        anchor: "faqs",
        title: "Questions",
        note: "Straight answers before you start",
        intro: integration
          ? "What people ask about this integration before they switch it on."
          : "What people ask about this use case before they build on it.",
        askLabel: "Still have questions?",
        cta: { label: "Ask a question", href: sitemap.contact },
        items: page.faqs,
      },
    },
    {
      block: "SolutionCards",
      props: {
        kicker: integration ? "More integrations" : "More use cases",
        title: "Keep reading",
        text: "",
        cards: related(page.href, page.kind),
      },
    },
    { block: "LetsTalk", props: homeProps("LetsTalk") },
  ];
  return {
    slug: page.href.slice(1),
    title: page.title,
    description: page.description,
    // The dark hero sits under the floating header.
    nav: "transparent",
    sections,
  };
}

const terms = affiliateTerms;
const minimum = (terms.payoutMinimums.usd ?? 0) / 100;

const pages: Solution[] = [
  // ------------------------------------------------------------ Use cases
  {
    kind: "use case",
    href: sitemap.useCase.pricingTests,
    title: "A/B testing for a SaaS pricing page",
    description:
      "Test your pricing page without a deploy or a third-party script: split or bandit tests, scored on sign-ups, clicks or first-payment revenue from Stripe.",
    hero: {
      title: "A/B test your pricing page, scored on real revenue.",
      text: "Run tests on your own pages with no third-party script and no deploy. Start from the pricing template, and let a bandit count the money each variant brings in, not just the clicks.",
      icon: "chart",
      cardTitle: "At a glance",
      facts: [
        { label: "Where it lives", value: "Admin → Experiments" },
        {
          label: "Test types",
          value: "A fixed split, or a multi-armed bandit (Thompson sampling)",
        },
        {
          label: "Goals",
          value: "Sign-ups, clicks, page visits, paid subscriptions or revenue",
        },
        {
          label: "Needs",
          value: "Nothing extra. Revenue goals need Stripe connected.",
        },
      ],
    },
    points: {
      kicker: "What you get",
      title: "Everything a pricing test needs, already in the product.",
      text: "Visitors are assigned before the page renders, so the control never flashes. Bots get the control and admins are never counted.",
      items: [
        {
          icon: "flask",
          title: "Start from the pricing template",
          text: `It writes Variant B for you, with the middle plan highlighted as "${experimentTemplates.pricing.placeholder}". There are templates for a new headline and a new button label too.`,
        },
        {
          icon: "card",
          title: "Count revenue, not just clicks",
          text: "A bandit can reward each new customer's first payment after tax, read from your own Stripe billing, which event-only testing tools can't see.",
        },
        {
          icon: "sparkles",
          title: "Call it on evidence",
          text: "A winner is suggested once every variant has 100 visitors and one has a 95% chance to be best. Apply winner writes it into the page's draft.",
        },
      ],
    },
    demo: {
      title: "See a pricing test set up in two minutes.",
      text: "Sign in to the demo from the sign-in page, then follow these steps.",
      steps: [
        {
          title: "Open the demo",
          text: "On the sign-in page, choose Open the demo. You land in the app as a read-only admin.",
        },
        {
          title: "Start a new experiment",
          text: `Open Admin → Experiments and click New experiment. Pick the ${experimentTemplates.pricing.label} template and see the Variant B it writes.`,
        },
        {
          title: "Choose the goal and the traffic",
          text: "Pick a goal such as a new paid subscription, then a fixed split or a bandit. The page estimates how many visitors and days the test needs.",
        },
        {
          title: "Read the dashboard",
          text: "Back on Admin → Experiments, the Needs a decision list flags tests that are ready to call, idle or split unevenly.",
        },
      ],
    },
    docs: [
      { label: "A/B and bandit tests", href: docPath("ab-and-bandit-tests") },
      { label: "Plans and billing", href: docPath("plans-and-billing") },
    ],
    faqs: [
      {
        question: "Can I A/B test my pricing page without a deploy?",
        answer:
          "Yes. Tests run on your marketing pages with no deploy and no third-party script. You build each variant in the page editor and start the test from Admin → Experiments.",
      },
      {
        question: "Should I use a split test or a bandit for pricing?",
        answer:
          "Use a split for a clean comparison at the weights you set. Use a bandit to send more traffic to the variant doing best while the test runs, and to reward revenue instead of conversions.",
      },
      {
        question: "Does the test change what Stripe charges?",
        answer:
          "No. A test changes what visitors see on the page. The amount charged comes from the Stripe price, and Checkout shows it.",
      },
    ],
  },
  {
    kind: "use case",
    href: sitemap.useCase.affiliateLaunch,
    title: "Launch a Stripe affiliate programme",
    description: `An affiliate programme built into your SaaS: referral links, coupon codes and commissions from paid Stripe invoices, ${terms.commissionPercent}% for ${terms.commissionMonths} months by default.`,
    hero: {
      title: "Launch an affiliate programme paid from Stripe invoices.",
      text: "The programme is already built: applications, links, coupon codes, commissions and monthly statements. Set your terms in one file and start recruiting affiliates the day you launch.",
      icon: "handshake",
      cardTitle: "The example terms",
      facts: [
        {
          label: "Commission",
          value: `${terms.commissionPercent}% of each paid invoice after tax`,
        },
        { label: "Paid for", value: `${terms.commissionMonths} months` },
        { label: "Cookie", value: `${terms.cookieDays} days` },
        {
          label: "Refund window",
          value: `${terms.refundWindowDays} days before it can be paid`,
        },
        {
          label: "Payout minimum",
          value: `${minimum.toFixed(2)} in USD, EUR and GBP`,
        },
      ],
    },
    points: {
      kicker: "What you get",
      title: "A programme you can open on launch day, not next quarter.",
      text: "The partner page, the affiliate dashboard and the server read the same terms, so the numbers you promise are the ones you pay.",
      items: [
        {
          icon: "card",
          title: "Paid from Stripe invoices",
          text: "Commissions are written from paid invoices by billing's listeners, never by hand. A refund shrinks a commission; a full refund or a lost chargeback reverses it.",
        },
        {
          icon: "zap",
          title: "Links, tags and coupon codes",
          text: "Affiliates get a referral link, campaign tags, short links and coupon codes that are Stripe promotion codes, for podcasts and video where links don't work.",
        },
        {
          icon: "book",
          title: "Payouts you record",
          text: "Each month you open the statement, pay affiliates by bank, PayPal or Wise, and record each payout. Flags for email matches and high refund rates help you spot abuse.",
        },
      ],
    },
    demo: {
      title: "Walk through the programme as its admin.",
      text: "Sign in to the demo, then look at the screens you'd run the programme from.",
      steps: [
        {
          title: "Open the demo",
          text: "On the sign-in page, choose Open the demo. You land in the app as a read-only admin.",
        },
        {
          title: "Open Admin → Affiliates",
          text: "The overview shows visits, referred sign-ups, referred revenue, commissions and the top affiliates.",
        },
        {
          title: "Look at groups and the statement",
          text: "Groups set their own rate, cookie and landing page. The statement lists what each affiliate is owed per currency and exports as CSV.",
        },
        {
          title: "See what affiliates see",
          text: "Open the partner page to read the terms as a visitor does, straight from the same file the server pays from.",
        },
      ],
    },
    docs: [
      {
        label: "The affiliate programme",
        href: docPath("the-affiliate-program"),
      },
      { label: "Plans and billing", href: docPath("plans-and-billing") },
    ],
    faqs: [
      {
        question: "How are commissions calculated?",
        answer: `From Stripe's paid invoices: ${terms.commissionPercent}% of each one after tax by default, for ${terms.commissionMonths} months. A refund shrinks the commission, and a full refund or a lost chargeback reverses it.`,
      },
      {
        question: "Does it pay affiliates automatically?",
        answer:
          "No. Each month an admin opens the statement, pays affiliates outside the app by bank, PayPal or Wise, and records each payout. The covered commissions then show as paid.",
      },
      {
        question: "Can affiliates promote without a link?",
        answer:
          "Yes. Each affiliate can have coupon codes, which are Stripe promotion codes. A customer who uses one is credited to the affiliate, which works on podcasts and video.",
      },
    ],
  },
  {
    kind: "use case",
    href: sitemap.useCase.agentGrowth,
    title: "Agent-run growth tests over MCP",
    description:
      "Connect your own agent, like Claude Code, over MCP to draft tests, write variants and translations and read results, with an admin approving each change.",
    hero: {
      title: "Let your own agent run growth tests. You approve each change.",
      text: "Connect the agent you already pay for, like Claude Code, over MCP. It writes the variants and translations and runs the tests; nothing changes until an admin says yes.",
      icon: "bot",
      cardTitle: "How it's wired",
      facts: [
        { label: "Connects over", value: "MCP, with a personal access token" },
        { label: "Approve in", value: "Admin → Agents" },
        {
          label: "Write modes",
          value: "Off, Approval or On for each tool. Off by default.",
        },
        {
          label: "Model key",
          value: "Not needed. Your agent writes the copy.",
        },
      ],
    },
    points: {
      kicker: "What you get",
      title: "The whole testing loop as tools your agent can call.",
      text: "Every change an agent makes runs through the same server code and checks as the admin panel, and lands in the audit log.",
      items: [
        {
          icon: "shield",
          title: "Your agent writes, you approve",
          text: "In Approval mode an agent's call waits as a proposal. You see exactly what it wants to do, then approve it, which runs it as you, or decline it with a reason.",
        },
        {
          icon: "flask",
          title: "The whole testing loop as tools",
          text: "Agents draft a test from one change, start and pause it, read the results and keep showing a winner to its audience. They translate pages into drafts too.",
        },
        {
          icon: "lock",
          title: "No model key on your server",
          text: "Your agent writes the variants and translations and hands them to the tools, so WithSeismic Starter never needs a model API key. You bring the agent you already pay for.",
        },
      ],
    },
    demo: {
      title: "See where an agent plugs in.",
      text: "Sign in to the demo and open the screens an agent works through.",
      steps: [
        {
          title: "Open the demo",
          text: "On the sign-in page, choose Open the demo. You land in the app as a read-only admin.",
        },
        {
          title: "Open Admin → Agents",
          text: "The Connect an agent panel has the MCP endpoint to copy. The tools table shows each tool that writes with its Off, Approval or On mode.",
        },
        {
          title: "Look at Proposals",
          text: "Calls waiting for approval appear here with their input laid out as fields, beside Approve and run and Decline.",
        },
        {
          title: "Follow a test in Admin → Experiments",
          text: "A test an agent drafts with create_experiment is an ordinary draft here, with the variant text the agent wrote.",
        },
      ],
    },
    docs: [
      { label: "Agents and the API", href: docPath("agents-and-the-api") },
      { label: "A/B and bandit tests", href: docPath("ab-and-bandit-tests") },
    ],
    faqs: [
      {
        question: "Which agents can connect?",
        answer:
          "Any MCP client, such as Claude Code, Cursor or VS Code. Make a personal access token in Account → Tokens and it shows a ready-made command for Claude Code and a JSON block for the others.",
      },
      {
        question: "Can an agent publish changes on its own?",
        answer:
          "Only if you let it. Tools that write are off until an admin turns them on, and in Approval mode each call waits for you. Translations are saved as drafts and never published by a tool.",
      },
      {
        question: "Do I need an AI API key on the server?",
        answer:
          "No. Your agent reads the page with get_page_text, writes the copy and passes it to the tools, so WithSeismic Starter needs no model key at all. You bring whichever agent you already pay for.",
      },
    ],
  },
  {
    kind: "use case",
    href: sitemap.useCase.onboarding,
    title: "Self-serve SaaS onboarding",
    description:
      "Sign-up, a guided first run, team invitations, a getting-started checklist and Stripe Checkout with a free trial: self-serve onboarding with no sales call.",
    hero: {
      title: "Self-serve onboarding, from sign-up to first payment.",
      text: "People sign up, set up their team and start paying without talking to you. Every step is already built, and you can watch where they drop off in your own analytics.",
      icon: "users",
      cardTitle: "The first run",
      facts: [
        {
          label: "Sign in with",
          value: "Password, emailed link, passkey, Google or GitHub",
        },
        {
          label: "First run",
          value: "About you, a workspace, invite up to five teammates",
        },
        {
          label: "Trial",
          value: `${facts.trialDays} days on Pro or Team, on a first subscription`,
        },
        {
          label: "Needs",
          value: "Resend for emails and Stripe for payments, both optional",
        },
      ],
    },
    points: {
      kicker: "What you get",
      title: "A first run that sets people up instead of slowing them down.",
      text: "A getting-started checklist on the dashboard covers the rest: verify the email, set up the workspace, invite the team, secure the account and choose a plan.",
      items: [
        {
          icon: "shield",
          title: "Sign-up that doesn't stall",
          text: `A name, a work email and a password with a strength meter. Passwords need ${facts.minPassword} or more characters, and sign-in works by password, emailed link, passkey, Google or GitHub.`,
        },
        {
          icon: "users",
          title: "A first run that sets up the team",
          text: "Onboarding asks about them, then creates or joins a workspace and invites up to five teammates. The step lives in the address, so refresh and Back keep their place.",
        },
        {
          icon: "card",
          title: "From trial to paid in Checkout",
          text: `Plans are paid through Stripe Checkout, with a ${facts.trialDays}-day trial of Pro or Team on an organisation's first subscription.`,
        },
      ],
    },
    demo: {
      title: "Follow the path a new customer takes.",
      text: "The sign-up page is public. The rest you can see from the demo login.",
      steps: [
        {
          title: "Look at the sign-up page",
          text: "Open the sign-up page to see the form and the password strength meter, which counts the characters still needed.",
        },
        {
          title: "Open the demo",
          text: "On the sign-in page, choose Open the demo. The shared demo skips onboarding, since it can't save.",
        },
        {
          title: "See the plans",
          text: "Open the pricing page for the plans and the trial a new organisation starts with.",
        },
        {
          title: "Watch the funnel",
          text: "Open Admin → Analytics for the funnel from first visit to signing up and paying, for each landing page.",
        },
      ],
    },
    docs: [
      { label: "Sign-in and accounts", href: docPath("sign-in-and-accounts") },
      {
        label: "Organisations, members and roles",
        href: docPath("organisations-members-and-roles"),
      },
      {
        label: "Analytics and the audience",
        href: docPath("analytics-and-the-audience"),
      },
    ],
    faqs: [
      {
        question: "What happens right after someone signs up?",
        answer:
          "They go through onboarding: about them, their workspace and inviting teammates. The step lives in the address, so a refresh or Back keeps their place. Then the dashboard's checklist takes over.",
      },
      {
        question: "Can people pay without talking to us?",
        answer: `Yes. Owners and admins choose a plan and pay in Stripe Checkout, with a ${facts.trialDays}-day trial of Pro or Team on their first subscription. They change plans or cancel in Stripe's Customer Portal.`,
      },
      {
        question: "How do I see where people drop off?",
        answer:
          "In Admin → Analytics. First-party analytics stored in your own database show a funnel from first visit to sign-up and paying, for each page visitors landed on.",
      },
    ],
  },

  // ------------------------------------------------------------ Integrations
  {
    kind: "integration",
    href: sitemap.integration.stripe,
    title: "Stripe integration",
    description:
      "Stripe Checkout, the Customer Portal and a verified webhook that is the only writer of subscription state, with plans and entitlements defined in one file.",
    hero: {
      title: "Stripe billing, wired in and safe to retry.",
      text: "Organisations subscribe in Stripe Checkout and manage their plan in the Customer Portal. Stripe's webhook is the only thing that writes subscription state, so no request from the browser can set a plan.",
      icon: "layers",
      partnerIcon: "card",
      cardTitle: "Your app + Stripe",
      facts: [
        { label: "Checkout", value: "Stripe Checkout for the paid plans" },
        {
          label: "Self-serve",
          value: "Card, plan and cancellation in the Customer Portal",
        },
        { label: "Webhook", value: "Eight events, each applied once" },
        {
          label: "Without keys",
          value: "Billing stays off; the rest of the app works",
        },
      ],
    },
    points: {
      kicker: "What you get",
      title: "Billing you don't have to babysit.",
      text: "Plans, trials and entitlements are defined once in billing.ts and read by both the API and the web app. The Stripe price decides what is charged.",
      items: [
        {
          icon: "card",
          title: "Checkout and the portal, already wired",
          text: "Organisations subscribe through Stripe Checkout and change their card or plan, or cancel, in the Customer Portal.",
        },
        {
          icon: "shield",
          title: "One writer of subscription state",
          text: "Each event is verified, recorded once and applied in one transaction, so a redelivered event changes nothing and a late older one can't roll a subscription back.",
        },
        {
          icon: "chart",
          title: "Invoices that pay affiliates and score tests",
          text: "Paid invoices drive affiliate commissions and bandit tests that reward revenue. Affiliate coupon codes are Stripe promotion codes.",
        },
      ],
    },
    demo: {
      title: "See billing from both sides.",
      text: "Sign in to the demo to see subscriptions as the webhook wrote them.",
      steps: [
        {
          title: "Open the pricing page",
          text: "The plans and trial come from billing.ts, the same file the server reads.",
        },
        {
          title: "Open the demo",
          text: "On the sign-in page, choose Open the demo. You land in the app as a read-only admin.",
        },
        {
          title: "Open Admin → Subscriptions",
          text: "Every organisation's plan and status, exactly as Stripe's webhook recorded them.",
        },
        {
          title: "Check the setup list",
          text: "Admin → Setup says whether the Stripe keys are set, in test or live mode, and whether a webhook has arrived.",
        },
      ],
    },
    docs: [
      { label: "Plans and billing", href: docPath("plans-and-billing") },
      {
        label: "The affiliate programme",
        href: docPath("the-affiliate-program"),
      },
    ],
    faqs: [
      {
        question: "Do I need Stripe to run WithSeismic Starter?",
        answer:
          "No. Without the Stripe keys, billing stays off, every organisation is on Free and the billing page says so. Accounts, teams and the rest of the app work as normal.",
      },
      {
        question: "What happens if a webhook arrives twice?",
        answer:
          "Nothing changes. Every event is verified against its signature and recorded once, and applied in one transaction, so a redelivered event is ignored.",
      },
      {
        question: "Can I change prices later?",
        answer:
          "Yes. Create the new price in Stripe and put its id first in the plan's price variable, with the old one after a comma, so existing subscribers keep theirs. Then update the label in billing.ts.",
      },
    ],
  },
  {
    kind: "integration",
    href: sitemap.integration.slack,
    title: "Slack alerts",
    description: `Slack messages for the ${Object.keys(alertEvents).length} moments that need an admin: a test ready to call, an affiliate application, an agent waiting for approval, a failed payment.`,
    hero: {
      title: "Hear about what needs you, in Slack.",
      text: "Paste a Slack webhook and get one message, with a link, for each moment in the product that needs an admin. Everything else stays quiet.",
      icon: "layers",
      partnerIcon: "bell",
      cardTitle: "Your app + Slack",
      facts: [
        { label: "Set up in", value: "Admin → Alerts" },
        {
          label: "Destination",
          value: "A Slack webhook, or any HTTPS webhook",
        },
        {
          label: "Events",
          value: `${Object.keys(alertEvents).length}, each on until you switch it off`,
        },
        {
          label: "Retries",
          value: `Up to ${alertLimits.attempts} attempts, shown in the panel`,
        },
      ],
    },
    points: {
      kicker: "What you get",
      title: "Alerts for the moments that matter, and nothing else.",
      text: "They come from code that already runs: the hourly test check, the scheduled stop, affiliate applications, agent proposals and Stripe's failed payments.",
      items: [
        {
          icon: "bell",
          title: "The moments that need you",
          text: `${Object.values(alertEvents)
            .map((event) => event.label)
            .join(", ")
            .replace(/, ([^,]*)$/, " and $1")}.`,
        },
        {
          icon: "zap",
          title: "Retries you can see",
          text: `A failed delivery retries after 1 minute, 5 minutes, 30 minutes and 2 hours, and is marked failed after ${alertLimits.attempts} attempts. The last ${alertLimits.recent} deliveries are listed with Try again.`,
        },
        {
          icon: "globe",
          title: "Any webhook, not only Slack",
          text: "Any HTTPS webhook works. The address is stored on the server and shown masked, and Send a test checks it before anything real goes out.",
        },
      ],
    },
    demo: {
      title: "See the alerts panel.",
      text: "Sign in to the demo and open the screen where alerts are set up.",
      steps: [
        {
          title: "Open the demo",
          text: "On the sign-in page, choose Open the demo. You land in the app as a read-only admin.",
        },
        {
          title: "Open Admin → Alerts",
          text: "The webhook form, the Send a test button and a switch for each event.",
        },
        {
          title: "Read the deliveries",
          text: "The last deliveries are listed with the webhook's answer, and any failure is flagged at the top.",
        },
      ],
    },
    docs: [
      { label: "The admin panel", href: docPath("the-admin-panel") },
      { label: "A/B and bandit tests", href: docPath("ab-and-bandit-tests") },
    ],
    faqs: [
      {
        question: "Which events can post to Slack?",
        answer:
          "A test that's ready to call, a test that reached its scheduled stop, a new affiliate application, an agent waiting for approval and a customer's failed payment. Each can be switched off.",
      },
      {
        question: "What if Slack is down?",
        answer: `The alert retries after 1 minute, 5 minutes, 30 minutes and 2 hours. After ${alertLimits.attempts} attempts it's marked failed, and you can try it again from Admin → Alerts.`,
      },
      {
        question: "Can I send alerts somewhere other than Slack?",
        answer:
          "Yes. Any HTTPS webhook works, and it receives the event, title, body and link as JSON. Private and local addresses are refused.",
      },
    ],
  },
  {
    kind: "integration",
    href: sitemap.integration.mcp,
    title: "Claude Code and MCP clients",
    description:
      "Connect Claude Code, Cursor, VS Code or any MCP client to your SaaS with a personal access token. Tools follow the user's role, and writes wait for an admin.",
    hero: {
      title: "Connect Claude Code, or any MCP client, in one command.",
      text: "Your app serves its own MCP endpoint. Make a token, paste the command it gives you, and your agent can read results, draft tests and translate pages with your role.",
      icon: "layers",
      partnerIcon: "terminal",
      cardTitle: "Your app + your agent",
      facts: [
        { label: "Endpoint", value: "/api/mcp, or its own mcp. host" },
        {
          label: "Sign in with",
          value: "A personal access token from Account → Tokens",
        },
        {
          label: "Clients",
          value: "Claude Code, Cursor, VS Code and other MCP clients",
        },
        { label: "In the browser", value: "The same tools through WebMCP" },
      ],
    },
    points: {
      kicker: "What you get",
      title: "Tools for your agent that follow the same rules as your team.",
      text: "Tools are defined once on the server, so MCP, WebMCP and Admin → Agents always show the same set.",
      items: [
        {
          icon: "terminal",
          title: "One command to connect",
          text: "Make a token in Account → Tokens. It's shown once, with a ready-made claude mcp add command for Claude Code and a JSON block for Cursor and VS Code.",
        },
        {
          icon: "users",
          title: "Tools scoped to who's asking",
          text: "A token runs tools with its owner's role: public, account or admin. Without one, a client gets only the public tools, like pricing and affiliate terms.",
        },
        {
          icon: "shield",
          title: "Writes wait for you",
          text: "Tools that write are off by default. An admin sets each to Off, Approval or On, and in Approval every call waits as a proposal.",
        },
      ],
    },
    demo: {
      title: "Find the endpoint and the controls.",
      text: "Sign in to the demo to see where agents connect and how they're kept in check.",
      steps: [
        {
          title: "Open the demo",
          text: "On the sign-in page, choose Open the demo. You land in the app as a read-only admin.",
        },
        {
          title: "Copy the endpoint",
          text: "Admin → Agents shows the MCP endpoint in its Connect an agent panel.",
        },
        {
          title: "Connect without a token",
          text: "Add the endpoint to Claude Code with claude mcp add --transport http. With no token it sees the public tools, so ask it for the pricing.",
        },
        {
          title: "Look at the tools",
          text: "Back in Admin → Agents, each tool shows its calls and errors over 30 days, and each tool that writes shows its mode.",
        },
      ],
    },
    docs: [
      { label: "Agents and the API", href: docPath("agents-and-the-api") },
      { label: "Deploy to Railway", href: docPath("deploy-to-railway") },
    ],
    faqs: [
      {
        question: "Which MCP clients work?",
        answer:
          "Claude Code, Cursor, VS Code and other clients that speak MCP over HTTP. The endpoint supports the initialize handshake most clients use and the 2026-07-28 revision without it.",
      },
      {
        question: "What can an agent do without a token?",
        answer:
          "Call the public tools: list the site's pages, read the pricing and read the affiliate terms. A token adds account or admin tools, depending on its owner's role.",
      },
      {
        question: "How do I stop an agent's access?",
        answer:
          "Revoke its token in Account → Tokens. It stops working on the next call. Making and revoking tokens is recorded in the audit log.",
      },
    ],
  },
  {
    kind: "integration",
    href: sitemap.integration.railway,
    title: "Deploy on Railway",
    description:
      "One click creates Postgres, the API and a public web service on Railway, runs migrations before each deploy and serves the app and API from one HTTPS address.",
    hero: {
      title: "Deploy the whole product on Railway in one click.",
      text: "The Deploy on Railway button creates the database, the API and the web service on one private network, and generates the auth secret. This site's own demo runs the same way.",
      icon: "layers",
      partnerIcon: "server",
      cta: { label: "Deploy on Railway", href: railwayTemplate },
      cardTitle: "Your app + Railway",
      facts: [
        { label: "Services", value: "Postgres, server (the API) and web" },
        { label: "First deploy", value: "10 to 20 minutes" },
        { label: "Migrations", value: "Run before each API release" },
        { label: "Cost", value: "Railway bills by usage; check their pricing" },
      ],
    },
    points: {
      kicker: "What you get",
      title: "Production on day one, with nothing to stitch together.",
      text: "The same app runs anywhere with Docker Compose and Caddy, if Railway isn't for you.",
      items: [
        {
          icon: "server",
          title: "Three services, one click",
          text: "The button creates Postgres, the API and a public web service on one private network, and generates your auth secret.",
        },
        {
          icon: "lock",
          title: "One address for app and API",
          text: "Only the web service, a Caddy proxy, is public. The app and the API share one HTTPS address, so sign-in cookies stay first-party.",
        },
        {
          icon: "rocket",
          title: "Push to deploy",
          text: "Connect your own GitHub repository to the server and web services, and every push redeploys them. Add your own domain on port 8080.",
        },
      ],
    },
    demo: {
      title: "Check a live deploy.",
      text: "The demo is this template running on Railway. Look at it the way you'd check your own.",
      steps: [
        {
          title: "Check it's ready",
          text: 'Add /health/ready to the demo\'s address. A deploy that\'s up answers {"status":"ready"}.',
        },
        {
          title: "Open the API reference",
          text: "Open /docs/api: the API's own reference, served from the same deployment and address.",
        },
        {
          title: "Open the demo",
          text: "On the sign-in page, choose Open the demo, then Admin → Setup to see which extras are switched on.",
        },
      ],
    },
    docs: [
      { label: "Deploy to Railway", href: docPath("deploy-to-railway") },
      { label: "Run it locally", href: docPath("run-it-locally") },
    ],
    faqs: [
      {
        question: "How long does the first deploy take?",
        answer:
          "10 to 20 minutes. Then you make yourself an admin, install the site template and connect your own repository.",
      },
      {
        question: "Do I have to use Railway?",
        answer:
          "No. The same app runs anywhere with Docker Compose and Caddy. Railway is the one-click route, and this site's demo runs on it.",
      },
      {
        question: "What do I set after deploying?",
        answer:
          "Your domain, on port 8080, with BETTER_AUTH_URL and APP_ORIGIN pointed at it. Then the extras you want, such as Stripe, Resend and social sign-in, by setting their variables and redeploying.",
      },
    ],
  },
];

export const solutionPages: TemplatePage[] = pages.map(solutionPage);

function indexPage(kind: "use case" | "integration"): TemplatePage {
  const useCases = kind === "use case";
  return {
    slug: (useCases ? sitemap.useCases : sitemap.integrations).slice(1),
    title: useCases ? "Use cases" : "Integrations",
    description: useCases
      ? "What teams build on WithSeismic Starter: pricing page tests, an affiliate programme, agent-run growth and self-serve onboarding."
      : "The services WithSeismic Starter connects to: Stripe for billing, Slack for alerts, Claude Code and other MCP clients, and Railway for hosting.",
    nav: "transparent",
    sections: [
      {
        block: "PageHero",
        props: {
          crumbs: [
            { label: "Home", href: "/" },
            {
              label: useCases ? "Use cases" : "Integrations",
              href: useCases ? sitemap.useCases : sitemap.integrations,
            },
          ],
          title: useCases ? "Use cases" : "Integrations",
          text: useCases
            ? "What teams run on WithSeismic Starter, each one already built and ready to try in the demo."
            : "Stripe, Slack, MCP clients and Railway, wired in and switched on by adding their keys.",
        },
      },
      {
        block: "SolutionCards",
        props: useCases
          ? {
              kicker: "Use cases",
              title: "What you can run on WithSeismic Starter from day one.",
              text: "Each one is already built. Read how it works, then try it in the demo.",
              cards: useCaseCards,
            }
          : {
              kicker: "Integrations",
              title: "The services it connects to, already wired.",
              text: "Each one switches on when you add its keys, and the rest of the app works without it.",
              cards: integrationCards,
            },
      },
      {
        block: "SolutionCards",
        props: useCases
          ? {
              kicker: "Integrations",
              title: "And the services behind them.",
              text: "",
              cards: integrationCards,
            }
          : {
              kicker: "Use cases",
              title: "What they add up to.",
              text: "",
              cards: useCaseCards,
            },
      },
      { block: "LetsTalk", props: homeProps("LetsTalk") },
    ],
  };
}

export const useCasesPage = indexPage("use case");
export const integrationsPage = indexPage("integration");
