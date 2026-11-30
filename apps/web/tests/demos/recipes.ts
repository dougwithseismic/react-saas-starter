/*
 * One recipe per feature clip (PRD 89): who it's recorded as, its title and
 * description, the doc it belongs on, and what it does. Each starts on a
 * page opened off camera and speaks through captions; none types a secret
 * or depends on the date it's recorded. Add a feature by adding a recipe:
 * `pnpm demos:record <feature>` records it, `pnpm demos:publish` puts it in
 * the media library.
 */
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
  run: (director: Director) => Promise<void>;
};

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
];
