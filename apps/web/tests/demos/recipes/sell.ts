// Sell: the store, its product feeds and members-only content (PRD 104).
// The store's clip, through the basket and checkout's preview, is part B's
// (../store-recipe.ts).
import { storeRecipe } from "../store-recipe";
import type { Recipe } from "./recipe";
import { asVisitor, pageId, revealed } from "./steps";

export const sellRecipes: Recipe[] = [
  storeRecipe,
  {
    feature: "product-feeds",
    title: "Product feeds for ad platforms",
    alt: "Admin → Store → Feeds: the platforms a new feed can go to, then a Meta feed's address, the first rows as Meta reads them, a product held back with the reason and its title template, then what's connected on the Events page.",
    docs: "product-feeds-and-meta",
    as: "admin",
    async run(d) {
      const { page } = d;
      await d.open(
        "/admin/store/feeds",
        page.getByRole("navigation", { name: "Store" }),
      );
      d.caption(
        "Feeds put the store in Meta, Google, Pinterest and TikTok catalogues.",
      );
      await d.hold(1000);
      // The first take makes the feed; a later one opens it.
      const made = page.getByRole("link", { name: "Meta catalogue" });
      if (await made.count()) await d.click(made.first());
      else {
        await d.click(page.getByRole("button", { name: "New feed" }).last());
        const dialog = page.getByRole("dialog");
        await d.point(
          dialog.getByRole("radio", { name: /Google Merchant Center/ }),
        );
        await d.hold(700);
        await d.click(dialog.getByRole("button", { name: "Make feed" }));
      }
      await d.waitFor(page.getByRole("heading", { name: "Addresses" }));
      d.caption("A private address to paste into Commerce Manager.");
      await d.point(page.getByLabel("XML address"));
      await d.hold(1000);
      const preview = page.getByRole("heading", { name: "Preview" });
      await d.scrollTo(preview, "start");
      d.caption("The first rows as Meta reads them, with the pixel's ids.");
      await d.hold(1800);
      const products = page.getByRole("heading", { name: "Products" });
      await d.scrollTo(products, "start");
      d.caption(
        "A row Meta would refuse is held back with the reason. The rest still go.",
      );
      await d.point(page.getByRole("radio", { name: /Held back/ }));
      d.poster();
      await d.hold(1500);
      const title = page.getByLabel("Title", { exact: true });
      await d.scrollTo(title);
      d.caption("Rules, title templates and labels shape every row.");
      await d.point(title);
      await d.hold(2200);
      d.caption(
        "The pixel waits for a yes, and the server sends the same events with the same ids.",
      );
      await d.click(page.getByRole("link", { name: "All feeds" }));
      await d.click(page.getByRole("link", { name: "Ad platforms' events" }));
      await d.waitFor(page.getByRole("heading", { name: "Meta", exact: true }));
      await d.hold(1600);
    },
  },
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
      // The category with its count, not the sidebar's Paywalls.
      await d.click(page.getByRole("link", { name: /^Paywall\s*\d/ }));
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
