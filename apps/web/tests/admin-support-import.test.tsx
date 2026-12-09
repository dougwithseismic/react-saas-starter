import {
  type SupportImportInput,
  type SupportImportResult,
  supportImportLimits,
  supportImportTooLarge,
} from "@repo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  importLines,
  SupportImport,
} from "../src/features/admin/support/import";

// Admin → Support → Settings → Import (PRD 143, part B2): a file is
// checked the moment it's picked (a dry run that writes nothing), the
// check says what importing would add and which rows can't be used,
// Import sends the same file for real and says what was added. A file
// over the limit never leaves the browser; the read-only demo sees it
// disabled. Against a stubbed API; the counts are the server's.

vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  Link: ({
    children,
    to,
    search: _search,
    ...rest
  }: {
    children: ReactNode;
    to: string;
    search?: unknown;
  }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

const csv = [
  "conversation,time,from,customer_email,customer_name,teammate_email,words,status",
  "1001,2026-03-02T09:14:00Z,customer,nia@example.com,Nia,,Hi there,",
  "1001,2026-03-02T09:31:00Z,team,nia@example.com,,ana@example.com,Hello!,resolved",
].join("\n");

const result = (
  overrides: Partial<SupportImportResult> = {},
): SupportImportResult => ({
  dryRun: true,
  rows: 12,
  conversations: 3,
  messages: 9,
  contacts: { created: 1, matched: 2 },
  alreadyImported: 1,
  resolvedOneOpen: 1,
  leftOut: 1,
  badRows: 2,
  bad: [
    { line: 7, reason: "time" },
    { line: 9, reason: "teammate" },
  ],
  ...overrides,
});

let sent: SupportImportInput[] = [];
let check: SupportImportResult;
let imported: SupportImportResult;
let refuse: { status: number; message: string } | null = null;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

async function answer(input: RequestInfo | URL, init?: RequestInit) {
  const url = new URL(String(input), "http://localhost");
  if (url.pathname !== "/api/admin/support/import" || init?.method !== "POST")
    return json({ error: { message: "Not found" } }, 404);
  const body = JSON.parse(String(init.body)) as SupportImportInput;
  sent.push(body);
  if (refuse)
    return json(
      { error: { code: "INVALID_REQUEST", message: refuse.message } },
      refuse.status,
    );
  return json(body.dryRun ? check : imported);
}

beforeEach(() => {
  sent = [];
  check = result();
  imported = result({ dryRun: false });
  refuse = null;
  vi.stubGlobal("fetch", vi.fn(answer));
});

function renderImport(readOnly = false) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <SupportImport readOnly={readOnly} />
    </QueryClientProvider>,
  );
}

const fileOf = (text = csv, name = "past.csv") =>
  new File([text], name, { type: "text/csv" });

const picker = () => screen.getByLabelText("CSV file");

describe("Admin → Support → Settings → Import", () => {
  it("links the sample file and the file's shape", () => {
    renderImport();
    expect(screen.getByRole("heading", { name: "Import" })).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Download the sample file" }),
    ).toHaveAttribute("href", "/samples/support-import.csv");
    expect(
      screen.getByRole("link", { name: "read the file's shape" }),
    ).toHaveAttribute("href", "/docs/support-chat#import-past-conversations");
    expect(screen.getByText("Up to 5 MB and 20,000 rows.")).toBeInTheDocument();
  });

  it("checks a file the moment it's picked, then imports it", async () => {
    const user = userEvent.setup();
    renderImport();
    await user.upload(picker(), fileOf());

    const checked = await screen.findByTestId("support-import-check");
    expect(sent).toEqual([{ csv, dryRun: true }]);
    expect(
      screen.getByText(
        "12 rows read from past.csv. Nothing has been added yet.",
      ),
    ).toBeInTheDocument();
    expect(
      within(checked)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual([
      "3 conversations to add, with 9 messages",
      "2 customers found by email, 1 new",
      "1 already imported, skipped",
      "1 come in resolved: the customer already has an open conversation",
      "1 conversation left out for the rows below",
    ]);
    const bad = screen.getByRole("table", { name: "Rows that can't be used" });
    const rows = within(bad).getAllByRole("row").slice(1);
    expect(rows.map((row) => row.textContent)).toEqual([
      "7The time can't be read or is in the future: use ISO 8601 with an offset, like 2026-03-01T09:30:00Z",
      "9The teammate email isn't an admin's here: leave it empty to put it under your name",
    ]);

    await user.click(
      screen.getByRole("button", { name: "Import 3 conversations" }),
    );
    const done = await screen.findByTestId("support-import-done");
    expect(sent).toEqual([
      { csv, dryRun: true },
      { csv, dryRun: false },
    ]);
    expect(within(done).getAllByRole("listitem")[0]).toHaveTextContent(
      "Added 3 conversations, with 9 messages",
    );
    expect(within(done).getByText(/came in resolved/)).toBeInTheDocument();
    expect(screen.queryByTestId("support-import-check")).toBeNull();
    expect(
      screen.getByRole("link", { name: "See every conversation" }),
    ).toHaveAttribute("href", "/admin/support");
  });

  it("has nothing to import when every conversation is already here", async () => {
    check = result({
      conversations: 0,
      messages: 0,
      contacts: { created: 0, matched: 0 },
      alreadyImported: 4,
      resolvedOneOpen: 0,
      leftOut: 0,
      badRows: 0,
      bad: [],
    });
    const user = userEvent.setup();
    renderImport();
    await user.upload(picker(), fileOf());
    const checked = await screen.findByTestId("support-import-check");
    expect(
      within(checked)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["Nothing new to add", "4 already imported, skipped"]);
    expect(screen.queryByRole("table")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Nothing to import" }),
    ).toBeDisabled();
  });

  it("says why the server can't read a file", async () => {
    refuse = {
      status: 400,
      message:
        "That file isn't in the import's shape: it needs columns named conversation, time, from, customer_email and words",
    };
    const user = userEvent.setup();
    renderImport();
    await user.upload(picker(), fileOf("name,email\nNia,nia@example.com"));
    const title = await screen.findByText("That file can't be imported");
    const alert = title.closest("[data-slot=alert]");
    expect(alert).toHaveTextContent(/it needs columns named conversation/);
    expect(sent).toEqual([
      { csv: "name,email\nNia,nia@example.com", dryRun: true },
    ]);
    expect(screen.queryByRole("button", { name: /^Import/ })).toBeNull();
  });

  it("refuses a file over the limit without sending it", async () => {
    const user = userEvent.setup();
    renderImport();
    const big = fileOf("x", "huge.csv");
    Object.defineProperty(big, "size", {
      value: supportImportLimits.bytes + 1,
    });
    await user.upload(picker(), big);
    expect(await screen.findByText(supportImportTooLarge)).toBeInTheDocument();
    expect(sent).toEqual([]);
    expect(screen.queryByTestId("support-import-check")).toBeNull();
  });

  it("is there for the read-only demo, disabled", () => {
    renderImport(true);
    expect(picker()).toBeDisabled();
    expect(
      screen.getByText(
        "The demo can look around, but importing adds conversations, so it's off here.",
      ),
    ).toBeInTheDocument();
  });
});

describe("importLines", () => {
  it("says only what's there, in the past tense once imported", () => {
    expect(
      importLines(
        result({
          dryRun: false,
          conversations: 1,
          messages: 1,
          contacts: { created: 1, matched: 0 },
          alreadyImported: 0,
          resolvedOneOpen: 0,
          leftOut: 0,
          badRows: 0,
          bad: [],
        }),
      ),
    ).toEqual(["Added 1 conversation, with 1 message", "1 new customer"]);
    expect(
      importLines(
        result({
          dryRun: false,
          conversations: 0,
          messages: 0,
          contacts: { created: 0, matched: 0 },
          alreadyImported: 2,
          resolvedOneOpen: 0,
          leftOut: 1,
        }),
      ),
    ).toEqual([
      "Nothing new was added",
      "2 already imported, skipped",
      "1 conversation left out for rows that can't be used",
    ]);
  });
});
