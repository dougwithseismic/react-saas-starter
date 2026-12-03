/*
 * Visual checks (PRD 108, part C2): every workshop state, at each of its
 * widths, drawn in the workshop's own frame (/admin/design/frame) and
 * compared with its baseline in baselines/<platform>/. Start it with
 * `pnpm test:visual`, which lists the entries first (index.test.ts);
 * `pnpm test:visual --update` rewrites the baselines that changed and
 * removes those no state draws any more.
 *
 * Drawn the same way every time: the API stubbed (a signed-in admin, and
 * 404 for anything else), nothing from another host, the clock fixed, the
 * light theme, reduced motion, animations and transitions off, fonts and
 * images loaded, and the frame's own `data-drawn` waited for. Images,
 * video, canvas and embedded frames are masked: their contents aren't the
 * component's look, and photos would make the baselines heavy.
 */
import { readdirSync, rmSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { visualSkips } from "./skips";
import {
  baselineName,
  baselinesDir,
  readVisualIndex,
  type VisualEntry,
} from "./visual-index";

const index = readVisualIndex();
const now = "2026-12-02T10:00:00.000Z";
/** Taller states are cut here: the top of a long block shows its look. */
const tallest = 1200;
/** The viewport's height for states drawn in the flow. */
const viewportHeight = 900;

async function stub(page: Page) {
  // Routes added later win: the session, then anything else on the API.
  // A pattern, not a function, so Playwright matches it without a round
  // trip to the test for every module the app loads.
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (route) =>
    route.abort(),
  );
  await page.route("**/api/**", (route) =>
    route.fulfill({ status: 404, json: { error: "Not found" } }),
  );
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({
      json: {
        session: {
          id: "session_visual",
          userId: "user_visual",
          activeOrganizationId: null,
          expiresAt: "2027-01-01T00:00:00.000Z",
          createdAt: now,
          updatedAt: now,
        },
        user: {
          id: "user_visual",
          name: "Grace",
          email: "admin@example.com",
          emailVerified: true,
          onboardedAt: "2026-01-01T00:00:00.000Z",
          role: "admin",
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
}

// Only the state itself: no state names, no borders between cells, and a
// cell that draws nothing is still a (1 px) picture of that.
const still = `
  *, *::before, *::after { transition: none !important; }
  [data-workshop-cell] {
    border: 0 !important;
    min-height: 1px;
    max-height: ${tallest}px;
    overflow: clip;
  }
  [data-workshop-label] { display: none !important; }
`;

/** Opens the frame and waits until it has drawn and settled. */
async function open(page: Page, entry: VisualEntry, state?: string) {
  const search = new URLSearchParams({ id: entry.id, theme: "light" });
  if (state) search.set("state", state);
  await page.goto(`/admin/design/frame?${search}`);
  await expect(page.locator("main[data-drawn]")).toBeAttached({
    timeout: 30_000,
  });
  await page.addStyleTag({ content: still });
  await page.evaluate(async () => {
    for (const image of document.images) image.loading = "eager";
    await Promise.all(
      [...document.images].map((image) => image.decode().catch(() => null)),
    );
    await document.fonts.ready;
  });
  await page.waitForLoadState("networkidle");
}

const masked = (page: Page) => ({
  mask: [page.locator("img, video, iframe, canvas")],
  maskColor: "#d9d9d9",
});

for (const [key, reason] of Object.entries(visualSkips))
  if (!key.includes("#"))
    test(key, () => {
      test.skip(true, reason);
    });

for (const entry of index.entries)
  test(entry.id, async ({ page }) => {
    // Each width loads the app in the frame again.
    test.setTimeout(20_000 + entry.widths.length * 15_000);
    for (const [key, reason] of Object.entries(visualSkips))
      if (key.startsWith(`${entry.id}#`))
        test
          .info()
          .annotations.push({ type: "skip", description: `${key}: ${reason}` });
    await stub(page);
    await page.clock.setFixedTime(new Date(now));
    for (const width of entry.widths) {
      // Drawn outside the flow (a dialog): a frame per state, as the
      // component view draws it, this tall.
      if (entry.minHeight) {
        await page.setViewportSize({ width, height: entry.minHeight });
        for (const state of entry.states) {
          await open(page, entry, state);
          await expect(page).toHaveScreenshot(
            baselineName(entry.id, state, width),
            masked(page),
          );
        }
        continue;
      }
      await page.setViewportSize({ width, height: viewportHeight });
      await open(page, entry);
      for (const state of entry.states) {
        const cell = page.locator(`[data-workshop-cell="${state}"]`);
        if (
          width === entry.widths[0] &&
          (await cell.boundingBox())?.height === 1
        )
          test.info().annotations.push({
            type: "draws nothing",
            description: `${entry.id}#${state} draws nothing in the workshop`,
          });
        await expect(cell).toHaveScreenshot(
          baselineName(entry.id, state, width),
          masked(page),
        );
      }
    }
  });

// A baseline no state draws any more: a state renamed, a width dropped or
// a component removed. `--update` deletes it; a check fails on it.
test("every baseline belongs to a state", () => {
  const platform = join(baselinesDir, process.platform);
  const wanted = new Set(
    index.entries.flatMap((entry) =>
      entry.states.flatMap((state) =>
        entry.widths.map((width) =>
          join(...baselineName(entry.id, state, width)),
        ),
      ),
    ),
  );
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? walk(path) : [path];
    });
  let files: string[] = [];
  try {
    files = walk(platform).map((file) => relative(platform, file));
  } catch {
    // No baselines for this platform yet.
  }
  const left = files.filter((file) => !wanted.has(file));
  if (test.info().config.updateSnapshots !== "none") {
    for (const file of left) rmSync(join(platform, file));
    return;
  }
  expect(
    left,
    "Baselines no state draws: run `pnpm test:visual --update`",
  ).toEqual([]);
});
