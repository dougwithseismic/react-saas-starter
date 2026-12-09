import {
  type DataExport,
  type DataExportState,
  siteExportPaths,
  siteZipPath,
} from "@repo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readOnlyExportHint } from "../src/features/admin/export-link";
import {
  SiteExportCards,
  siteExportStatus,
} from "../src/features/admin/site-export";

// Admin → Site settings → Export (PRD 134, part B): the Everything card
// asks for the site's zip and shows it queued, building, ready to download
// until it expires, or failed; the four lists download one at a time; and
// the read-only demo gets neither, with the reason, and nothing is read.

// Who's signed in: an admin, or the read-only demo.
const signedIn = vi.hoisted(() => ({ role: "admin" }));

vi.mock("../src/features/auth/queries", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../src/features/auth/queries")>();
  const { queryOptions } = await import("@tanstack/react-query");
  return {
    ...actual,
    sessionOptions: queryOptions({
      queryKey: ["auth", "session"],
      queryFn: async () => ({
        user: { id: "user_ana", name: "Ana", role: signedIn.role },
      }),
      staleTime: Number.POSITIVE_INFINITY,
    }),
  };
});

const exportOf = (overrides: Partial<DataExport>): DataExport => ({
  id: "export_1",
  status: "pending",
  createdAt: new Date().toISOString(),
  expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
  readyAt: null,
  bytes: null,
  fileName: null,
  error: null,
  downloadUrl: null,
  ...overrides,
});

let state: DataExportState;
let calls: string[] = [];

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

async function answer(input: RequestInfo | URL, init?: RequestInit) {
  const url = new URL(String(input), "http://localhost");
  if (url.pathname !== siteZipPath)
    return json({ error: { message: "Not found" } }, 404);
  const method = init?.method ?? "GET";
  calls.push(method);
  if (method === "POST")
    state = {
      ...state,
      export: exportOf({ status: "pending", requestedBy: "Ana" }),
      remaining: state.remaining - 1,
    };
  return json(state, method === "POST" ? 202 : 200);
}

beforeEach(() => {
  signedIn.role = "admin";
  state = { export: null, remaining: 3, emails: true };
  calls = [];
  vi.stubGlobal("fetch", vi.fn(answer));
});

function renderCards() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <SiteExportCards />
    </QueryClientProvider>,
  );
  return screen.findByRole("region", { name: "Everything" });
}

describe("Site settings → Export", () => {
  it("asks for everything and shows it queued", async () => {
    const card = await renderCards();
    expect(
      within(card).getByText(/^One zip of the whole business/),
    ).toBeVisible();
    await userEvent.click(
      await within(card).findByRole("button", { name: "Export everything" }),
    );
    // Only whoever asked gets the email, and every admin sees the card.
    expect(
      await within(card).findByText(
        "Queued by Ana. They'll get an email when it's ready, or it shows here in a minute.",
      ),
    ).toBeVisible();
    expect(
      within(card).getByRole("button", { name: "Ask for a new one" }),
    ).toBeDisabled();
    expect(calls).toContain("POST");
  });

  it("shows one being built, whichever admin asked", async () => {
    state.export = exportOf({ status: "building", requestedBy: "Bea" });
    const card = await renderCards();
    expect(
      await within(card).findByText(
        "Building the zip Bea asked for. They'll get an email when it's ready, or it shows here in a minute.",
      ),
    ).toBeVisible();
    expect(
      within(card).getByRole("button", { name: "Ask for a new one" }),
    ).toBeDisabled();
  });

  it("promises no email it can't say who gets", async () => {
    expect(
      siteExportStatus({
        export: exportOf({ status: "pending", requestedBy: null }),
        remaining: 2,
        emails: true,
      }),
    ).toBe("Queued. It shows here in a minute.");
    expect(
      siteExportStatus({
        export: exportOf({ status: "building" }),
        remaining: 2,
        emails: true,
      }),
    ).toBe("Building the zip. It shows here in a minute.");
    // Without email set up, nobody gets one.
    expect(
      siteExportStatus({
        export: exportOf({ status: "building", requestedBy: "Bea" }),
        remaining: 2,
        emails: false,
      }),
    ).toBe("Building the zip Bea asked for. It shows here in a minute.");
    // Ready and failed read as every export's do.
    expect(
      siteExportStatus({
        export: exportOf({ status: "failed", error: "No." }),
        remaining: 2,
        emails: true,
      }),
    ).toBe("No.");
  });

  it("offers a ready zip until it expires", async () => {
    state.export = exportOf({
      status: "ready",
      readyAt: new Date().toISOString(),
      bytes: 5120,
      fileName: "site-export-2026-12-09.zip",
      downloadUrl: "/api/data-exports/export_1/download",
    });
    const card = await renderCards();
    const download = await within(card).findByRole("link", {
      name: "Download (5 KB)",
    });
    expect(download).toHaveAttribute(
      "href",
      "/api/data-exports/export_1/download",
    );
    expect(download).toHaveAttribute("download", "site-export-2026-12-09.zip");
    expect(
      within(card).getByText(
        /^Ready just now\. Download it by .+, when it's deleted\.$/,
      ),
    ).toBeVisible();
    expect(
      within(card).getByRole("button", { name: "Ask for a new one" }),
    ).toBeEnabled();
  });

  it("says why one failed, and lets an admin ask again", async () => {
    state.export = exportOf({
      status: "failed",
      error: "The export couldn't be built. Try again.",
    });
    const card = await renderCards();
    expect(
      await within(card).findByText("The export couldn't be built. Try again."),
    ).toBeVisible();
    expect(
      within(card).getByRole("button", { name: "Ask for a new one" }),
    ).toBeEnabled();
  });

  it("stops at the site's three a day", async () => {
    state = {
      export: exportOf({ status: "failed", error: "No." }),
      remaining: 0,
      emails: true,
    };
    const card = await renderCards();
    expect(
      await within(card).findByText(
        "That's 3 today. You can ask again tomorrow.",
      ),
    ).toBeVisible();
    expect(
      within(card).getByRole("button", { name: "Ask for a new one" }),
    ).toBeDisabled();
  });

  it("downloads the four lists one at a time", async () => {
    await renderCards();
    const lists = screen.getByText("One list at a time").closest("section");
    if (!lists) throw new Error("No lists card");
    for (const [name, kind] of [
      ["Orders", "orders"],
      ["Customers", "customers"],
      ["Students", "students"],
      ["Community members", "members"],
    ] as const)
      expect(within(lists).getByRole("link", { name })).toHaveAttribute(
        "href",
        siteExportPaths[kind],
      );
  });

  it("gives the read-only demo nothing, and says why", async () => {
    signedIn.role = "viewer";
    const card = await renderCards();
    expect(await within(card).findByText(readOnlyExportHint)).toBeVisible();
    expect(
      within(card).getByRole("button", { name: "Export everything" }),
    ).toBeDisabled();
    const lists = screen.getByText("One list at a time").closest("section");
    if (!lists) throw new Error("No lists card");
    expect(within(lists).queryAllByRole("link")).toEqual([]);
    expect(
      within(lists).getByRole("button", { name: "Orders" }),
    ).toBeDisabled();
    expect(calls).toEqual([]);
  });
});
