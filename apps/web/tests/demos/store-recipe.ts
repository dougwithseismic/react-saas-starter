/*
 * The store's clip (PRD 104, part B): the shop, the Fit for Business guide
 * with an edition picked, the cart drawer, then checkout's preview, as a
 * visitor sees them on a site without Stripe's keys (the recorder's stack
 * has none). Its own file, so it can go in whichever list of recipes the
 * store's feature has: `storeRecipe` is the "store" feature's clip.
 */
import { checkoutPreviewLabel } from "@repo/contracts";
import type { Recipe } from "./recipes";

export const storeRecipe: Recipe = {
  feature: "store",
  title: "Store",
  alt: "The shop, the Fit for Business guide with an edition picked and added to the cart, then checkout's preview: the order beside a payment form that can't be used until Stripe is connected.",
  docs: "the-store",
  as: "demo",
  async run(d) {
    const { page } = d;
    // Signed out, off camera: the shop as a visitor sees it.
    await d.recorder.offCamera(() => page.context().clearCookies());
    await d.open("/shop", page.getByRole("heading", { level: 1 }));
    await d.recorder.offCamera(() => d.hold(900));
    d.caption("A shop on your site, with your products and their options.");
    await d.hold(1600);
    const product = page
      .locator('main a[href="/products/fit-for-business"]')
      .first();
    await d.click(product);
    await d.waitFor(
      page.getByRole("heading", { level: 1, name: /^Fit for Business/ }),
    );
    await d.recorder.offCamera(() => d.hold(600));
    d.caption("Pick an edition, and the price changes with it.");
    await d.click(page.getByRole("radio", { name: /^Guide \+ workbook/ }));
    await d.hold(900);
    d.caption("Add it to the cart.");
    await d.click(page.getByRole("button", { name: "Add to cart" }));
    const drawer = page.getByRole("dialog", { name: /Your cart/ });
    await d.waitFor(drawer.getByRole("button", { name: "Checkout" }));
    await d.hold(500);
    d.caption(
      "Until Stripe is connected, the cart works as it will, marked as a preview.",
    );
    await d.point(drawer.getByText(checkoutPreviewLabel));
    d.poster();
    await d.hold(2000);
    await d.click(drawer.getByRole("button", { name: "Checkout" }));
    const pay = page.getByRole("button", { name: "Preview only" });
    await d.waitFor(pay);
    await d.recorder.offCamera(() => d.hold(400));
    d.caption("Checkout opens as it will look: the order beside the payment.");
    await d.point(page.getByRole("region", { name: checkoutPreviewLabel }));
    await d.hold(1800);
    d.caption("Nothing can be paid, and no order is made, until it's live.");
    // Just far enough to bring Pay up, not the footer with it.
    await d.scrollBy(180);
    await d.point(pay);
    await d.hold(2400);
  },
};
