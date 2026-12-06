import { expect, type Page, test } from "@playwright/test";
import { stub } from "./clip-fixtures";

// The UI kit, live, on the site's /ui-kit page (PRD 108, part C2): every UI
// kit component in the workshop's public frame, for a signed-out visitor,
// with the API stubbed.

/**
 * What the page's frames ask the API for: nothing of their own, the session
 * included. Only the cookie banner's mode, which every copy of the app asks
 * for on loading when its page doesn't carry it (the dev server's never
 * does; lib/consent.ts).
 */
function frameApiCalls(page: Page) {
  const calls: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (
      request.frame() !== page.mainFrame() &&
      pathname.startsWith("/api/") &&
      pathname !== "/api/site/consent"
    )
      calls.push(request.url());
  });
  return calls;
}

test("a visitor sees every UI kit component live, switches its state and the theme, and the frames ask the API for nothing of their own", async ({
  page,
}) => {
  // Every frame boots the app from the dev server, a few at a time.
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const calls = frameApiCalls(page);
  await stub(page);
  await page.goto("/ui-kit");

  await expect(
    page.getByRole("heading", { level: 1, name: /The UI Kit,\s*Live/i }),
  ).toBeVisible();
  // A card for every UI kit component with a workshop, each group saying
  // how many it has. The gallery loads once the page is hydrated.
  await expect(page.locator("[data-kit-card]").first()).toBeAttached();
  for (const group of await page.locator('section[id^="kit-"]').all()) {
    const stated = Number.parseInt(
      (await group.getByText(/^\d+ components?$/).textContent()) ?? "",
      10,
    );
    await expect(group.locator("[data-kit-card]")).toHaveCount(stated);
  }
  expect(await page.locator("[data-kit-card]").count()).toBeGreaterThan(40);

  // The Button's card draws it in the public frame, in its default state.
  const card = page.locator('[data-kit-card="Button"]');
  await card.scrollIntoViewIfNeeded();
  const frame = card.locator("iframe");
  await expect(frame).toHaveAttribute("data-ready", "true", {
    timeout: 20_000,
  });
  await expect(frame).toHaveAttribute(
    "src",
    "/ui-kit-frame?id=ui%3AButton&state=default&theme=light",
  );
  const drawn = card.frameLocator("iframe");
  await expect(
    drawn.locator('main[data-workshop-frame="ui:Button"][data-drawn]'),
  ).toBeAttached();
  await expect(
    drawn.getByRole("button", { name: "Save changes" }),
  ).toBeVisible();

  // A state's button draws that state, in a new frame.
  const states = card.getByRole("group", { name: "Button's states" });
  await states.getByRole("button", { name: "disabled", exact: true }).click();
  await expect(
    states.getByRole("button", { name: "disabled", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  // The new frame waits its turn to load (frames.ts), longer on a busy run.
  await expect(frame).toHaveAttribute("src", /state=disabled/, {
    timeout: 20_000,
  });
  await expect(frame).toHaveAttribute("data-ready", "true", {
    timeout: 20_000,
  });
  await expect(
    drawn.getByRole("button", { name: "Save changes" }),
  ).toBeDisabled();

  // Dark redraws the frames that are drawn, without loading them again.
  const src = await frame.getAttribute("src");
  await page.getByRole("button", { name: "Dark", exact: true }).click();
  await expect(drawn.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(
    drawn.getByRole("button", { name: "Save changes" }),
  ).toBeVisible();
  await expect(frame).toHaveAttribute("src", src ?? "");

  // A group's link scrolls to it.
  await page
    .getByRole("navigation", { name: "Jump to" })
    .getByRole("link", { name: "Forms" })
    .click();
  await expect(page).toHaveURL(/#kit-forms$/);
  await expect(
    page.getByRole("heading", { level: 2, name: "Forms" }),
  ).toBeInViewport();
  await expect(page.locator('[data-kit-card="Input"] iframe')).toHaveAttribute(
    "data-ready",
    "true",
    { timeout: 20_000 },
  );

  // Nothing runs off the side of a phone's screen.
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  expect(calls).toEqual([]);
  expect(errors).toEqual([]);
});

test("the public frame draws UI kit components only, and nothing else of the workshop", async ({
  page,
}) => {
  await stub(page);
  await page.goto("/ui-kit-frame?id=ui%3ABadge&theme=light");
  await expect(
    page.locator('main[data-workshop-frame="ui:Badge"][data-drawn]'),
  ).toBeAttached();
  await expect(page.locator("[data-workshop-cell]").first()).toBeVisible();

  // A feature component or a site block: no workshop here.
  for (const id of ["feature:admin.list.Tile", "block:HomeHero"]) {
    await page.goto(`/ui-kit-frame?id=${encodeURIComponent(id)}`);
    await expect(page.getByText("This has no workshop.")).toBeVisible();
  }
});
