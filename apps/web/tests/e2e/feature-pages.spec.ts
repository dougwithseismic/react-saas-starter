import { expect, type Page, test } from "@playwright/test";
import {
  featureByKey,
  featureGroupInfo,
  featureHref,
  featureTryHref,
  liveFeatures,
  relatedFeatures,
  sitemap,
  starterCode,
} from "@repo/contracts";
import { published, stub } from "./clip-fixtures";

// A feature's own page and /demos (PRD 104, in the Operator Stack look of
// PRD 133), from the template, with no clip published and with some. The
// API is stubbed.

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

const feature = (key: string) => {
  const found = featureByKey(key);
  if (!found) throw new Error(`No feature ${key}`);
  return found;
};

test("a feature's page opens with its name, then what it does, how it works with Try it, related features and one call to action", async ({
  page,
}) => {
  const errors = watchErrors(page);
  const forms = feature("forms");
  await stub(page);
  await page.goto(featureHref(forms));

  const hero = page.locator(".os-fold");
  await expect(
    hero.getByRole("heading", { level: 1, name: forms.name }),
  ).toBeVisible();
  await expect(hero.getByText(forms.pitch)).toBeVisible();
  const crumbs = hero.getByRole("navigation", { name: "Breadcrumb" });
  await expect(crumbs.getByRole("link", { name: "Features" })).toHaveAttribute(
    "href",
    "/features",
  );
  await expect(
    crumbs.getByRole("link", { name: featureGroupInfo[forms.group].name }),
  ).toHaveAttribute("href", `/features#${forms.group}`);
  // The page itself ends the trail, for a screen reader.
  await expect(crumbs.locator('[aria-current="page"]')).toHaveText(forms.name);
  await expect(
    hero.getByRole("link", { name: "Read the docs" }),
  ).toHaveAttribute("href", `/docs/${forms.docs}`);
  // No clip is published: nothing in its place, not even an empty frame,
  // and no card on the photo.
  await expect(page.locator("[data-clip-slot]")).toHaveCount(0);
  await expect(page.locator(".fc-frame, .fc-hint")).toHaveCount(0);
  await expect(hero.locator(".os-film-card")).toHaveCount(0);

  // What it does, numbered, with the words across the width.
  const what = page.locator("#what");
  await expect(what.getByRole("heading", { level: 2 })).toHaveText(forms.short);
  await expect(what.locator(".os-split-inner")).not.toHaveAttribute(
    "data-clip",
  );
  for (const point of forms.points)
    await expect(what.getByText(point, { exact: true })).toBeVisible();

  // Try it opens it in the demo account, as the steps' button does.
  await expect(hero.getByRole("link", { name: "Try it" })).toHaveAttribute(
    "href",
    featureTryHref(forms) ?? "",
  );
  const steps = page.locator("#demo");
  const how = steps.getByRole("heading", { name: "How it works" });
  await how.scrollIntoViewIfNeeded();
  await expect(how).toBeInViewport();
  await expect(
    steps.getByRole("link", { name: forms.tryIt?.label }),
  ).toHaveAttribute("href", featureTryHref(forms) ?? "");
  for (const step of forms.steps)
    await expect(steps.getByText(step.title, { exact: true })).toBeVisible();
  // The demo account is read-only, and the docs are a link under the steps.
  await expect(steps).toContainText("read-only");
  await expect(
    steps.locator(`.os-dark-docs a[href="/docs/${forms.docs}"]`),
  ).toHaveCount(1);

  // Three related features, each to its own page.
  for (const related of relatedFeatures(forms))
    await expect(
      page.locator(`#related .os-cards a[href="${featureHref(related)}"]`),
    ).toHaveCount(1);
  // One call to action at the end, on the photo band: the code, which is
  // free on GitHub, then the demo.
  const closing = page.locator(".os-photoband");
  await expect(closing).toHaveCount(1);
  const code = closing.getByRole("link", { name: "Get the code" });
  await expect(code).toHaveAttribute("href", starterCode);
  await expect(code).toHaveAttribute("target", "_blank");
  await expect(
    closing.getByRole("link", { name: "Open the demo" }),
  ).toHaveAttribute("href", sitemap.demo);
  expect(errors).toEqual([]);
});

test("a feature tried on the site itself links straight there, and its page plays its clip once it's published", async ({
  page,
  isMobile,
}) => {
  const errors = watchErrors(page);
  const store = feature("store");
  await stub(page, published([store.clip]));
  await page.goto(featureHref(store));

  const hero = page.locator(".os-fold");
  await expect(
    hero.getByRole("heading", { level: 1, name: store.name }),
  ).toBeVisible();
  const card = hero.getByRole("button", { name: "Watch it work" });
  const dialog = page.getByRole("dialog", { name: store.name });
  if (isMobile) {
    // A phone's photo has no room for the card (as on the home page): the
    // clip is beside what the feature does, below.
    await expect(card).toBeHidden();
  } else {
    // The card on the photo is the clip's poster, and opens it with sound.
    await card.click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  }
  // And it plays beside what the feature does.
  const what = page.locator("#what");
  await expect(what.locator(".os-split-inner")).toHaveAttribute(
    "data-clip",
    "",
  );
  const clip = what.locator(`[data-clip-slot="${store.clip}"]`);
  await expect(clip.locator("video")).toHaveCount(1);
  await clip.getByRole("button", { name: /Watch with sound/ }).click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  // Not a demo-account feature: Try it opens the shop, with no demo note.
  const steps = page.locator("#demo");
  await expect(
    steps.getByRole("link", { name: store.tryIt?.label }),
  ).toHaveAttribute("href", store.tryIt?.href ?? "");
  await expect(steps).not.toContainText("read-only");
  expect(errors).toEqual([]);
});

test("a feature with nothing to open shows its steps instead, with no empty row for buttons", async ({
  page,
}) => {
  const errors = watchErrors(page);
  const quiet = liveFeatures.find((each) => !each.tryIt);
  if (!quiet) throw new Error("Every feature has a Try it");
  await stub(page);
  await page.goto(featureHref(quiet));
  const hero = page.locator(".os-fold");
  const button = hero.getByRole("link", { name: "See how it works" });
  await expect(button).toHaveAttribute("href", "#demo");
  await expect(hero.getByRole("link", { name: "Try it" })).toHaveCount(0);
  await button.click();
  const steps = page.locator("#demo");
  await expect(
    steps.getByRole("heading", { name: "How it works" }),
  ).toBeInViewport();
  await expect(steps.locator(".os-buttons")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("/demos says the clips are coming while none is published", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await stub(page);
  await page.goto("/demos");
  await expect(
    page.getByRole("heading", { level: 1, name: /Watch every\s*feature work/ }),
  ).toBeVisible();
  await expect(page.getByText(/The clips are being recorded/)).toBeVisible();
  await expect(page.locator(".os-lib-chip")).toHaveCount(0);
  await expect(page.locator("[data-clip-slot]")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("/demos lists the published clips by group, filters in the address, and opens each full screen", async ({
  page,
}) => {
  const errors = watchErrors(page);
  const keys = ["forms", "overlays", "store", "courses", "billing"];
  await stub(page, published(keys));
  await page.goto("/demos");

  const library = page.locator(".os-lib");
  await expect(library.locator("[data-clip-slot]")).toHaveCount(keys.length);
  // A chip for every group with a clip, after All, which is chosen.
  const groups = [
    ...new Set(keys.map((key) => featureGroupInfo[feature(key).group].name)),
  ];
  await expect(library.locator(".os-lib-chip")).toHaveText(["All", ...groups]);
  await expect(library.getByRole("button", { name: "All" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // Each card links to its feature's page.
  for (const key of keys)
    await expect(
      library.locator(`.os-lib-card a[href="${featureHref(feature(key))}"]`),
    ).not.toHaveCount(0);

  // Choosing a group narrows the list and keeps the choice in the address.
  const sell = featureGroupInfo.sell.name;
  await library.getByRole("button", { name: sell }).click();
  await expect(page).toHaveURL(/\/demos\?group=sell$/);
  await expect(library.getByRole("button", { name: sell })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(library.locator("[data-clip-slot]")).toHaveCount(1);
  await expect(library.getByRole("heading", { level: 2 })).toHaveText([sell]);

  // The address opens the same view.
  await page.reload();
  await expect(library.locator("[data-clip-slot]")).toHaveCount(1);
  // The address names a group by its key, and a link by its label's
  // slug, from before, opens the same group.
  const teach = featureGroupInfo.teach.name;
  await library.getByRole("button", { name: teach }).click();
  await expect(page).toHaveURL(/\/demos\?group=teach$/);
  await page.goto("/demos?group=teach-and-community");
  await expect(library.getByRole("button", { name: teach })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(library.getByRole("heading", { level: 2 })).toHaveText([teach]);
  await page.goto("/demos?group=sell");

  // Watch opens the clip full screen.
  const store = feature("store");
  await library.getByRole("button", { name: `Watch: ${store.name}` }).click();
  const dialog = page.getByRole("dialog", { name: store.name });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("video[controls]")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  // All brings every group back, and the address loses the filter.
  await library.getByRole("button", { name: "All" }).click();
  await expect(page).toHaveURL(/\/demos$/);
  await expect(library.locator("[data-clip-slot]")).toHaveCount(keys.length);
  expect(errors).toEqual([]);
});

test("a feature's page and /demos fit a phone's screen", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "The widths are a phone's");
  const errors = watchErrors(page);
  await stub(page, published(liveFeatures.map((one) => one.clip)));
  for (const path of [
    featureHref(feature("courses")),
    featureHref(feature("sign-in")),
    "/demos",
  ]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    for (const width of [390, 360]) {
      await page.setViewportSize({ width, height: 800 });
      const wide = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(wide, `${path} at ${width}px`).toBeLessThanOrEqual(0);
    }
  }
  expect(errors).toEqual([]);
});
