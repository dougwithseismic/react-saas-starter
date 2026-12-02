import { expect, test } from "@playwright/test";
import {
  featureCatalogue,
  featureHref,
  featuresIn,
  liveFeatures,
  liveGroups,
} from "@repo/contracts";
import { published, stub } from "./clip-fixtures";

// The home page's feature bands and /features (PRD 91, PRD 104), from the
// template, with no clip published and with two. The API is stubbed.

test("the home page sells every feature, and an unpublished clip leaves nothing behind", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await stub(page);
  await page.goto("/");

  for (const group of liveGroups) {
    const band = page.locator(`section#${group}`);
    await expect(band).toBeVisible();
    for (const feature of featuresIn(group)) {
      const name = band.getByRole("heading", {
        name: feature.name,
        exact: true,
      });
      await expect(name).toBeVisible();
      // Each feature's name goes to its own page.
      await expect(name.getByRole("link")).toHaveAttribute(
        "href",
        featureHref(feature),
      );
    }
  }
  // No clip is published: no slot, no empty frame, no hint.
  await expect(page.locator("[data-clip-slot]")).toHaveCount(0);
  await expect(page.locator(".fc-frame, .fc-hint, .fc-hint-chip")).toHaveCount(
    0,
  );
  // Every tile's docs link goes to its page.
  const forms = featureCatalogue.find((feature) => feature.key === "forms");
  await expect(
    page
      .locator("section#build .fb-lead")
      .filter({ hasText: "Forms" })
      .getByRole("link", { name: "Read the docs" }),
  ).toHaveAttribute("href", `/docs/${forms?.docs}`);
  expect(errors).toEqual([]);
});

test("a published clip plays in its card, and Watch opens it with sound", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  // Every play(), and whether it came inside a click: iOS only lets a video
  // with sound start there.
  await page.addInitScript(() => {
    const seen = window as unknown as {
      plays: { controls: boolean; muted: boolean; inClick: boolean }[];
      inClick: boolean;
    };
    seen.plays = [];
    seen.inClick = false;
    window.addEventListener("click", () => (seen.inClick = true), true);
    window.addEventListener("click", () => (seen.inClick = false));
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      seen.plays.push({
        controls: this.controls,
        muted: this.muted,
        inClick: seen.inClick,
      });
      return play.call(this);
    };
  });
  await stub(page, published(["forms", "overlays"]));
  await page.goto("/");

  const lead = page.locator(".fb-lead").filter({ hasText: "Forms" });
  await expect(lead.locator('[data-clip-slot="forms"] video')).toHaveCount(1);
  const tile = page.locator(".fb-tile").filter({ hasText: "Overlays" });
  await expect(tile.locator('[data-clip-slot="overlays"]')).toHaveCount(1);
  // The other features still show nothing in place of their clips.
  await expect(page.locator("[data-clip-slot]")).toHaveCount(2);

  await tile.getByRole("button", { name: /Watch/ }).click();
  const dialog = page.getByRole("dialog", { name: "Overlays" });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("video[controls]")).toHaveCount(1);
  // Its video was started with sound inside the press itself.
  const plays = () =>
    page.evaluate(
      () =>
        (
          window as unknown as {
            plays: { controls: boolean; muted: boolean; inClick: boolean }[];
          }
        ).plays,
    );
  expect((await plays()).find((play) => play.controls)).toEqual({
    controls: true,
    muted: false,
    inClick: true,
  });
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  // The card's own clip rests while its full-screen player is open.
  const inline = lead.locator('[data-clip-slot="forms"] .lp-libvideo');
  await expect(inline).not.toHaveAttribute("data-paused");
  await lead.getByRole("button", { name: /Watch with sound/ }).click();
  await expect(page.getByRole("dialog", { name: "Forms" })).toBeVisible();
  await expect(inline).toHaveAttribute("data-paused", "true");
  await page.keyboard.press("Escape");
  await expect(inline).not.toHaveAttribute("data-paused");
  expect(errors).toEqual([]);
});

test("/features has a card per feature, each at its own address", async ({
  page,
}) => {
  await stub(page);
  await page.goto("/features#webhooks");
  for (const feature of liveFeatures)
    await expect(page.locator(`[id="${feature.key}"]`)).toHaveCount(1);
  const card = page.locator(".fs-item").filter({
    has: page.locator('[id="webhooks"]'),
  });
  await expect(card).toBeInViewport();
  // It lands with room for the floating header above it, not behind it.
  const space = await card.evaluate((element) =>
    Number.parseFloat(
      getComputedStyle(element).getPropertyValue("--nav-space") || "0",
    ),
  );
  expect(space).toBeGreaterThan(0);
  await expect
    .poll(async () => (await card.boundingBox())?.y ?? 0)
    .toBeGreaterThanOrEqual(space);
  // The index above each group jumps to its cards.
  await page.locator('.fs-index a[href="#forms"]').click();
  await expect(page).toHaveURL(/\/features#forms$/);
  await expect(
    page.locator(".fs-item").filter({ has: page.locator('[id="forms"]') }),
  ).toBeInViewport();
});

test("Back to a card's address leaves /features where the visitor left it", async ({
  page,
}) => {
  await stub(page);
  await page.goto("/features#webhooks");
  const card = page.locator(".fs-item").filter({
    has: page.locator('[id="webhooks"]'),
  });
  await expect(card).toBeInViewport();
  // Once the fonts are in and the card has landed, the visitor reads on.
  await expect
    .poll(() => page.evaluate(() => document.fonts.status))
    .toBe("loaded");
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => setTimeout(done))),
  );
  // Up the page, to the first card, and from its link to its page.
  const forms = featureCatalogue.find((each) => each.key === "forms");
  const href = forms ? featureHref(forms) : "";
  const link = page.locator(`.fs-item a[href="${href}"]`).first();
  await link.evaluate((element) => element.scrollIntoView({ block: "center" }));
  const left = await page.evaluate(() => Math.round(window.scrollY));
  // A click from script, so nothing scrolls the link into view first.
  await link.evaluate((element: HTMLElement) => element.click());
  await expect(page).toHaveURL(new RegExp(`${href}$`));
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/features#webhooks$/);
  await expect(card).toBeAttached();
  // The router puts the page back; the card doesn't land over it.
  await page.waitForTimeout(500);
  expect(
    Math.abs((await page.evaluate(() => window.scrollY)) - left),
  ).toBeLessThanOrEqual(2);
  // A reload is the same: the router puts the page back near the first
  // card (fonts arriving can still nudge it), and the card stays put.
  await page.reload();
  await expect(card).toBeAttached();
  await expect
    .poll(() => page.evaluate(() => document.fonts.status))
    .toBe("loaded");
  await page.waitForTimeout(500);
  await expect(link).toBeInViewport();
  await expect(card).not.toBeInViewport();
});
