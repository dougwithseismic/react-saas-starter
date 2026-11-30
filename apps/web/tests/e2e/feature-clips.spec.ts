import { expect, type Page, test } from "@playwright/test";
import {
  demoClipId,
  featureCatalogue,
  featuresIn,
  type MediaManifest,
  siteTemplate,
  templateContent,
} from "@repo/contracts";

// The home page's feature bands and /features (PRD 91), from the template,
// with no clip published and with two. The API is stubbed.
const now = "2026-11-30T10:00:00.000Z";
const stored = (slug: string) => {
  const page = siteTemplate.find((entry) => entry.slug === slug);
  if (!page) throw new Error(`No template page ${slug}`);
  return {
    slug: page.slug,
    title: page.title,
    description: page.description,
    content: templateContent(page),
    publishedAt: now,
  };
};

/** A published clip in the page's manifest, as pnpm demos:publish leaves it. */
function published(keys: string[]): MediaManifest {
  const media: MediaManifest = {};
  for (const key of keys) {
    const id = demoClipId(key);
    const poster = demoClipId(key, "poster");
    media[id] = {
      width: null,
      height: null,
      alt: `The ${key} clip.`,
      focus: null,
      placeholder: null,
      color: null,
      src: `/media/${id}/original.mp4`,
      srcset: "",
      video: {
        sources: [{ src: `/media/${id}/original.mp4`, type: "video/mp4" }],
        poster: `/media/${poster}/original.jpg`,
        captions: null,
        uploadedAt: now,
      },
    };
    media[poster] = {
      width: 1600,
      height: 1000,
      alt: "",
      focus: null,
      placeholder: null,
      color: null,
      src: `/media/${poster}/960.webp`,
      srcset: `/media/${poster}/960.webp 960w`,
    };
  }
  return media;
}

async function stub(page: Page, media: MediaManifest = {}) {
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route("**/media/**", (route) => route.fulfill({ status: 404 }));
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) => {
      const path = new URL(route.request().url()).searchParams.get("path");
      const slug = path === "/" ? "home" : (path ?? "/").slice(1);
      return route.fulfill({
        json: {
          page: stored(slug),
          header: stored("site-header"),
          footer: null,
          experiments: [],
          personalised: false,
          media,
        },
      });
    },
  );
}

test("the home page sells every feature, and an unpublished clip leaves nothing behind", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await stub(page);
  await page.goto("/");

  for (const group of ["build", "grow", "run"] as const) {
    const band = page.locator(`section#${group}`);
    await expect(band).toBeVisible();
    for (const feature of featuresIn(group))
      await expect(
        band.getByRole("heading", { name: feature.name, exact: true }),
      ).toBeVisible();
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
  for (const feature of featureCatalogue)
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
