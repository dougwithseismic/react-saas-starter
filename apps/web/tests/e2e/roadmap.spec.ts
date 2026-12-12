import { expect, type Page, test } from "@playwright/test";
import { stubShell } from "./shell";

const organization = { id: "org_rm_e2e", name: "Roadmap Co" };

async function stubSession(page: Page, role: "user" | "admin" | "viewer") {
  const now = new Date().toISOString();
  await stubShell(page, [organization]);
  await page.route("**/api/auth/get-session", (route) =>
    route.fulfill({
      json: {
        session: {
          id: `sess_${role}`,
          token: `tok_${role}`,
          userId: `user_${role}`,
          activeOrganizationId: organization.id,
          createdAt: now,
          updatedAt: now,
          expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
        },
        user: {
          id: `user_${role}`,
          name:
            role === "admin"
              ? "Ada Admin"
              : role === "viewer"
                ? "Vera Viewer"
                : "Milo Member",
          email: `${role}@example.com`,
          role,
          emailVerified: true,
          twoFactorEnabled: false,
          onboardedAt: now,
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({
      json: {
        users: 12,
        organisations: 4,
        subscriptions: 3,
        affiliates: 0,
        pages: 5,
        experiments: 0,
        pendingProposals: 0,
        waitingComments: 0,
        supportOpen: 0,
      },
    }),
  );
}

test("public /roadmap supports filtering, upvoting, submitting requests and comments", async ({
  page,
}) => {
  await stubSession(page, "user");

  const items = [
    {
      id: "rm_1",
      title: "Slack digest notifications",
      slug: "slack-digest-notifications",
      description: "Send weekly updates straight to a Slack channel.",
      status: "planned",
      category: "integration",
      voteCount: 14,
      commentCount: 1,
      isPinned: true,
      isPublic: true,
      votedByMe: false,
      authorName: "Ada Admin",
      shippedAt: null,
      createdAt: "2026-12-10T10:00:00.000Z",
      updatedAt: "2026-12-10T10:00:00.000Z",
    },
    {
      id: "rm_2",
      title: "Dark mode for emails",
      slug: "dark-mode-for-emails",
      description: "Better dark theme rendering across Apple Mail and Gmail.",
      status: "shipped",
      category: "improvement",
      voteCount: 9,
      commentCount: 0,
      isPinned: false,
      isPublic: true,
      votedByMe: true,
      authorName: "Milo Member",
      shippedAt: "2026-12-11T10:00:00.000Z",
      createdAt: "2026-12-09T10:00:00.000Z",
      updatedAt: "2026-12-11T10:00:00.000Z",
    },
  ];

  await page.route("**/api/roadmap**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() === "GET" && url.pathname === "/api/roadmap") {
      const status = url.searchParams.get("status");
      const q = (url.searchParams.get("q") ?? "").toLowerCase();
      const filtered = items.filter((item) => {
        if (status && item.status !== status) return false;
        if (
          q &&
          !item.title.toLowerCase().includes(q) &&
          !item.description.toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      });
      return route.fulfill({
        json: {
          items: filtered,
          counts: {
            total: items.length,
            underReview: items.filter((i) => i.status === "under_review")
              .length,
            planned: items.filter((i) => i.status === "planned").length,
            inProgress: items.filter((i) => i.status === "in_progress").length,
            shipped: items.filter((i) => i.status === "shipped").length,
          },
        },
      });
    }
    if (req.method() === "POST" && url.pathname === "/api/roadmap") {
      const body = req.postDataJSON() as {
        title: string;
        description: string;
        category: string;
      };
      const created = {
        id: "rm_new",
        title: body.title,
        slug: "audit-log-webhooks",
        description: body.description,
        status: "under_review",
        category: body.category,
        voteCount: 1,
        commentCount: 0,
        isPinned: false,
        isPublic: true,
        votedByMe: true,
        authorName: "Milo Member",
        shippedAt: null,
        createdAt: "2026-12-12T10:00:00.000Z",
        updatedAt: "2026-12-12T10:00:00.000Z",
      };
      items.push(created);
      return route.fulfill({ status: 201, json: created });
    }
    if (req.method() === "POST" && url.pathname === "/api/roadmap/rm_1/vote") {
      const target = items[0];
      if (!target) return route.fulfill({ status: 404 });
      target.votedByMe = !target.votedByMe;
      target.voteCount += target.votedByMe ? 1 : -1;
      return route.fulfill({
        json: {
          itemId: target.id,
          voted: target.votedByMe,
          voteCount: target.voteCount,
        },
      });
    }
    return route.continue();
  });

  await page.goto("/roadmap");
  await expect(
    page.getByRole("heading", { name: "Product Roadmap" }),
  ).toBeVisible();
  await expect(page.getByText("Slack digest notifications")).toBeVisible();

  // Upvote rm_1: count moves 14 -> 15.
  const upvoteBtn = page.getByRole("button", {
    name: /Upvote Slack digest notifications/i,
  });
  await upvoteBtn.click();
  await expect(
    page.getByRole("button", {
      name: /Remove upvote from Slack digest notifications \(15 votes\)/i,
    }),
  ).toBeVisible();

  // Filter by Shipped tab.
  await page.getByRole("tab", { name: /Shipped/i }).click();
  await expect(page.getByText("Dark mode for emails")).toBeVisible();
  await expect(page.getByText("Slack digest notifications")).toBeHidden();

  // Switch back to All and submit a new feature request.
  await page.getByRole("tab", { name: /^All/i }).click();
  await page.getByRole("button", { name: "Request a feature" }).click();
  await page.getByLabel("Title").fill("Audit log webhooks");
  await page
    .getByLabel("Details")
    .fill("Stream workspace audit events to SIEM.");
  await page.getByRole("button", { name: "Submit request" }).click();
  await expect(page.getByText("Audit log webhooks")).toBeVisible();
});

test("Admin → Roadmap displays Voter MRR, updates status, and enforces read-only viewer protection", async ({
  page,
}) => {
  await stubSession(page, "admin");

  const board = {
    items: [
      {
        id: "rm_mrr_1",
        title: "SAML group sync",
        slug: "saml-group-sync",
        description: "Map IdP groups directly to workspace roles.",
        status: "planned",
        category: "feature",
        voteCount: 8,
        commentCount: 2,
        isPinned: true,
        isPublic: true,
        votedByMe: false,
        authorName: "Paula Pro",
        shippedAt: null,
        createdAt: "2026-12-10T10:00:00.000Z",
        updatedAt: "2026-12-10T10:00:00.000Z",
        voterMrrPence: 4700,
        payingVoterCount: 2,
      },
    ],
    summary: {
      totalItems: 1,
      plannedOrInProgress: 1,
      shippedItems: 0,
      totalVotes: 8,
      totalVoterMrrPence: 4700,
    },
  };

  const patches: unknown[] = [];

  await page.route("**/api/admin/roadmap**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() === "GET" && url.pathname === "/api/admin/roadmap") {
      return route.fulfill({ json: board });
    }
    if (
      req.method() === "PATCH" &&
      url.pathname === "/api/admin/roadmap/rm_mrr_1"
    ) {
      const body = req.postDataJSON() as { status?: string };
      patches.push(body);
      const first = board.items[0];
      if (body.status && first) {
        first.status = body.status;
        if (body.status === "shipped") {
          board.summary.plannedOrInProgress = 0;
          board.summary.shippedItems = 1;
        }
      }
      return route.fulfill({
        json: { item: board.items[0], notifiedVoters: 2 },
      });
    }
    return route.continue();
  });

  await page.goto("/admin/roadmap");
  await expect(page.getByRole("heading", { name: "Roadmap" })).toBeVisible();
  await expect(
    page.getByText("SAML group sync", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("£47/mo", { exact: true })).toBeVisible();
  await expect(page.getByText("2 paying orgs")).toBeVisible();

  // Change status via quick select to Shipped.
  await page
    .getByRole("combobox", { name: "Change status for SAML group sync" })
    .click();
  await page.getByRole("option", { name: "Shipped" }).click();
  await expect.poll(() => patches).toEqual([{ status: "shipped" }]);
  await expect(page.getByText(/notified 2 voters/i)).toBeVisible();

  // Verify read-only viewer sees MRR board but write buttons are disabled.
  await stubSession(page, "viewer");
  await page.goto("/admin/roadmap");
  await expect(
    page.getByText("SAML group sync", { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "New item" })).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Edit SAML group sync" }),
  ).toBeDisabled();
});
