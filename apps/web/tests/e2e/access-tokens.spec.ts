import { expect, type Page, test } from "@playwright/test";
import { stubShell } from "./shell";

const now = "2026-11-29T10:00:00.000Z";
const token = "sst_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcdefgh";
type Key = {
  id: string;
  name: string;
  start: string;
  prefix: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
  lastRequest: string | null;
  expiresAt: string | null;
};

async function stubAccount(page: Page, keys: Key[]) {
  await stubShell(page);
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({
      json: {
        session: {
          id: "session_e2e",
          userId: "user_e2e",
          expiresAt: "2027-01-01T00:00:00.000Z",
          createdAt: now,
          updatedAt: now,
        },
        user: {
          id: "user_e2e",
          name: "Ada",
          email: "ada@example.com",
          emailVerified: true,
          onboardedAt: "2026-01-01T00:00:00.000Z",
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
  await page.route("**/api/agent/tools", (route) =>
    route.fulfill({
      json: {
        tools: [],
        mcpPath: "/api/mcp",
        mcpUrl: "https://mcp.starter.example.com",
      },
    }),
  );
  await page.route("**/api/auth/api-key/list*", (route) =>
    route.fulfill({
      json: { apiKeys: keys, total: keys.length, limit: null, offset: null },
    }),
  );
}

test("a user makes an access token, copies the connect command and revokes it", async ({
  page,
  context,
  browserName,
}) => {
  // Clipboard permissions are Chromium's; elsewhere the copy isn't read back.
  const clipboard = browserName === "chromium";
  if (clipboard)
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const keys: Key[] = [];
  await stubAccount(page, keys);
  let created: Record<string, unknown> | null = null;
  await page.route("**/api/auth/api-key/create", async (route) => {
    created = route.request().postDataJSON();
    const key: Key = {
      id: "key_1",
      name: String(created?.name),
      start: token.slice(0, 6),
      prefix: "sst_",
      enabled: true,
      createdAt: now,
      updatedAt: now,
      lastRequest: null,
      expiresAt: "2027-02-27T10:00:00.000Z",
    };
    keys.push(key);
    await route.fulfill({ json: { ...key, key: token } });
  });
  let revoked: unknown = null;
  await page.route("**/api/auth/api-key/delete", async (route) => {
    revoked = route.request().postDataJSON();
    keys.splice(0, keys.length);
    await route.fulfill({ json: { success: true } });
  });

  await page.goto("/account?tab=tokens");
  await expect(page.getByText("No tokens yet")).toBeVisible();
  await page.getByRole("button", { name: "Make your first token" }).click();

  const form = page.getByRole("form", { name: "New token" });
  await form.getByRole("button", { name: "Make token" }).click();
  await expect(
    form.getByText("Name it after where it'll be used"),
  ).toBeVisible();
  await form.getByLabel("Name").fill("Claude Code on my laptop");
  await form.getByRole("radio", { name: /1 year/ }).click();
  await form.getByRole("button", { name: "Make token" }).click();

  await expect
    .poll(() => created)
    .toEqual({
      name: "Claude Code on my laptop",
      expiresIn: 365 * 86_400,
    });
  const reveal = page.getByRole("region", { name: "Your new token" });
  await expect(
    reveal.getByText("Copy “Claude Code on my laptop” now"),
  ).toBeVisible();
  await expect(reveal.getByText(token, { exact: true })).toBeVisible();
  await reveal
    .getByRole("button", { name: "Copy the Claude Code command" })
    .click();
  if (clipboard)
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      `claude mcp add --transport http starter https://mcp.starter.example.com --header "Authorization: Bearer ${token}"`,
    );

  await expect(
    reveal.getByText('"mcpServers"', { exact: false }),
  ).toBeVisible();

  await reveal.getByRole("button", { name: "I've copied it" }).click();
  await expect(page.getByText(token, { exact: true })).toHaveCount(0);
  const row = page
    .getByRole("list", { name: "Your tokens" })
    .getByRole("listitem", { name: "Claude Code on my laptop" });
  await expect(row).toContainText("sst_Ab…");
  await expect(row).toContainText("Never used");

  await row.getByRole("button", { name: "Revoke" }).click();
  await page.getByRole("button", { name: "Revoke token" }).click();
  await expect.poll(() => revoked).toEqual({ keyId: "key_1" });
  await expect(page.getByText("No tokens yet")).toBeVisible();
});

test("tokens show when they were last used and when they end", async ({
  page,
}) => {
  const day = 86_400_000;
  const at = (offset: number) => new Date(Date.now() + offset).toISOString();
  await stubAccount(page, [
    {
      id: "key_old",
      name: "Nightly script",
      start: "sst_Zx",
      prefix: "sst_",
      enabled: true,
      createdAt: at(-90 * day),
      updatedAt: at(-1 * day),
      lastRequest: at(-2 * 3_600_000),
      expiresAt: at(-1 * day),
    },
    {
      id: "key_soon",
      name: "Cursor",
      start: "sst_Qr",
      prefix: "sst_",
      enabled: true,
      createdAt: at(-20 * day),
      updatedAt: at(-20 * day),
      lastRequest: null,
      expiresAt: at(3 * day),
    },
  ]);
  await page.goto("/account?tab=tokens");
  const list = page.getByRole("list", { name: "Your tokens" });
  const old = list.getByRole("listitem", { name: "Nightly script" });
  await expect(old).toContainText("Expired");
  await expect(old).toContainText("Last used 2 hours ago");
  const soon = list.getByRole("listitem", { name: "Cursor" });
  await expect(soon).toContainText("Ends soon");
  await expect(soon).toContainText("Expires in 3 days");
  await expect(page.getByText("https://mcp.starter.example.com")).toBeVisible();
});
