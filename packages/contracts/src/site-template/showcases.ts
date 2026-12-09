/*
 * The site shows itself off (PRD 106): the features a visitor meets on
 * the template's own site, set up the way a good customer would set them
 * up. Overlays are template pages under overlays/ with fixed `template_`
 * ids; the forms they and the Get started page use are template forms
 * with fixed ids too, installed beside the pages (the site patch and
 * Install site template). Both are template-owned, like the store's
 * `sample_` products: a person's changes win, and one they deleted stays
 * deleted.
 *
 * - What's new: a bar across the top, for what shipped, until it's closed.
 * - The launch checklist: a content upgrade after each guide, in place.
 * - Was this helpful?: in place at the end of the docs and answers.
 * - Welcome back: the one slide-in, for returning visitors signed out,
 *   never on a phone.
 * - Try it: two overlays only a link opens, for the feature pages' Try it
 *   here: a modal, and a sandboxed form whose answers stay in its inbox.
 * - Get started: a two-step "What are you building?" that ends each
 *   answer at a next step: the code, or the demo or an account first.
 * - A members' guide: a chapter of Fit for Business, free with an email,
 *   or as one of the month's free reads.
 */
import { templateDownload } from "../audience.js";
import {
  type FeatureGroup,
  featureHref,
  featureIndex,
} from "../feature-index.js";
import type { FormDestinationConfigInput } from "../form-destinations.js";
import { defaultFormSettings, type FormDefinition } from "../forms.js";
import {
  actions,
  bar,
  below,
  body,
  card,
  dark,
  email,
  form,
  formBlock,
  heading,
  line,
  noThanks,
  options,
  paper,
  returning,
  signedOut,
  tag,
  when,
} from "../overlay-starters/kit.js";
import {
  defaultOverlaySettings,
  type OverlaySettings,
  overlayFolder,
} from "../overlays.js";
import type { PageContent } from "../pages.js";
import type { PageAccessSetting } from "../paywalls.js";
import { type BlockSpec, buildContent, type TemplatePage } from "./build.js";
import { sampleCourse } from "./course.js";
import {
  button,
  kicker,
  merge,
  padY,
  section,
  stack,
  sx,
  text,
  wrap,
} from "./presets/kit.js";
import { sitemap, starterCode } from "./sitemap.js";

/*
 * The rows the template owns outside its pages' own ids start with
 * `template_`. Not `sample_`: those are the demo seed's, which the server
 * keeps out of anything that changes the live site (isSampleData), and
 * these are live.
 */
export const showcaseOverlayIds = {
  whatsNew: "template_overlay_whats_new",
  launchChecklist: "template_overlay_launch_checklist",
  helpful: "template_overlay_was_this_helpful",
  welcomeBack: "template_overlay_welcome_back",
  tryOverlay: "template_overlay_try_it",
  tryForm: "template_overlay_try_a_form",
} as const;

export const showcaseFormIds = {
  launchChecklist: "template_form_launch_checklist",
  helpful: "template_form_was_this_helpful",
  getStarted: "template_form_get_started",
  tryForm: "template_form_try_it",
} as const;

/** The overlays' names, as links open them (`#overlay-try-it`). */
export const showcaseOverlayNames = {
  tryOverlay: "try-it",
  tryForm: "try-a-form",
} as const;

/** The members' guide's address: a chapter of Fit for Business. */
export const membersGuideSlug = "guides/know-your-numbers";
const getStartedSlug = "get-started";
const membersGuidePath = `/${membersGuideSlug}`;

const page = (path: string) => {
  const feature = featureIndex.find((item) => item.key === path);
  if (!feature) throw new Error(`No feature "${path}" for the showcases`);
  return featureHref(feature);
};

/** "Built with Overlays →", in a corner or under the thing it marks. */
export const builtWith = (
  feature: string,
  align: "start" | "center" | "end" = "start",
): BlockSpec => ({
  block: "BuiltWith",
  name: "Built with",
  props: { feature, align },
});

/* Forms --------------------------------------------------------------- */

export type ShowcaseForm = {
  id: string;
  name: string;
  slug: string;
  definition: FormDefinition;
  destinations: FormDestinationConfigInput[];
  /** The template page that uses it: it's installed with that page. */
  usedBy: string;
};

/*
 * The showcases keep only their answers (PRD 106): each keeps what it
 * asks and the page it was sent from, and nothing about who sent it, as
 * anyone in the read-only demo can read their inboxes.
 */
const launchChecklistForm = form([email()], {
  answersOnly: true,
  submitLabel: "Send it to me",
  successTitle: "Check your inbox",
  successMessage:
    "The link is on its way. If it isn't there in a few minutes, look in spam.",
});

const helpfulForm = form(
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
    // Choices, not typed text: what one visitor writes isn't put in front
    // of the demo's visitors, or the agents that read its inbox.
    {
      key: "missing",
      type: "checkboxes",
      label: "What would have helped?",
      options: options(
        ["example", "A worked example"],
        ["steps", "Clearer steps"],
        ["fit", "How it fits with the rest"],
        ["visual", "A screenshot or a video"],
      ),
      showIf: when("f1", "lt", "1"),
    },
  ],
  {
    answersOnly: true,
    submitLabel: "Send",
    successTitle: "Thanks for telling us",
    successMessage: "It helps us make these pages better.",
  },
);

/** The answers to "What are you building?". */
const building: [value: string, label: string][] = [
  ["saas", "A SaaS product"],
  ["shop", "A shop or digital products"],
  ["course", "A course or a membership"],
  ["newsletter", "A newsletter or content site"],
  ["clients", "Sites for clients"],
];

/** The launch checklist overlay's line: the download, then what to do. */
export const launchChecklistLine = `${templateDownload.description} Leave your email and we'll send you the link.`;

/**
 * Where the answers end (PRD 106). The starter is free and its code is on
 * GitHub (DECISIONS, 2026-12-07), so the code is the usual end (the form's
 * `redirectUrl`). Still an idea opens the read-only demo to look around
 * first, and an idea for a course or a membership an account, to try the
 * community and courses as a member would. Plain sign-up: a new account
 * ends onboarding on its dashboard, the member's home, without being told
 * it's going back to where it was.
 */
const getStartedRoutes = [
  {
    id: "r1",
    when: {
      match: "all" as const,
      conditions: [
        { field: "f2", op: "equals" as const, value: "idea" },
        { field: "f1", op: "equals" as const, value: "course" },
      ],
    },
    to: sitemap.signUp,
  },
  { id: "r2", when: when("f2", "equals", "idea"), to: "/sign-in?demo=1" },
];

const getStartedForm: FormDefinition = {
  steps: [
    {
      id: "s1",
      title: "What are you building?",
      description: "Pick the closest. You can use all of it either way.",
      fields: [
        {
          id: "f1",
          key: "building",
          type: "radio",
          label: "What are you building?",
          required: true,
          options: building.map(([value, label]) => ({ value, label })),
        },
      ],
    },
    {
      id: "s2",
      title: "Where are you with it?",
      fields: [
        {
          id: "f2",
          key: "stage",
          type: "radio",
          label: "Where are you with it?",
          required: true,
          options: options(
            ["idea", "Still an idea"],
            ["building", "Building it now"],
            ["selling", "Already selling"],
          ),
        },
      ],
    },
  ],
  settings: {
    ...defaultFormSettings,
    answersOnly: true,
    submitLabel: "Show me where to start",
    progress: "steps",
    successTitle: "Here's where to start",
    successMessage: "Every feature has its own page and a short demo.",
    redirectUrl: starterCode,
    routes: getStartedRoutes,
  },
};

/**
 * The Try it here form: a sandbox, so its answers stay in its inbox and
 * reach no audience, webhook, hook, conversion or experiment, and keep
 * nothing about who sent them. It asks nothing personal and takes no
 * typed text, as anyone in the read-only demo can read its inbox.
 */
const tryForm: FormDefinition = {
  steps: [
    {
      id: "s1",
      fields: [
        {
          id: "f1",
          key: "building",
          type: "radio",
          label: "What would you build first?",
          required: true,
          options: options(
            ["site", "A marketing site"],
            ["shop", "A shop"],
            ["course", "A course"],
            ["app", "A SaaS app"],
          ),
        },
      ],
    },
    {
      id: "s2",
      fields: [
        {
          id: "f2",
          key: "feel",
          type: "rating",
          label: "How did this form feel?",
          required: true,
          style: "faces",
          min: 1,
          max: 5,
        },
      ],
    },
  ],
  settings: {
    ...defaultFormSettings,
    submitLabel: "Send",
    progress: "steps",
    successTitle: "That's a form, sent",
    successMessage:
      "Your answers went to this form's own inbox, not a mailing list. It's a sandbox, so nothing else hears of them.",
    sandbox: true,
  },
};

/* Overlays ------------------------------------------------------------ */

type Showcase = {
  id: string;
  name: string;
  title: string;
  settings: OverlaySettings;
  look?: { background?: string; color?: string };
  blocks: BlockSpec[];
};

const overlayPage = (showcase: Showcase): TemplatePage => {
  const content = buildContent(showcase.blocks, showcase.look ?? {});
  const root = content.ROOT as PageContent[string];
  root.props = { ...root.props, overlay: showcase.settings };
  return {
    id: showcase.id,
    slug: `${overlayFolder}/${showcase.name}`,
    title: showcase.title,
    description: "",
    sections: [],
    content,
  };
};

const banner = defaultOverlaySettings("banner");
const inline = defaultOverlaySettings("inline");
const corner = defaultOverlaySettings("corner");
const modal = defaultOverlaySettings("modal");
/** Opened only by a link to it. */
const noTriggers = { ...modal.triggers, load: false, delay: null };

const showcases: Showcase[] = [
  {
    id: showcaseOverlayIds.whatsNew,
    name: "whats-new",
    title: "What's new",
    look: dark,
    // Across the top as the page opens, making room so nothing jumps,
    // scrolling away with the page, until it's closed once.
    settings: {
      ...banner,
      position: "top",
      banner: { scroll: "away", push: true },
      triggers: { ...banner.triggers, load: true, delay: null },
      frequency: { ...banner.frequency, cap: "always", closes: 1 },
      pages: { show: "all", include: [], exclude: [sitemap.changelog] },
    },
    blocks: [
      bar("What's new", [
        line(
          "New: every feature now runs live on this site, from this bar to the shop.",
        ),
        button(
          { label: "See what's changed", href: sitemap.changelog },
          { variant: "light", arrow: true },
        ),
        builtWith("overlays"),
      ]),
    ],
  },
  {
    id: showcaseOverlayIds.launchChecklist,
    name: "launch-checklist",
    title: "The launch checklist, after a guide",
    look: paper,
    settings: {
      ...inline,
      pages: {
        show: "only",
        include: ["/guides/*"],
        exclude: ["/guides", membersGuidePath],
      },
      inPlace: { at: "article" },
    },
    blocks: [
      formBlock(showcaseFormIds.launchChecklist, {
        kicker: "Free download",
        title: `Get ${templateDownload.title}`,
        text: launchChecklistLine,
      }),
      below("Built with", [builtWith("overlays")]),
    ],
  },
  {
    id: showcaseOverlayIds.helpful,
    name: "was-this-helpful",
    title: "Was this helpful?, after the docs and answers",
    look: paper,
    settings: {
      ...inline,
      width: 560,
      pages: { show: "only", include: ["/docs/*", "/answers/*"], exclude: [] },
      inPlace: { at: "end" },
    },
    blocks: [
      formBlock(showcaseFormIds.helpful, {}),
      below("Built with", [builtWith("overlays")]),
    ],
  },
  {
    id: showcaseOverlayIds.welcomeBack,
    name: "welcome-back",
    title: "Welcome back",
    // The site's one slide-in: for returning visitors who aren't signed
    // in, a few seconds in, never on a phone, and gone for good once
    // closed or followed.
    settings: {
      ...corner,
      position: "bottom-right",
      phone: "hidden",
      audience: { match: "all", conditions: [returning, signedOut] },
      triggers: { ...corner.triggers, delay: 6 },
      frequency: {
        ...corner.frequency,
        cap: "session",
        closes: 1,
        stopWhen: "acted",
      },
    },
    blocks: [
      card(
        "Welcome back",
        [
          tag("Welcome back"),
          heading("Pick up where you left off", "h4"),
          body(
            "The two-minute tour of the admin, in a read-only demo with nothing to sign up for. If you started it, it opens where you stopped.",
          ),
          actions([
            button(
              { label: "Open the tour", href: "/sign-in?demo=1" },
              { variant: "accent" },
            ),
            button(
              { label: "Create your account", href: sitemap.signUp },
              { variant: "link" },
            ),
          ]),
          builtWith("overlays"),
        ],
        28,
      ),
    ],
  },
  {
    id: showcaseOverlayIds.tryOverlay,
    name: showcaseOverlayNames.tryOverlay,
    title: "Try it here: an overlay",
    settings: {
      ...modal,
      width: 520,
      phone: "sheet",
      triggers: noTriggers,
      frequency: { ...modal.frequency, cap: "always", stopWhen: "never" },
    },
    blocks: [
      card("Try it", [
        tag("Overlays"),
        heading("This is a live overlay", "h3"),
        body(
          "A link on the page opened it. Close it with the button, Escape or a click outside. Yours can open as a page loads, as someone heads to leave, after a scroll or a delay, for just the visitors you choose, at most as often as you say.",
        ),
        actions([
          button(
            {
              label: "Make one in the demo",
              href: "/sign-in?demo=1&redirect=%2Fadmin%2Foverlays",
            },
            { variant: "accent" },
          ),
          noThanks("Close"),
        ]),
        builtWith("overlays"),
      ]),
    ],
  },
  {
    id: showcaseOverlayIds.tryForm,
    name: showcaseOverlayNames.tryForm,
    title: "Try it here: a form",
    settings: {
      ...modal,
      width: 560,
      phone: "sheet",
      triggers: noTriggers,
      frequency: { ...modal.frequency, cap: "always", stopWhen: "never" },
      afterSubmit: "success",
    },
    blocks: [
      formBlock(showcaseFormIds.tryForm, {
        kicker: "Try a form",
        title: "Two questions, two steps",
        text: "A sandbox: your answers go to its own inbox and nowhere else.",
      }),
      below("Built with", [builtWith("forms")]),
    ],
  },
];

const showcaseOverlayPages: TemplatePage[] = showcases.map(overlayPage);

/* Pages --------------------------------------------------------------- */

/** Get started: the qualifier that ends each answer at a next step. */
const getStartedPage: TemplatePage = {
  slug: getStartedSlug,
  title: "Get started",
  description:
    "Two questions about what you're building, then your next step: the code, or the demo first.",
  nav: "light",
  sections: [
    {
      block: "Form",
      name: "What are you building?",
      props: {
        formId: showcaseFormIds.getStarted,
        layout: "split",
        tone: "light",
        kicker: "Get started",
        title: "What are you building?",
        // The page's title: the form is what it's about.
        heading: "h1",
        text: "Two questions, then your next step: the code to build on, or the demo to look around first.",
      },
    },
    section(
      {
        name: "Skip ahead",
        style: sx({
          paddingTop: 0,
          paddingBottom: 64,
          gap: 12,
          alignItems: "center",
        }),
      },
      [
        button(
          { label: "Create your account", href: sitemap.signUp },
          { variant: "link", arrow: true },
        ),
        builtWith("forms", "center"),
      ],
    ),
  ],
};

const membersOpening = `## Five numbers, one question

Every number in this chapter answers the same question: does each new customer leave the company stronger, or just bigger? Revenue can climb for years while the answer is no. The five numbers below are how you find out early, while it's cheap to change course.

You don't need a finance team to track them. A spreadsheet, last quarter's invoices and an honest afternoon will do. The point isn't precision to the penny; it's knowing which way each number moves, and why.

## Gross margin: what a sale leaves you

Gross margin is revenue minus the cost of delivering it, as a share of revenue. For a software product, delivery is hosting, third-party services you pay per customer, payment fees and the support it takes to keep a customer running. Salaries for building new things don't count; they're the cost of growing, not of serving.

Say a plan costs £50 a month, and serving one customer costs £8 in hosting and services and £2 in payment fees. The gross margin is (50 − 10) ÷ 50, or 80%. That 80% is what pays for everything else: marketing, the team, and eventually profit.`;

const membersRest = `## Customer acquisition cost: what a customer costs to win

Customer acquisition cost (CAC) is everything you spent on sales and marketing in a period, divided by the new customers it brought in. Include the ads, the tools, the content you paid for and the share of salaries that goes to winning customers. Leave a cost out and you'll fund growth you can't afford.

Work it out by channel as well as in total. A blended CAC hides the channel that's quietly losing money behind the one that's carrying it.

## Lifetime value: what a customer is worth

Lifetime value (LTV) is the gross profit a customer brings in before they leave. The simple version: monthly revenue per customer, times gross margin, divided by monthly churn.

With the £50 plan, an 80% margin and 2% of customers leaving each month: 50 × 0.8 ÷ 0.02 = £2,000. Notice what moves it. Halve churn and LTV doubles; a 10% price rise adds 10%. That's why the chapters on retention and pricing come before the chapter on growth.

Treat LTV as an estimate. On a young product, churn is a guess from a few months of data, and a lifetime is a long time to extrapolate. Use the most cautious figure you can defend.

## LTV to CAC, and payback

The ratio of LTV to CAC says whether growth pays. Below 1, every customer loses money. Around 3 is a common rule of thumb for a healthy subscription business: enough margin to cover the costs CAC leaves out, and some to spare. Well above 5 usually means you're under-investing in growth.

Payback is the number of months it takes a customer's gross profit to repay what they cost to win: CAC divided by monthly revenue per customer times margin. If winning a customer costs £400 on the plan above, payback is 400 ÷ (50 × 0.8), or 10 months. Payback matters more than the ratio when cash is short: until it's reached, every new customer is a loan you've made.

## Cash: the number that ends companies

Profitable companies run out of money too. Annual plans paid up front bring cash in early; long payback, slow-paying invoices and stock you've bought ahead pull it out. Track three things each month: cash in the bank, net burn (cash out minus cash in) and runway, which is cash divided by net burn.

When runway drops under twelve months, every decision in this guide gets harder. The chapter on cash and funding covers what to do about it; the habit that matters here is looking every month, not when it's urgent.

## Your one-page dashboard

Put the five numbers on one page, one column per month:

| Number | How to work it out | Watch for |
| --- | --- | --- |
| Gross margin | (revenue − delivery costs) ÷ revenue | Falling as you grow |
| CAC | sales and marketing spend ÷ new customers | Rising in a channel |
| LTV | revenue per customer × margin ÷ churn | Churn creeping up |
| Payback | CAC ÷ (revenue per customer × margin) | Past 12 months |
| Runway | cash ÷ net monthly burn | Under 12 months |

Fill it in for the last six months before you read on. The next chapter, on pricing, will ask you which of these numbers a price change moves, and you'll want the answer to hand.`;

/**
 * The members' guide: chapter 2 of Fit for Business. Its opening is open
 * to anyone; the rest is free with an email, or as one of the month's free
 * reads (the site's meter).
 */
const membersGuidePage: TemplatePage = {
  slug: membersGuideSlug,
  title: "Know your numbers: margin, CAC, LTV, payback and cash",
  description:
    "Chapter 2 of Fit for Business: the five numbers that say whether each new customer leaves your company stronger, with a one-page dashboard.",
  nav: "transparent",
  access: {
    rule: { email: true },
    paywall: null,
    visible: 1,
    meter: true,
  } satisfies PageAccessSetting,
  sections: [
    {
      block: "Article",
      name: "The opening",
      props: {
        kicker: "Members' guide · Fit for Business, chapter 2",
        title: "Know your numbers: margin, CAC, LTV, payback and cash",
        lead: "The five numbers that say whether each new customer leaves your company stronger, and a one-page dashboard to keep them on.",
        markdown: membersOpening,
        contents: false,
      },
    },
    {
      block: "Article",
      name: "For members",
      props: {
        hero: false,
        readingTime: false,
        kicker: "",
        title: "",
        lead: "",
        markdown: membersRest,
      },
    },
    section(
      {
        name: "The whole guide",
        style: sx({
          paddingTop: 0,
          paddingBottom: 96,
          gap: 16,
          alignItems: "center",
          textAlign: "center",
        }),
      },
      [
        button(
          { label: "Get the whole guide", href: "/products/fit-for-business" },
          { variant: "accent", arrow: true },
        ),
        builtWith("paywalls", "center"),
      ],
    ),
  ],
};

/* The home page ------------------------------------------------------ */

/** The sample course's first lesson: free to anyone, one click from home. */
const firstLesson = sampleCourse.modules[0]?.lessons[0];
if (!firstLesson) throw new Error("The sample course has no lessons");
export const freeLessonPath = `/${firstLesson.slug}`;

/**
 * The community on the site (PRD 106, part B): its spaces open to anyone
 * signed in, so a free account is the way in. It says what members can
 * do there, not how many there are: no count is made up.
 */
const communityShowcase: BlockSpec = section(
  {
    name: "The community",
    style: merge(
      sx({
        ...wrap,
        alignItems: "center",
        textAlign: "center",
        color: "var(--neutral)",
      }),
      padY,
    ),
  },
  [
    kicker("The community on this site", {
      style: sx({ marginBottom: 16, color: "var(--dark-text)" }),
    }),
    text("Ask, share and hear from the team", {
      name: "Title",
      tag: "h3",
      preset: "h4",
      style: sx({ maxWidth: 720, color: "var(--neutral)" }),
    }),
    text(
      "Spaces for announcements, introductions and questions, with threads, mentions, reactions and events. Create a free account and you're in, with your own members' home beside it.",
      {
        name: "Text",
        preset: "body",
        style: sx({ maxWidth: 620, marginTop: 16, color: "var(--dark-text)" }),
      },
    ),
    stack(
      {
        name: "Buttons",
        style: sx({
          flexDirection: "row",
          flexWrap: "wrap",
          justifyContent: "center",
          alignItems: "center",
          gap: 20,
          marginTop: 28,
        }),
      },
      [
        button(
          {
            label: "Join with a free account",
            href: `${sitemap.signUp}?redirect=${encodeURIComponent(sitemap.community)}`,
          },
          { variant: "accent" },
        ),
        button(
          { label: "How it works", href: page("community") },
          { variant: "link", arrow: true },
        ),
      ],
    ),
  ],
);

/**
 * What the home page shows under a group's band: the shop's products, led
 * by Fit for Business, under Sell, and the sample course, with its free
 * lesson, and the community under Teach. Each says what it's built with.
 */
export const homeShowcases: Partial<Record<FeatureGroup, BlockSpec[]>> = {
  sell: [
    {
      block: "ProductGrid",
      name: "From the shop",
      props: {
        heading: "From the shop on this site",
        // The shop's newest, whatever it sells: the sample products on a
        // site that took them, its own on one that has them. With none,
        // the grid and the mark under it show nothing.
        source: "all",
        limit: 4,
        columns: 4,
        columnsTablet: 2,
        columnsMobile: 2,
        filters: false,
        loadMore: false,
      },
    },
    builtWith("store"),
  ],
  teach: [
    {
      block: "ImageCallout",
      name: "The sample course",
      props: {
        image: sampleCourse.cover,
        title: sampleCourse.title,
        text: "The course on this site: three modules of short lessons, each with an exercise. Module one is free to anyone, so you can start now.",
        cta: { label: "Start the free lesson", href: freeLessonPath },
      },
    },
    builtWith("courses"),
    // Its mark is the band under it, so the page's main button (an
    // experiment's target) is never its Join button.
    communityShowcase,
    builtWith("community", "center"),
  ],
};

/** Every showcase page: the overlays, Get started and the members' guide. */
export const showcasePages: TemplatePage[] = [
  ...showcaseOverlayPages,
  getStartedPage,
  membersGuidePage,
];

/** The forms the showcases use, each with the page it's installed with. */
export const showcaseForms: ShowcaseForm[] = [
  {
    id: showcaseFormIds.launchChecklist,
    name: "The launch checklist (content upgrade)",
    slug: "template-launch-checklist",
    definition: launchChecklistForm,
    destinations: [{ kind: "download", slug: templateDownload.slug }],
    usedBy: `${overlayFolder}/launch-checklist`,
  },
  {
    id: showcaseFormIds.helpful,
    name: "Was this helpful?",
    slug: "template-was-this-helpful",
    definition: helpfulForm,
    destinations: [],
    usedBy: `${overlayFolder}/was-this-helpful`,
  },
  {
    id: showcaseFormIds.getStarted,
    name: "Get started: what are you building?",
    slug: "template-get-started",
    definition: getStartedForm,
    destinations: [],
    usedBy: getStartedSlug,
  },
  {
    id: showcaseFormIds.tryForm,
    name: "Try it here (sandbox)",
    slug: "template-try-a-form",
    definition: tryForm,
    destinations: [],
    usedBy: `${overlayFolder}/${showcaseOverlayNames.tryForm}`,
  },
];
