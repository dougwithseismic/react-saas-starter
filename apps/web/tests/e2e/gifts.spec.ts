import { type Page as BrowserPage, expect, test } from "@playwright/test";
import {
  type AdminGift,
  type GiftOffers,
  type GiftPurchase,
  type GiftView,
  siteTemplate,
  templateContent,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Gift memberships as a giver and a recipient use them (PRD 121): /gift
// says plainly when gifts aren't on sale, a signed-out giver is sent to
// sign in and back to the same plan and term, a signed-in one fills the
// form and goes to Stripe with what they chose, /gifts waits for the
// webhook and thanks them with the link to send, and the link shows who
// it's from and redeems it (naming a workspace first if they have none).
// Admin → Gifts counts what was sold. Nothing scrolls sideways on a 375px
// phone. The API and Stripe are stubbed: payment, redemption and the
// webhook are tested against a database in apps/server.
const now = new Date().toISOString();
const errorsOf = new WeakMap<BrowserPage, string[]>();
test.beforeEach(async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 });
  const errors: string[] = [];
  errorsOf.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      !message.text().startsWith("Failed to load resource:")
    )
      errors.push(message.text());
  });
  await page.route("**/api/site/consent", (route) =>
    route.fulfill({ json: { mode: "off", regional: false, required: false } }),
  );
  const home = siteTemplate.find((entry) => entry.slug === "home");
  const header = siteTemplate.find((entry) => entry.slug === "site-header");
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) =>
      route.fulfill({
        json: {
          page: home && {
            slug: "home",
            title: home.title,
            description: home.description,
            content: templateContent(home),
            publishedAt: now,
          },
          path: "/",
          header: header && {
            slug: "site-header",
            title: "Header",
            description: "",
            content: templateContent(header),
            publishedAt: now,
          },
          footer: null,
          experiments: [],
        },
      }),
  );
});
test.afterEach(async ({ page }) => {
  expect(errorsOf.get(page) ?? []).toEqual([]);
});

const organization = { id: "org_e2e", name: "Acme" };
async function signedIn(page: BrowserPage, role = "user") {
  await stubShell(page, [organization]);
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({
      json: {
        session: {
          id: "session_e2e",
          userId: "user_e2e",
          activeOrganizationId: organization.id,
          expiresAt: "2027-01-01T00:00:00.000Z",
          createdAt: now,
          updatedAt: now,
        },
        user: {
          id: "user_e2e",
          name: "Sam Giver",
          email: "sam@example.com",
          emailVerified: true,
          onboardedAt: "2026-01-01T00:00:00.000Z",
          role,
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
}
async function signedOut(page: BrowserPage) {
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
}

const offers: GiftOffers = {
  enabled: true,
  emails: false,
  plans: [
    {
      plan: "pro",
      name: "Pro",
      description: "For growing teams.",
      terms: [1, 3, 6, 12].map((months) => ({
        months: months as 1 | 3 | 6 | 12,
        amount: 1200 * months,
        currency: "gbp",
      })),
    },
  ],
};
const stubOffers = (page: BrowserPage, given: GiftOffers = offers) =>
  page.route("**/api/gifts/offers", (route) => route.fulfill({ json: given }));

async function noSidewaysScroll(page: BrowserPage) {
  const wide = await page.evaluate(
    () =>
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth,
  );
  expect(wide).toBe(false);
}

test("while billing is off, /gift says gifts aren't on sale and takes nothing", async ({
  page,
}) => {
  await signedOut(page);
  await stubOffers(page, { enabled: false, emails: false, plans: [] });
  await page.goto("/gift");
  await expect(
    page.getByRole("heading", { name: "Give a membership" }),
  ).toBeVisible();
  await expect(page.getByText("Gifts aren't on sale yet.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Pay and send" })).toHaveCount(
    0,
  );
});

test("a signed-out giver picks a term and is sent to sign in and back to it", async ({
  page,
}) => {
  await signedOut(page);
  await stubOffers(page);
  await page.goto("/gift?plan=pro");
  // Three months is picked when the address doesn't say.
  await expect(page.getByRole("radio", { name: /3 months/ })).toBeChecked();
  await expect(page.getByText("3 months of Pro: £36.00")).toBeVisible();
  await page.getByText("6 months", { exact: true }).click();
  await expect(page).toHaveURL(/months=6/);
  await expect(page.getByText("6 months of Pro: £72.00")).toBeVisible();
  const signIn = page.getByRole("link", { name: "Sign in to give it" });
  await expect(signIn).toHaveAttribute(
    "href",
    `/sign-in?redirect=${encodeURIComponent("/gift?plan=pro&months=6")}`,
  );
  // Email isn't set up, so the giver is told they'll send the link.
  await expect(
    page.getByText("you'll get the gift's link to pass on yourself"),
  ).toBeVisible();
  await noSidewaysScroll(page);
});

test("a signed-in giver fills the form and goes to Stripe with what they chose", async ({
  page,
}) => {
  await signedIn(page);
  await stubOffers(page);
  const sent: Record<string, unknown>[] = [];
  let refuse = true;
  await page.route("**/api/gifts/checkout", (route) => {
    sent.push(route.request().postDataJSON());
    if (refuse) {
      refuse = false;
      return route.fulfill({
        status: 502,
        json: { error: { message: "Stripe didn't answer. Try again." } },
      });
    }
    return route.fulfill({ json: { url: "/gifts?gift=gift_1" } });
  });
  await page.route("**/api/gifts/mine", (route) =>
    route.fulfill({ json: { gifts: [], emails: false } }),
  );
  await page.goto("/gift?plan=pro&months=12");
  await expect(page.getByText("12 months of Pro: £144.00")).toBeVisible();
  await page.getByLabel("Their email").fill("ada@example.com");
  await page.getByLabel("Their name (optional)").fill("Ada");
  await expect(page.getByLabel("From")).toHaveValue("Sam Giver");
  await page.getByLabel("A message (optional)").fill("Happy birthday!");
  await page.getByText("On a date", { exact: true }).click();
  const tomorrow = await page.getByLabel("The day to send it").inputValue();
  expect(tomorrow).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  // The last day offered is 365 days on, so its nine in the morning is
  // inside the server's limit of 366 days.
  const latest = await page
    .getByLabel("The day to send it")
    .getAttribute("max");
  const [year, month, date] = (latest ?? "").split("-").map(Number);
  const local = new Date();
  local.setHours(0, 0, 0, 0);
  const lastDay = new Date(year ?? 0, (month ?? 1) - 1, date);
  expect(Math.round((lastDay.getTime() - local.getTime()) / 864e5)).toBe(365);
  await page.getByRole("button", { name: "Pay and send" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Stripe didn't answer. Try again.",
  );
  await page.getByRole("button", { name: "Pay and send" }).click();
  await expect(page).toHaveURL(/\/gifts\?gift=gift_1$/);
  expect(sent[1]).toMatchObject({
    plan: "pro",
    months: 12,
    recipientEmail: "ada@example.com",
    recipientName: "Ada",
    fromName: "Sam Giver",
    message: "Happy birthday!",
  });
  // Nine in the morning, where the giver is, on the day they picked.
  const at = new Date(String(sent[1]?.sendAt));
  expect(at.getHours()).toBe(9);
  expect(at.getDate()).toBe(new Date(`${tomorrow}T12:00`).getDate());
});

const purchase = (changes: Partial<GiftPurchase> = {}): GiftPurchase => ({
  id: "gift_1",
  plan: "pro",
  months: 3,
  status: "paid",
  amount: 3600,
  currency: "gbp",
  recipientEmail: "ada@example.com",
  recipientName: "Ada",
  fromName: "Sam",
  message: "Happy birthday!",
  sendAt: now,
  sentAt: null,
  redeemedAt: null,
  redeemUrl: "http://127.0.0.1/gift/gift_1.signature",
  createdAt: now,
  ...changes,
});

test("back from Stripe, /gifts waits for the payment and thanks the giver with the link", async ({
  page,
  context,
  browserName,
}) => {
  await signedIn(page);
  let asked = 0;
  await page.route("**/api/gifts/mine", (route) => {
    asked += 1;
    return route.fulfill({
      json: {
        gifts: [
          asked < 2
            ? purchase({ status: "pending", redeemUrl: null, amount: null })
            : purchase(),
          purchase({
            id: "gift_0",
            months: 1,
            recipientEmail: "lin@example.com",
            recipientName: null,
            redeemedAt: now,
          }),
        ],
        emails: false,
      },
    });
  });
  await page.goto("/gifts?gift=gift_1");
  await expect(page.getByText("Confirming your payment…")).toBeVisible();
  await expect(
    page.getByText("Thank you. Your gift of 3 months of Pro is paid."),
  ).toBeVisible();
  await expect(page.getByText("copy the link below")).toBeVisible();
  const list = page.getByRole("list", { name: "Your gifts" });
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await expect(list.getByText("Send them the link")).toBeVisible();
  await expect(list.getByText(/^Redeemed /)).toBeVisible();
  // Only the gift still waiting has its link.
  const link = list.getByRole("textbox");
  await expect(link).toHaveCount(1);
  await expect(link).toHaveValue("http://127.0.0.1/gift/gift_1.signature");
  if (browserName === "chromium") {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await list.getByRole("button", { name: "Copy link" }).click();
    await expect(list.getByRole("button", { name: "Copied" })).toBeVisible();
  }
  await noSidewaysScroll(page);
});

const view: GiftView = {
  plan: "pro",
  months: 3,
  fromName: "Sam",
  recipientName: "Ada",
  message: "Happy birthday!\nFrom all of us.",
  state: "ready",
  endsAt: null,
  workspaces: [],
};
const token = "gift_1.signature";

test("a recipient who isn't signed in sees the gift and signs up to redeem it", async ({
  page,
}) => {
  await signedOut(page);
  await page.route(`**/api/gifts/redeem/${token}`, (route) =>
    route.fulfill({ json: view }),
  );
  await page.goto(`/gift/${token}`);
  await expect(
    page.getByRole("heading", { name: "3 months of Pro, from Sam" }),
  ).toBeVisible();
  await expect(page.getByText("For Ada.")).toBeVisible();
  await expect(page.getByText("From all of us.")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Create an account to redeem" }),
  ).toHaveAttribute(
    "href",
    `/sign-up?redirect=${encodeURIComponent(`/gift/${token}`)}`,
  );
  await noSidewaysScroll(page);
});

test("a recipient with no workspace names one, then redeems the gift", async ({
  page,
}) => {
  await signedIn(page);
  let workspaces: GiftView["workspaces"] = [];
  await page.route(`**/api/gifts/redeem/${token}`, (route) =>
    route.fulfill({ json: { ...view, workspaces } }),
  );
  await page.route("**/api/gifts/redeem", (route) => {
    expect(route.request().postDataJSON()).toEqual({
      token,
      organizationId: organization.id,
    });
    return route.fulfill({
      json: {
        workspace: organization,
        plan: "pro",
        endsAt: "2027-03-04T09:00:00.000Z",
      },
    });
  });
  await page.goto(`/gift/${token}`);
  await expect(
    page.getByRole("link", { name: "Set up a workspace" }),
  ).toHaveAttribute(
    "href",
    `/onboarding?step=workspace&redirect=${encodeURIComponent(`/gift/${token}`)}`,
  );
  await expect(page.getByRole("button", { name: /^Redeem/ })).toHaveCount(0);
  // Back from naming one: the page says where it goes before the button.
  workspaces = [{ ...organization, subscribed: false }];
  await page.reload();
  await expect(page.getByText("It goes on Acme.")).toBeVisible();
  await page.getByRole("button", { name: "Redeem for Acme" }).click();
  await expect(page.getByText(/^Pro is on Acme until /)).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Open your dashboard" }),
  ).toBeVisible();
});

test("someone who runs more than one workspace chooses which gets the gift", async ({
  page,
}) => {
  await signedIn(page);
  const globex = { id: "org_globex", name: "Globex" };
  await page.route(`**/api/gifts/redeem/${token}`, (route) =>
    route.fulfill({
      json: {
        ...view,
        workspaces: [
          { ...organization, subscribed: false },
          { ...globex, subscribed: false },
          { id: "org_initech", name: "Initech", subscribed: true },
        ],
      },
    }),
  );
  await page.route("**/api/gifts/redeem", (route) => {
    expect(route.request().postDataJSON()).toEqual({
      token,
      organizationId: globex.id,
    });
    return route.fulfill({
      json: {
        workspace: globex,
        plan: "pro",
        endsAt: "2027-03-04T09:00:00.000Z",
      },
    });
  });
  await page.goto(`/gift/${token}`);
  const choices = page.getByRole("group", { name: "Which workspace gets it?" });
  await expect(choices.getByRole("radio", { name: "Acme" })).toBeChecked();
  await expect(choices.getByRole("radio", { name: /^Initech/ })).toBeDisabled();
  await expect(choices.getByText("Already subscribed")).toBeVisible();
  await choices.getByText("Globex").click();
  await expect(choices.getByRole("radio", { name: "Globex" })).toBeChecked();
  await page.getByRole("button", { name: "Redeem for Globex" }).click();
  await expect(page.getByText(/^Pro is on Globex until /)).toBeVisible();
  await noSidewaysScroll(page);
});

test("a link that doesn't hold, and a refunded gift, say so", async ({
  page,
}) => {
  await signedOut(page);
  await page.route("**/api/gifts/redeem/bad", (route) =>
    route.fulfill({
      status: 404,
      json: { error: { message: "This gift link doesn't work." } },
    }),
  );
  await page.route(`**/api/gifts/redeem/${token}`, (route) =>
    route.fulfill({ json: { ...view, state: "refunded" } }),
  );
  await page.goto("/gift/bad");
  await expect(page.getByText("This gift link doesn't work.")).toBeVisible();
  await expect(page.getByText("Check it's the whole link")).toBeVisible();
  await page.goto(`/gift/${token}`);
  await expect(page.getByText("This gift was refunded.")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Redeem/ })).toHaveCount(0);
});

test("Admin → Gifts counts gifts sold, redeemed and waiting", async ({
  page,
}) => {
  await signedIn(page, "admin");
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({
      json: {
        users: 1,
        admins: 1,
        newUsers30d: 0,
        organisations: 1,
        activeSubscriptions: 0,
        pastDueSubscriptions: 0,
        affiliates: 0,
        pendingApplications: 0,
        pages: 0,
        publishedPages: 0,
      },
    }),
  );
  const gift = (changes: Partial<AdminGift>): AdminGift => ({
    id: "gift_1",
    plan: "pro",
    months: 3,
    status: "paid",
    amount: 3600,
    currency: "gbp",
    buyerEmail: "sam@example.com",
    recipientEmail: "ada@example.com",
    paidAt: now,
    sendAt: now,
    sentAt: now,
    redeemedAt: null,
    workspace: null,
    endsAt: null,
    createdAt: now,
    ...changes,
  });
  const searches: (string | null)[] = [];
  await page.route("**/api/admin/gifts?*", (route) => {
    searches.push(new URL(route.request().url()).searchParams.get("q"));
    return route.fulfill({
      json: {
        counts: { sold: 2, redeemed: 1, unredeemed: 1, refunded: 0 },
        gifts: [
          gift({}),
          gift({
            id: "gift_0",
            recipientEmail: "lin@example.com",
            redeemedAt: now,
            workspace: { id: "org_lin", name: "Lin's" },
            endsAt: "2027-03-04T09:00:00.000Z",
          }),
        ],
        total: 2,
        page: 1,
        pageSize: 50,
      },
    });
  });
  await page.goto("/admin/gifts");
  const counts = page.getByLabel("Gifts in all");
  await expect(counts.getByText("Sold")).toBeVisible();
  await expect(counts.locator("dd")).toHaveText(["2", "1", "1", "0"]);
  await expect(
    page.getByRole("cell", { name: "ada@example.com" }),
  ).toBeVisible();
  await expect(page.getByText("Waiting")).toBeVisible();
  await expect(
    page.getByText("Redeemed", { exact: true }).last(),
  ).toBeVisible();
  await page.getByLabel("Search by email or plan").fill("lin");
  await expect.poll(() => searches.at(-1)).toBe("lin");
  await expect(page).toHaveURL(/q=lin/);
});
