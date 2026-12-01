// Grow: the tools that grow the site (PRD 104). One recipe per feature, in catalogue order.
import type { Recipe } from "./recipe";
import { asVisitor, revealed } from "./steps";

export const growRecipes: Recipe[] = [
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
    feature: "personalisation",
    title: "Audiences and personalisation",
    alt: "A finished headline test split by device: the control leads on desktops, the new headline on phones, and the new headline kept for phones in one click.",
    docs: "ab-and-bandit-tests",
    as: "admin",
    async run(d) {
      const { page } = d;
      await d.open(
        "/admin/experiments/stage_outcome_headline_test",
        page.getByRole("heading", { name: "By audience" }),
      );
      d.caption("Overall, neither headline wins this test.");
      await d.point(page.getByText(/chance to be best/));
      await d.hold(1400);
      d.caption("By audience splits the result by device, source or country.");
      await d.scrollTo(
        page.getByRole("heading", { name: "By audience" }),
        "start",
      );
      await d.point(page.getByRole("radio", { name: "Device" }));
      await d.hold(1200);
      d.caption("On desktops, the control leads.");
      await d.point(page.getByRole("region", { name: "Desktop" }));
      await d.hold(1600);
      d.caption("On phones, the new headline does.");
      await d.point(page.getByRole("region", { name: "Phone" }));
      d.poster();
      await d.hold(1800);
      d.caption(
        "Keep it for phones, with no test running. Everyone else gets the published page.",
      );
      await d.click(
        page.getByRole("button", { name: "Show Outcome headline to phones" }),
      );
      await d.waitFor(page.getByText("Outcome headline is shown to phones"));
      await d.hold(3400);
    },
  },
  {
    feature: "analytics",
    title: "Analytics and speed",
    alt: "Admin → Analytics: 30 days of visitors and sessions, the top pages and the sites that sent visitors, then the Speed view's Core Web Vitals by page.",
    docs: "analytics-and-the-audience",
    as: "admin",
    async run(d) {
      const { page } = d;
      await d.open(
        "/admin/analytics",
        page.getByRole("radio", { name: "Traffic" }),
      );
      await d.waitFor(page.getByText("Sessions from other sites"));
      d.caption("Analytics from the site itself, with no third-party script.");
      await d.point(page.getByText("Visitors", { exact: true }).first());
      await d.hold(2400);
      d.caption("Visitors, sessions, bounce rate and events, day by day.");
      await d.moveTo(900, 380);
      d.poster();
      await d.hold(2200);
      d.caption("Which pages are read, and which sites send visitors.");
      await d.scrollTo(page.getByRole("heading", { name: "Pages" }), "start");
      await d.point(page.getByRole("cell", { name: "/pricing", exact: true }));
      await d.hold(900);
      await d.scrollTo(page.getByText("Sessions from other sites"));
      await d.point(page.getByRole("cell", { name: "chatgpt.com" }));
      await d.hold(1100);
      d.caption("Speed shows the Core Web Vitals real visitors got.");
      await d.scrollBy(-3000);
      await d.click(page.getByRole("radio", { name: "Speed" }));
      await d.waitFor(page.getByText("Largest Contentful Paint"));
      await d.hold(1100);
      d.caption("Page by page, on phones or desktops.");
      await d.click(page.getByRole("radio", { name: "Mobile" }));
      await d.hold(600);
      await d.point(page.getByRole("cell", { name: "/", exact: true }));
      await d.hold(1700);
    },
  },
  {
    feature: "audience",
    title: "Audience",
    alt: "Admin → Audience: subscribers with their status and the form they used, then an enquiry from the contact form read and marked handled.",
    docs: "analytics-and-the-audience",
    as: "admin",
    async run(d) {
      const { page } = d;
      await d.open(
        "/admin/audience",
        page.getByText("Download requests", { exact: true }),
      );
      d.caption(
        "Everyone who subscribed, sent an enquiry or asked for a download.",
      );
      await d.point(page.getByText("Download requests", { exact: true }));
      await d.hold(3000);
      d.caption("Each subscriber's status, and the form they signed up from.");
      await d.scrollTo(
        page.getByRole("radio", { name: /^Subscribers/ }),
        "start",
      );
      await d.point(page.getByRole("columnheader", { name: "Source" }));
      await d.hold(2200);
      d.caption("Enquiries from the contact form wait here for a reply.");
      await d.click(page.getByRole("radio", { name: /^Enquiries/ }));
      await d.waitFor(page.getByText("Amelia Hart"));
      await d.hold(900);
      await d.click(page.getByText("Amelia Hart").first());
      await d.waitFor(page.getByRole("button", { name: /^Mark handled/ }));
      d.caption("Read the message and reply by email.");
      await d.point(page.getByRole("link", { name: "Reply by email" }));
      d.poster();
      await d.hold(1800);
      d.caption("Mark it handled, and the next one opens.");
      await d.click(page.getByRole("button", { name: /^Mark handled/ }));
      await d.hold(2200);
    },
  },
  {
    feature: "seo",
    title: "Search engines and assistants",
    alt: "Admin → Site settings: the site's summary changed with its link preview updating as it's typed and saved, then the llms.txt file showing it and the sitemap.",
    docs: "search-engines-and-assistants",
    as: "admin",
    async run(d) {
      const { page } = d;
      await d.open(
        "/admin/site",
        page.getByRole("heading", { name: "Site settings" }),
      );
      d.caption(
        "What the site tells search engines, assistants and link previews.",
      );
      await d.point(page.getByLabel("Site name"));
      await d.hold(2800);
      d.caption(
        "Change its summary, and the link preview follows as you type.",
      );
      await d.type(
        page.getByLabel("Summary"),
        "Sign-in, billing and a site editor.",
      );
      await d.scrollTo(
        page.getByText("Link previews", { exact: true }),
        "start",
      );
      await d.hold(1200);
      d.poster();
      d.caption("Save, and every public page uses it at once.");
      await d.click(page.getByRole("button", { name: "Save", exact: true }));
      await d.hold(1200);
      await d.open("/llms.txt", "body");
      d.caption(
        "llms.txt gives assistants the summary and every published page.",
      );
      await d.moveTo(560, 52);
      await d.hold(2700);
      await d.open("/sitemap.xml", "body");
      d.caption(
        "The sitemap lists every published page with the day it last changed.",
      );
      await d.moveTo(420, 180);
      await d.hold(2900);
    },
  },
  {
    feature: "answers",
    title: "Answers",
    alt: "The answers library searched as you type, then an answer opened: its short answer first, its outline and the full answer.",
    docs: "answers-comparisons-and-free-tools",
    as: "admin",
    async run(d) {
      const { page } = d;
      await asVisitor(d);
      const search = page.getByRole("searchbox", { name: "Search answers" });
      await d.open("/answers", search);
      await revealed(d);
      d.caption(
        "Straight answers to the questions buyers ask, one question per page.",
      );
      await d.point(page.getByRole("heading", { level: 1 }));
      await d.hold(2700);
      d.caption("Visitors search as they type, or filter by topic.");
      await d.scrollBy(330);
      await d.type(search, "test");
      await d.hold(1500);
      await d.click(
        page.getByRole("link", { name: /How long should an A\/B test run/i }),
      );
      await d.waitFor(
        page.getByRole("heading", {
          level: 1,
          name: /How long should an A\/B test run/i,
        }),
      );
      await revealed(d);
      d.caption("The question is the heading, with its author.");
      await d.hold(2400);
      d.caption(
        "The short answer comes first: the part search engines and assistants quote.",
      );
      const short = page.getByText("Short answer", { exact: true });
      // Far enough that the heading and byline clear the floating header.
      await d.scrollBy(590);
      await d.point(short);
      d.poster();
      await d.hold(2800);
      d.caption("Then the full answer, with an outline to jump around it.");
      await d.point(page.getByText("On this page", { exact: true }));
      await d.hold(2500);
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
        page.getByRole("heading", {
          level: 1,
          name: "Every term we use, in plain English",
        }),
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
    feature: "comparisons",
    title: "Comparisons and case studies",
    alt: "The starter against building it yourself, narrowed to the rows where they differ, then the alternatives list and the case study's figures.",
    docs: "answers-comparisons-and-free-tools",
    as: "admin",
    async run(d) {
      const { page } = d;
      await asVisitor(d);
      await d.open(
        "/compare/starter-vs-building-it-yourself",
        page.getByRole("heading", { level: 1 }),
      );
      await revealed(d);
      d.caption(
        "A comparison page: your product against an alternative, row by row.",
      );
      await d.hold(1500);
      const differ = page.getByRole("button", { name: /Where they differ/i });
      await d.point(differ);
      await d.hold(1100);
      d.caption("Visitors can narrow it to the rows where the two differ.");
      await d.click(differ);
      await d.hold(1500);
      d.caption("Then a tally, and who should pick which.");
      await d.scrollTo(page.getByText(/is ahead on/i), "center");
      d.poster();
      await d.hold(2200);
      await d.open("/alternatives", page.getByRole("heading", { level: 1 }));
      await d.recorder.offCamera(async () => {
        await d.scrollTo(page.getByText(/That.s us/i), "start");
        await d.hold(900);
      });
      d.caption("An alternatives page sets out each route, and who it suits.");
      await d.point(page.getByText(/That.s us/i).first());
      await d.hold(1300);
      await d.scrollBy(320);
      await d.hold(1400);
      await d.open(
        "/customers/this-site",
        page.getByRole("heading", { level: 1 }),
      );
      await revealed(d);
      d.caption(
        "A case study gives the result in figures and the client's words.",
      );
      await d.scrollTo(page.getByText(/section blocks to build pages from/i));
      await d.hold(1700);
      await d.scrollTo(
        page.getByText(/We change the site the way our buyers will/i),
      );
      await d.hold(1800);
    },
  },
  {
    feature: "free-tools",
    title: "Free tools",
    alt: "The A/B test duration calculator: the daily visitors changed and the answer following, a bolder lift tried, and the result copied as a link.",
    docs: "answers-comparisons-and-free-tools",
    as: "admin",
    async run(d) {
      const { page } = d;
      await d.open(
        "/tools/ab-test-sample-size",
        page.getByRole("textbox", { name: "Visitors a day to the page" }),
      );
      await d.recorder.offCamera(() =>
        page.evaluate(() => window.scrollTo({ top: 640 })),
      );
      d.caption(
        "A free tool: visitors put in their numbers and get an answer at once.",
      );
      await d.point(page.getByText("Your result"));
      await d.hold(3000);
      d.caption("Fewer visitors a day, and the test takes longer.");
      await d.type(
        page.getByRole("textbox", { name: "Visitors a day to the page" }),
        "400",
        { clear: true },
      );
      await d.hold(1600);
      d.caption("A bolder change needs fewer visitors. Try one.");
      await d.scrollTo(page.getByText(/What a bolder change buys/i));
      await d.click(page.getByRole("button", { name: /Try it/i }).nth(2));
      await d.hold(1500);
      d.caption(
        "Nothing is stored: the result lives in the address, so the link shares it.",
      );
      await d.scrollTo(page.getByRole("button", { name: "Copy link" }));
      await d.click(page.getByRole("button", { name: "Copy link" }));
      d.poster();
      await d.hold(2200);
    },
  },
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
];
