import { expect, test } from "@playwright/test";
import {
  siteTemplate,
  starterPageContent,
  templateContent,
} from "@repo/contracts";

// A password-protected page as a visitor sees it (PRD 80). The API is
// stubbed; what the server holds back, and the cookie, are tested in
// apps/server.
const now = "2026-11-30T10:00:00.000Z";
const headerPage = siteTemplate.find((page) => page.slug === "site-header");
const header = headerPage && {
  slug: "site-header",
  title: "Header",
  description: "",
  content: templateContent(headerPage),
  publishedAt: now,
};

test("a visitor enters a page's password and the page opens in place", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  let unlocked = false;
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: unlocked
          ? {
              page: {
                slug: "board",
                title: "Board pack",
                description: "Numbers for the board",
                content: starterPageContent("Board pack"),
                publishedAt: now,
              },
              header,
              footer: null,
            }
          : {
              page: {
                slug: "board",
                title: "Private page",
                description: "",
                content: {
                  ROOT: {
                    type: { resolvedName: "Page" },
                    isCanvas: true,
                    props: {},
                    nodes: [],
                  },
                },
                publishedAt: now,
                noindex: true,
              },
              header,
              footer: null,
              locked: true,
            },
      }),
  );
  const tries: unknown[] = [];
  await page.route("**/api/pages/unlock", (route) => {
    const body = route.request().postDataJSON();
    tries.push(body);
    // Right, but the browser drops the cookie: the page stays locked.
    if (body.password === "no-cookies") return route.fulfill({ status: 204 });
    if (body.password === "slow-down")
      return route.fulfill({
        status: 429,
        json: { error: { code: "RATE_LIMITED", message: "Too many" } },
      });
    if (body.password !== "board-2026")
      return route.fulfill({
        status: 400,
        json: {
          error: {
            code: "BAD_REQUEST",
            message: "That password isn't right. Check it and try again.",
          },
        },
      });
    unlocked = true;
    return route.fulfill({ status: 204 });
  });

  await page.goto("/board");
  await expect(
    page.getByRole("heading", { level: 1, name: "This page is private" }),
  ).toBeVisible();
  const field = page.getByLabel("Password", { exact: true });
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute("type", "password");

  // Nothing typed: asked for it, nothing sent.
  const open = page.getByRole("button", { name: "Open the page" });
  await open.click();
  await expect(page.getByRole("alert")).toHaveText("Enter the password.");
  expect(tries).toEqual([]);

  // Shown while typing, if the visitor wants to check it.
  await field.fill("board-2025");
  await page.getByRole("button", { name: "Show the password" }).click();
  await expect(field).toHaveAttribute("type", "text");
  await expect(field).toBeFocused();
  await page.getByRole("button", { name: "Hide the password" }).click();
  await expect(field).toHaveAttribute("type", "password");

  // Wrong: said plainly, the attempt selected to type over.
  await field.press("Enter");
  await expect(page.getByRole("alert")).toHaveText(
    "That password isn't right. Check it and try again.",
  );
  await expect(field).toHaveAttribute("aria-invalid", "true");
  expect(
    await field.evaluate(
      (input: HTMLInputElement) =>
        input.selectionEnd !== null &&
        input.selectionEnd - (input.selectionStart ?? 0) === input.value.length,
    ),
  ).toBe(true);
  await field.fill("slow-down");
  await open.click();
  await expect(page.getByRole("alert")).toHaveText(
    "That's a lot of tries from here. Wait a few minutes, then send it again.",
  );

  await field.fill("no-cookies");
  await open.click();
  await expect(page.getByRole("alert")).toHaveText(
    "The password was right, but your browser didn't keep it. Allow cookies for this site, then try again.",
  );
  await expect(open).toBeEnabled();

  // Right: the page loads where the question was, with its own title.
  await field.fill("board-2026");
  await open.click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Board pack" }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/board$/);
  await expect(page).toHaveTitle(/Board pack/);
  await expect(page.getByLabel("Password", { exact: true })).toHaveCount(0);
  expect(tries.at(-1)).toEqual({ path: "/board", password: "board-2026" });
  expect(errors).toEqual([]);
});
