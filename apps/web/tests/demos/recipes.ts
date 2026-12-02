/*
 * One recipe per feature clip (PRD 89): who it's recorded as, its title and
 * description, the doc it belongs on, and what it does. Each starts on a
 * page opened off camera and speaks through captions; none types a secret
 * or depends on the date it's recorded. Add a feature by adding a recipe:
 * `pnpm demos:record <feature>` records it, `pnpm demos:publish` puts it in
 * the media library.
 */
import { pagePath, sampleCourse, sampleLessonClip } from "@repo/contracts";
import type { Director } from "./director";

export type Recipe = {
  /** demos/out/<feature>/, and its key when published. */
  feature: string;
  title: string;
  /** What it shows, in a sentence: its description in the library. */
  alt: string;
  /** The public doc it's played on (docs/public), if any. */
  docs: string | null;
  /** Recorded signed in as the admin or the demo account (a viewer). */
  as: "admin" | "demo";
  /**
   * Not written yet (PRD 91): the clip's slot is on the site, waiting.
   * `pnpm demos:record` skips it; naming it says to write its steps.
   */
  stub?: true;
  run: (director: Director) => Promise<void>;
};

/**
 * A clip whose recipe isn't written yet: its key, title, what it will show
 * and where it's played, so the site can hold a place for it.
 */
function stub(
  feature: string,
  title: string,
  alt: string,
  docs: string,
  as: Recipe["as"] = "admin",
): Recipe {
  return {
    feature,
    title,
    alt,
    docs,
    as,
    stub: true,
    async run() {
      throw new Error(
        `The ${feature} recipe is a stub: write its steps in apps/web/tests/demos/recipes.ts, then record it.`,
      );
    },
  };
}

export const recipes: Recipe[] = [
  {
    feature: "affiliates",
    title: "Refer and earn",
    alt: "A customer's affiliate page: visits, sign-ups and earnings for the last 30 days, a tagged link built to a landing page, and the balance due at the next payout.",
    docs: "the-affiliate-program",
    as: "demo",
    async run(d) {
      const { page } = d;
      await d.open(
        "/affiliates",
        page.getByRole("heading", { name: "Last 30 days" }),
      );
      d.caption(
        "Refer and earn: customers share a link and earn a commission on what the people they bring go on to pay.",
      );
      await d.hold(1400);
      await d.point(page.getByText("Visits", { exact: true }));
      d.caption(
        "Visits, sign-ups, paying customers and earnings for the last 30 days, day by day.",
      );
      await d.hold(900);
      await d.point(page.getByText("Earnings", { exact: true }));
      d.poster();
      await d.hold(1300);
      d.caption("A link to any page, with a tag to tell their places apart.");
      await d.type(page.getByLabel("Campaign tag (optional)"), "newsletter");
      await d.hold(700);
      await d.click(page.getByRole("button", { name: "Copy this link" }));
      await d.hold(1200);
      d.caption(
        "Commission waits, is approved, then paid on the next payout date.",
      );
      await d.point(page.getByText(/^Next payout:/));
      await d.hold(1600);
    },
  },
  {
    feature: "ab-tests",
    title: "A/B tests",
    alt: "The experiments list with a finished headline test, opened to its results: each variant's conversion, its chance of being best, and the daily numbers.",
    docs: "ab-and-bandit-tests",
    as: "admin",
    async run(d) {
      const { page } = d;
      await d.open(
        "/admin/experiments",
        page.getByRole("heading", { name: "All tests" }),
      );
      d.caption(
        "Every test on the site, with its leader and how sure the result is.",
      );
      await d.hold(1200);
      await d.point(page.getByText("Visitors in tests"));
      await d.hold(700);
      d.caption("Open a test to read its results.");
      await d.click(page.getByText("Sample: Shorter hero headline"));
      await d.waitFor(page.getByText("Over time", { exact: true }));
      await d.hold(900);
      d.caption(
        "Visitors, conversions and the rate, with a plain answer on whether there's a winner yet.",
      );
      await d.point(page.getByText(/chance to be best/));
      await d.hold(1600);
      d.caption(
        "Day by day, so a lead that held is easy to tell from a fluke.",
      );
      await d.point(page.getByText("Over time", { exact: true }));
      await d.moveTo(780, 470);
      d.poster();
      await d.hold(1500);
      d.caption(
        "Each variant's traffic, conversions, uplift and chance of being best.",
      );
      await d.point(page.getByRole("row", { name: /New headline/ }));
      await d.hold(2200);
    },
  },
  {
    feature: "glossary",
    title: "Glossary",
    alt: "The glossary searched by an abbreviation, a term opened with its short definition first, and a term link's definition card in its explanation.",
    docs: "the-glossary",
    as: "admin",
    async run(d) {
      const { page } = d;
      await d.open(
        "/glossary",
        page.getByRole("heading", { level: 1, name: "Glossary" }),
      );
      d.caption("Every term the site uses, A to Z, in plain English.");
      await d.hold(1200);
      await d.point(page.getByRole("navigation", { name: "Terms by letter" }));
      await d.hold(700);
      d.caption("Search as you type: abbreviations find their term.");
      await d.type(page.getByRole("searchbox"), "mrr");
      await d.hold(1100);
      await d.click(
        page.getByRole("link", { name: /^Monthly recurring revenue/ }),
      );
      await d.waitFor(
        page.getByRole("heading", {
          level: 1,
          name: "Monthly recurring revenue",
        }),
      );
      d.caption("The short definition first, then how to work it out.");
      await d.hold(1400);
      d.caption("Other terms it mentions link to theirs, with a card to read.");
      const link = page.locator("a.term-link").first();
      await d.scrollTo(link);
      await d.point(link);
      await d.waitFor(page.getByRole("tooltip"));
      d.poster();
      await d.hold(2000);
    },
  },
  {
    feature: "newsletter",
    title: "Newsletter",
    alt: "A new newsletter post written in Admin → Newsletter, with a paywall break and a paid part, its email previewed as free and paid readers get it, then the sending domain's records.",
    docs: "the-newsletter",
    as: "admin",
    async run(d) {
      const { page } = d;
      const newPost = page.getByRole("button", { name: "New post" }).first();
      await d.open("/admin/newsletter", newPost);
      d.caption("Write a post once: it goes on your site and out by email.");
      await d.hold(900);
      await d.click(newPost);
      await d.type(
        page.getByRole("textbox", { name: "Title" }),
        "What we learned shipping weekly",
      );
      await d.click(page.getByRole("button", { name: "Create post" }));
      const body = page.getByRole("textbox", { name: "Post", exact: true });
      await d.waitFor(body);
      d.caption("Write it in the same editor as the rest of the site.");
      await d.type(
        body,
        "Twelve weeks, twelve releases. Here's what changed for our customers.",
      );
      await d.hold(600);
      d.caption("Add a paywall break: below it, only paying readers.");
      await d.click(page.getByRole("button", { name: "Add a paywall break" }));
      const paid = page.getByRole("textbox", {
        name: "Below the break",
        exact: true,
      });
      await d.waitFor(paid);
      await d.type(paid, "The numbers behind each release, week by week.");
      await d.hold(600);
      d.caption("Preview the email each reader gets, free or paid.");
      await d.click(page.getByRole("tab", { name: "Preview" }));
      await d.waitFor(page.getByRole("radio", { name: "Free subscribers" }));
      await d.click(page.getByRole("radio", { name: "Free subscribers" }));
      d.poster();
      await d.hold(1600);
      await d.click(page.getByRole("button", { name: "Save", exact: true }));
      await page.getByText("Unsaved changes").waitFor({ state: "hidden" });
      d.caption(
        "Sending waits until your domain's SPF, DKIM and DMARC records pass.",
      );
      await d.open(
        "/admin/newsletter/sending",
        page.getByRole("heading", { name: "Domain records" }),
      );
      await d.point(page.getByRole("heading", { name: "Domain records" }));
      await d.hold(2000);
    },
  },
  {
    feature: "product-feeds",
    title: "Product feeds for Meta",
    alt: "A Meta feed of the store's products: its address, the first rows as Meta reads them, a product held back with the reason, a title template saved, then what's connected on the Events page.",
    docs: "product-feeds-and-meta",
    as: "admin",
    async run(d) {
      const { page } = d;
      await d.open(
        "/admin/store/feeds",
        page.getByRole("navigation", { name: "Store" }),
      );
      d.caption(
        "A feed puts the store in Meta's catalogue: one row per size and colour.",
      );
      await d.hold(1200);
      // The first take makes the feed; a later one opens it.
      const made = page.getByRole("link", { name: "Meta catalogue" });
      if (await made.count()) await d.click(made.first());
      else {
        await d.click(page.getByRole("button", { name: "New feed" }).last());
        await d.hold(700);
        await d.click(page.getByRole("button", { name: "Make feed" }));
      }
      await d.waitFor(page.getByRole("heading", { name: "Addresses" }));
      d.caption("A private address to paste into Commerce Manager.");
      await d.point(page.getByLabel("XML address"));
      await d.hold(1300);
      const preview = page.getByRole("heading", { name: "Preview" });
      await d.scrollTo(preview, "start");
      d.caption(
        "The first rows exactly as Meta reads them, with the ids the pixel sends.",
      );
      await d.hold(1800);
      const products = page.getByRole("heading", { name: "Products" });
      await d.scrollTo(products, "start");
      d.caption(
        "A row Meta would refuse is held back with the reason. The rest still go.",
      );
      await d.point(page.getByRole("radio", { name: /Held back/ }));
      d.poster();
      await d.hold(1800);
      const title = page.getByLabel("Title", { exact: true });
      await d.scrollTo(title);
      d.caption("Templates write each row's title from its options.");
      await d.type(title, "{product}, {colour}, {size}", { clear: true });
      await d.hold(600);
      // A later take finds it saved already.
      const save = page.getByRole("button", { name: "Save and build" });
      if (await save.isEnabled()) await d.click(save);
      await d.hold(1400);
      d.caption(
        "The pixel waits for a yes, and the server sends the same events with the same ids.",
      );
      await d.click(page.getByRole("link", { name: "All feeds" }));
      await d.click(page.getByRole("link", { name: "Meta's events" }));
      await d.waitFor(page.getByRole("heading", { name: "Connection" }));
      await d.hold(2200);
    },
  },
  // Stubs (PRD 91): every feature on the site has a clip slot, recorded
  // once its recipe is written. Each line says what the clip should show.
  stub(
    "montage",
    "A tour of the starter",
    "The whole product in quick cuts: a page edited and published, a form, a test's results, an affiliate's earnings, billing and an agent's proposal.",
    "whats-in-the-starter",
  ),
  stub(
    "page-editor",
    "Page editor",
    "A page open in the editor: a heading changed in place, a section inserted and styled for phones, then published.",
    "edit-pages-in-place",
  ),
  stub(
    "forms",
    "Forms",
    "A form built on the canvas with a few questions and an image, placed on a page, then an answer arriving in Admin → Forms.",
    "forms",
  ),
  stub(
    "overlays",
    "Overlays",
    "A newsletter overlay made from its starter, edited at its own size, then opened from a button on the live page.",
    "overlays",
  ),
  stub(
    "paywalls",
    "Members-only content",
    "A page locked to Pro from Page settings, its paywall made from a starter, then a visitor choosing a plan and the page opening after checkout.",
    "members-only-content",
  ),
  stub(
    "media",
    "Media library",
    "Images and a video uploaded to Admin → Media, alt text written once, and the image placed on a page.",
    "the-media-library",
  ),
  stub(
    "embeds",
    "Videos, maps, tabs and slideshows",
    "A video, a map, tabs and a slideshow added to a page from the Insert tab.",
    "embeds-tabs-and-slideshows",
  ),
  stub(
    "effects",
    "Hover, press and scroll effects",
    "A button given a hover state, and a section made to move as the page scrolls.",
    "hover-press-and-scroll-effects",
  ),
  stub(
    "page-history",
    "Page history",
    "A page's history: versions by day, one compared with the draft, then restored.",
    "page-history",
  ),
  stub(
    "preview-and-schedule",
    "Preview links and scheduled publishing",
    "A preview link made for a draft and opened without signing in, then a publish scheduled for later.",
    "preview-links-and-scheduling",
  ),
  stub(
    "comments",
    "Comments and presence",
    "A comment pinned to a heading with a teammate mentioned, a reply, then the thread resolved.",
    "comments-and-presence",
  ),
  stub(
    "site-search",
    "Site search",
    "A visitor opens search with ⌘K and finds a page and an answer as they type.",
    "site-search",
  ),
  stub(
    "languages",
    "Languages",
    "French added in Site settings, a page translated beside the original, then read at /fr.",
    "languages-and-translations",
  ),
  stub(
    "redirects",
    "Redirects and custom code",
    "A redirect added for an old address and followed, then a tag added to every page.",
    "redirects-and-custom-code",
  ),
  stub(
    "cookie-banner",
    "Cookie banner",
    "The cookie banner set to ask first, then declined and accepted on the live site.",
    "cookie-banner",
  ),
  stub(
    "headers-and-files",
    "Response headers and files",
    "A response header and an ads.txt file added in Site settings, then checked at their addresses.",
    "headers-and-files",
  ),
  stub(
    "site-status",
    "Coming soon and maintenance mode",
    "Site status switched to coming soon with a launch time, then the coming soon page with its countdown and waitlist, as a visitor sees it.",
    "coming-soon-and-maintenance-mode",
  ),
  stub(
    "personalisation",
    "Audiences and personalisation",
    "A finished test's By audience view, with the winning variant kept for phones in one click.",
    "ab-and-bandit-tests",
  ),
  stub(
    "analytics",
    "Analytics and speed",
    "Admin → Analytics: traffic, sources and conversions, then the Speed view's Core Web Vitals by page.",
    "analytics-and-the-audience",
  ),
  stub(
    "audience",
    "Audience",
    "Admin → Audience: subscribers, enquiries and downloads, with an enquiry marked handled.",
    "analytics-and-the-audience",
  ),
  stub(
    "seo",
    "Search engines and assistants",
    "A page's search listing and share card set in the editor, then the sitemap and llms file.",
    "search-engines-and-assistants",
  ),
  stub(
    "answers",
    "Answers",
    "The answers library searched as you type, and an answer opened with its short answer first.",
    "answers-comparisons-and-free-tools",
  ),
  stub(
    "comparisons",
    "Comparisons and case studies",
    "The comparison page narrowed to the rows that differ, then the alternatives list.",
    "answers-comparisons-and-free-tools",
  ),
  stub(
    "free-tools",
    "Free tools",
    "A free calculator filled in, its result shared as a link and emailed.",
    "answers-comparisons-and-free-tools",
  ),
  stub(
    "sign-in",
    "Sign-in and accounts",
    "The sign-in page's methods, a passkey sign-in, then two-factor turned on in Account → Security.",
    "sign-in-and-accounts",
  ),
  stub(
    "organisations",
    "Organisations and roles",
    "An organisation's members: someone invited by email, a role changed, and the invitation link copied.",
    "organisations-members-and-roles",
  ),
  stub(
    "organisation-settings",
    "Organisation settings",
    "Organisation settings: the logo uploaded on General, three addresses invited at once on Members, then the Billing and Audit log tabs.",
    "organisations-members-and-roles",
  ),
  stub(
    "sso",
    "Single sign-on and audit log",
    "Single sign-on settings with the redirect URI copied, then the team's audit log filtered and exported.",
    "single-sign-on-and-the-audit-log",
  ),
  stub(
    "billing",
    "Stripe billing",
    "The billing page's plans, an upgrade through Stripe Checkout, and the plan's limits in place.",
    "plans-and-billing",
  ),
  stub(
    "store",
    "Store",
    "A product page with its options, Add to cart and checkout, then the order in Admin → Store → Orders marked fulfilled with tracking, and the buyer's Account → Orders.",
    "the-store",
  ),
  stub(
    "admin-panel",
    "Admin panel",
    "The admin panel's users and organisations searched and opened, then the audit log.",
    "the-admin-panel",
  ),
  stub(
    "agents",
    "Agents and the API",
    "Admin → Agents: a tool set to Approval, an agent's proposed page edit reviewed and approved.",
    "agents-and-the-api",
  ),
  stub(
    "automations",
    "Automations",
    "The weekly report previewed and sent as a test, then the site audit's broken links.",
    "automations",
  ),
  stub(
    "webhooks",
    "Webhooks and alerts",
    "A webhook added in Admin → Integrations and tested, then a Slack alert switched on.",
    "webhooks-and-alerts",
  ),
  {
    feature: "hooks",
    title: "Hooks",
    alt: "Admin → Developers before any hook is registered: the example to copy, the events a hook can run on, the guards and the empty run log.",
    docs: "hooks",
    as: "admin",
    async run(d) {
      const { page } = d;
      await d.open(
        "/admin/developers",
        page.getByRole("heading", { name: "Developers", exact: true }),
      );
      d.caption(
        "Hooks run your own code when things happen: a sign-up, a payment, a form answer.",
      );
      await d.hold(1400);
      await d.point(page.getByText('"user.signed_up": ['));
      d.caption(
        "Register a function for an event in one file. It runs after the change is saved, and is retried if it fails.",
      );
      await d.hold(1800);
      await d.point(page.getByText("pnpm hooks:fire user.signed_up"));
      d.caption("Fire an event at your local database to watch it run.");
      await d.hold(1400);
      await d.click(page.getByText(/^The \d+ events you can hook$/));
      await d.point(
        page.getByRole("list", { name: "Events" }).getByText("payment.first"),
      );
      d.poster();
      d.caption(
        "Every event you can hook, with when it's sent. The ones marked can go to a webhook too.",
      );
      await d.hold(1800);
      await d.scrollTo(page.getByRole("list", { name: "Guards" }));
      d.caption(
        "Guards run before a sign-up or a new organisation, and can turn it away with your message.",
      );
      await d.point(page.getByRole("listitem", { name: "Before sign-up" }));
      await d.hold(1800);
      d.caption(
        "Each run lands here, with every attempt, its error and Retry now.",
      );
      await d.point(page.getByText("No runs yet"));
      await d.hold(1600);
    },
  },
  stub(
    "email",
    "Email",
    "Admin → Setup's email checks, then a sign-in link arriving and opening the app.",
    "email",
  ),
  stub(
    "deploy",
    "Deploy to Railway",
    "The Railway template deployed from the deploy guide, then the live site's health check.",
    "deploy-to-railway",
  ),
];

/** Long enough to read a caption at an easy pace. */
const readFor = (line: string) => Math.max(2400, line.length * 62);

/**
 * The sample course's lesson clips (PRD 99, part B2): one a lesson, its
 * narration read out as captions over the lesson as a student sees it, the
 * video's poster on the lesson's heading. Apart from `recipes`, which are
 * the feature catalogue's clips: `pnpm demos:record course-<lesson>`
 * records one (the demo site has the sample course), `pnpm demos:publish`
 * publishes it, and the lesson's Video block plays it from then on, its
 * poster until then. There's no voice yet: the recorder makes no sound, so
 * the narration is the captions.
 */
export const lessonRecipes: Recipe[] = sampleCourse.modules.flatMap(
  (module, m) =>
    module.lessons.map(
      (lesson, l): Recipe => ({
        feature: sampleLessonClip(lesson.name),
        title: lesson.title,
        alt: `Module ${m + 1}, lesson ${l + 1} of the sample course: ${lesson.description}`,
        docs: null,
        as: "admin",
        async run(d) {
          const { page } = d;
          const heading = page.getByRole("heading", {
            level: 1,
            name: lesson.title,
          });
          await d.open(pagePath(lesson.slug), heading);
          const [first = lesson.title, ...rest] = lesson.narration;
          await d.scrollTo(heading);
          d.caption(first);
          d.poster();
          await d.hold(readFor(first));
          // Each line after the first over the next part of the lesson.
          const parts = page.locator(".co-lesson .mk-article article h2");
          for (const [index, line] of rest.entries()) {
            if ((await parts.count()) > index)
              await d.scrollTo(parts.nth(index), "start");
            else await d.scrollBy(420);
            d.caption(line);
            await d.hold(readFor(line));
          }
        },
      }),
    ),
);
