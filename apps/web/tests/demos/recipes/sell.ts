// Sell: the store and members-only content (PRD 104). The store's checkout comes with PRD 104 part B.
import type { Recipe } from "./recipe";
import { asVisitor, pageId, revealed } from "./steps";

/** The shop and a product, without checkout (it needs Stripe's keys). */
const shopRecipe: Recipe = {
  feature: "store",
  title: "Store",
  alt: "The shop with its categories and filters, then the Fit for Business guide: its gallery, an edition picked and its price.",
  docs: "the-store",
  as: "admin",
  async run(d) {
    const { page } = d;
    await asVisitor(d);
    await d.open("/shop", page.getByRole("heading", { level: 1 }));
    await revealed(d);
    d.caption("The shop, with a category for each kind of product.");
    const categories = page.getByRole("navigation", { name: "Categories" });
    await d.point(categories.getByRole("link", { name: "Guides" }));
    await d.hold(2200);
    d.caption("Filters come from the products' own options.");
    await d.click(page.locator("summary", { hasText: "Format" }));
    await d.hold(500);
    await d.click(page.getByRole("checkbox", { name: "PDF" }));
    await d.hold(1300);
    d.caption("Or open a category, with its own description.");
    await d.click(categories.getByRole("link", { name: "Guides" }));
    await d.waitFor(page.getByRole("heading", { level: 1, name: "Guides" }));
    await d.hold(1400);
    d.caption("Each product has its own page.");
    const product = page
      .locator('main a[href="/products/fit-for-business"]')
      .first();
    await d.point(product);
    await d.hold(700);
    await d.click(product);
    await d.waitFor(
      page.getByRole("heading", { level: 1, name: /^Fit for Business/ }),
    );
    await revealed(d, 600);
    d.caption("A gallery of its pictures.");
    await d.click(page.getByRole("button", { name: "Next image" }));
    await d.hold(900);
    await d.click(page.getByRole("button", { name: "Next image" }));
    await d.hold(900);
    d.caption("Pick an edition, and the price changes with it.");
    await d.click(page.getByRole("radio", { name: /^Guide \+ workbook/ }));
    d.poster();
    await d.hold(1300);
    await d.click(page.getByRole("radio", { name: /^Team licence/ }));
    await d.hold(1500);
  },
};

// HOOK, PRD 104 part B: the store clip's checkout recipe is `storeRecipe`
// in apps/web/tests/demos/store-recipe.ts (branch
// autopilot/104b-checkout-preview). When the two branches meet, swap the
// line below for:
//   import { storeRecipe } from "../store-recipe";
//   const store: Recipe = storeRecipe;
const store: Recipe = shopRecipe;

export const sellRecipes: Recipe[] = [
  store,
  {
    feature: "paywalls",
    title: "Members-only content",
    alt: "A paywall made from the Subscribe to keep reading starter in Admin → Overlays and published, a use-case page locked to paid plans from its settings, then the page as a visitor sees it: its opening section fading into the paywall with the plans.",
    docs: "members-only-content",
    as: "admin",
    async run(d) {
      const { page } = d;
      await d.open(
        "/admin/overlays/new",
        page.getByRole("heading", { name: "Pick a starting point" }),
      );
      d.caption(
        "A paywall is an overlay. Start from one of the paywall starters.",
      );
      await d.click(page.getByRole("link", { name: /^Paywall/ }));
      await d.hold(1300);
      await d.point(
        page.getByText("Subscribe to keep reading", { exact: true }),
      );
      await d.hold(700);
      d.caption("Design it like any overlay, then publish it.");
      await d.click(page.getByRole("button", { name: "Use this" }).first());
      await d.waitFor(page.getByRole("button", { name: "Publish" }), 30_000);
      await d.hold(1300);
      await d.click(page.getByRole("button", { name: "Publish" }));
      await d.waitFor(page.getByRole("button", { name: "Published" }));
      await d.hold(900);
      const id = await pageId(d, "use-cases/pricing-page-tests");
      await d.open(
        `/admin/pages/${id}/edit`,
        page.getByRole("button", { name: "Make it members-only" }),
      );
      d.caption(
        "Lock a page from its settings. It takes effect without publishing.",
      );
      await d.click(page.getByRole("button", { name: "Make it members-only" }));
      await d.click(page.getByRole("radio", { name: /^Any paid plan/ }));
      await d.hold(700);
      await d.point(page.getByText("Shown above it", { exact: true }));
      await d.hold(1100);
      await d.click(page.getByRole("button", { name: "Save", exact: true }));
      await d.hold(900);
      await asVisitor(d);
      await d.open(
        "/use-cases/pricing-page-tests",
        page.getByRole("heading", { level: 1 }),
      );
      await revealed(d);
      d.caption(
        "Visitors without a paid plan see the opening section, then the paywall.",
      );
      await d.hold(900);
      await d.scrollTo(
        page.getByRole("heading", { name: /Subscribe to keep reading/i }),
        "center",
      );
      d.poster();
      await d.hold(2900);
    },
  },
];
