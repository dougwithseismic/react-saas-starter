import { expect, test } from "@playwright/test";
import {
  featureByKey,
  featureCatalogue,
  featureHref,
  liveFeatures,
} from "@repo/contracts";
import { published, stub } from "./clip-fixtures";

// The home page's feature rows and /features (PRD 91, PRD 104, PRD 133),
// from the template, with no clip published and with two. The API is
// stubbed.

const nameOf = (key: string) => featureByKey(key)?.name ?? key;
const hrefOf = (key: string) => {
  const feature = featureByKey(key);
  if (!feature) throw new Error(`No feature ${key}`);
  return featureHref(feature);
};

test("the home page lists every feature, biggest first, and an unpublished clip leaves nothing behind", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await stub(page);
  await page.goto("/");

  const band = page.locator("section#features");
  const names = band.locator("li h3");
  // The biggest first: a newsletter, a community, courses and a store.
  await expect(names.first()).toHaveText(nameOf("newsletter"));
  await expect(names.nth(3)).toHaveText(nameOf("store"));
  // Ten at first, then all of them.
  await expect(band.locator("li:visible")).toHaveCount(10);
  await band
    .getByRole("button", { name: `Show all ${liveFeatures.length} features` })
    .click();
  // The rows alone: a row under the pointer also shows beside them.
  const rows = band.getByRole("list");
  for (const feature of liveFeatures) {
    const name = rows.getByRole("heading", { name: feature.name, exact: true });
    await expect(name).toBeVisible();
    // Each feature's name goes to its own page.
    await expect(name.getByRole("link")).toHaveAttribute(
      "href",
      featureHref(feature),
    );
  }
  // No clip is published: no slot, no empty frame, no hint.
  await expect(page.locator("[data-clip-slot]")).toHaveCount(0);
  await expect(page.locator(".fc-frame, .fc-hint, .fc-hint-chip")).toHaveCount(
    0,
  );
  expect(errors).toEqual([]);
});

test("a row shows its feature beside the rows, and its clip plays there with Watch for sound", async ({
  page,
}, testInfo) => {
  // A phone has the rows alone, as links.
  test.skip(testInfo.project.name === "mobile", "no preview on a phone");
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
  // Two in the first ten rows that no use's row plays.
  await stub(page, published(["organisations", "billing"]));
  await page.goto("/");

  const band = page.locator("section#features");
  const preview = band.locator(".os-frows-preview");
  // The first row shows at first: its clip isn't published, so no frame.
  await expect(preview.locator("h3")).toHaveText(nameOf("newsletter"));
  await expect(page.locator("[data-clip-slot]")).toHaveCount(0);

  const row = (key: string) =>
    band.locator("li").filter({
      has: page.getByRole("heading", { name: nameOf(key), exact: true }),
    });
  await row("organisations").hover();
  await expect(preview.locator("h3")).toHaveText(nameOf("organisations"));
  await expect(
    preview.getByRole("link", { name: `See more: ${nameOf("organisations")}` }),
  ).toHaveAttribute("href", hrefOf("organisations"));
  const clip = preview.locator('[data-clip-slot="organisations"]');
  await expect(clip.locator("video")).toHaveCount(1);
  // Square, like every video on the site.
  await expect(clip.locator(".fc-frame")).toHaveCSS("border-radius", "0px");

  // Focus moves it too, as the keyboard reaches a row's link. The pointer
  // leaves the rows first: focus scrolls them, and a row that comes under a
  // resting pointer takes the preview, as it does for a visitor.
  await page.mouse.move(0, 0);
  await row("billing").getByRole("link").focus();
  await expect(preview.locator("h3")).toHaveText(nameOf("billing"));
  const inline = preview.locator('[data-clip-slot="billing"] .lp-libvideo');
  await expect(inline).toHaveCount(1);
  await expect(inline).not.toHaveAttribute("data-paused");

  await preview.getByRole("button", { name: /Watch with sound/ }).click();
  const dialog = page.getByRole("dialog", { name: nameOf("billing") });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("video[controls]")).toHaveCount(1);
  // The preview's clip rests while its full-screen player is open.
  await expect(inline).toHaveAttribute("data-paused", "true");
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
  const card = page.locator(".os-feature").filter({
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
  await page.locator('.os-group-index a[href="#forms"]').click();
  await expect(page).toHaveURL(/\/features#forms$/);
  await expect(
    page.locator(".os-feature").filter({ has: page.locator('[id="forms"]') }),
  ).toBeInViewport();
});

test("Back to a card's address leaves /features where the visitor left it", async ({
  page,
}) => {
  await stub(page);
  await page.goto("/features#webhooks");
  const card = page.locator(".os-feature").filter({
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
  const link = page.locator(`.os-feature a[href="${href}"]`).first();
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
