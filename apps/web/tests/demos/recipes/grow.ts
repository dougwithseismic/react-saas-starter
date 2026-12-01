// Grow: the tools that grow the site (PRD 104). One recipe per feature, in catalogue order.
import { type Recipe, stub } from "./recipe";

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
