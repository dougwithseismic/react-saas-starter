/*
 * The CSV exports for the read-only demo account (PRD 114): the server
 * refuses an export of people, so the screen offers no download, only a
 * disabled button that says why; an export of content or counts downloads.
 * Admins get the download link as before. The session is stubbed.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ExportLink,
  readOnlyExportHint,
} from "../src/features/admin/export-link";

let role: string | null = null;
vi.mock("../src/features/auth/queries", () => ({
  sessionOptions: {
    queryKey: ["test-session"],
    queryFn: async () => ({ session: { id: "s" }, user: { id: "u", role } }),
  },
}));

function draw(
  props: { className?: string; hint?: string; href?: string } = {},
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ExportLink href="/api/admin/audience/subscribers/export" {...props}>
        Export CSV
      </ExportLink>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  role = null;
});

describe("ExportLink", () => {
  it("is a download link for an admin", async () => {
    role = "admin";
    draw();
    const link = await screen.findByRole("link", { name: "Export CSV" });
    expect(link).toHaveAttribute(
      "href",
      "/api/admin/audience/subscribers/export",
    );
    expect(link).toHaveAttribute("download");
    expect(screen.queryByText(readOnlyExportHint)).toBeNull();
  });

  it("shows an admin's hint without a provider around it", async () => {
    role = "admin";
    draw({ hint: "Download these as CSV" });
    const link = await screen.findByRole("link", { name: "Export CSV" });
    await userEvent.setup().tab();
    expect(link).toHaveFocus();
    expect(
      await screen.findByRole("tooltip", { name: "Download these as CSV" }),
    ).toBeInTheDocument();
  });

  it("is a disabled button that says why for the read-only demo", async () => {
    role = "viewer";
    draw();
    const button = await screen.findByRole("button", { name: /Export CSV/ });
    expect(button).toBeDisabled();
    expect(screen.queryByRole("link")).toBeNull();
    // A screen reader hears why; hovering or focusing shows it too.
    expect(screen.getByText(readOnlyExportHint)).toHaveClass("sr-only");
    const user = userEvent.setup();
    await user.tab();
    expect(button.parentElement).toHaveFocus();
    expect(
      await screen.findByRole("tooltip", { name: readOnlyExportHint }),
    ).toBeInTheDocument();
  });

  it("downloads an export with no one in it for the read-only demo", async () => {
    role = "viewer";
    const href = "/api/admin/overlays/page_1/results/export?days=30";
    draw({ href });
    const link = await screen.findByRole("link", { name: "Export CSV" });
    expect(link).toHaveAttribute("href", href);
    expect(link).toHaveAttribute("download");
    expect(screen.queryByText(readOnlyExportHint)).toBeNull();
  });

  it("keeps a screen's own button classes for the read-only demo", async () => {
    role = "viewer";
    draw({ className: "button secondary" });
    const button = await screen.findByRole("button", { name: /Export CSV/ });
    expect(button).toBeDisabled();
    expect(button).toHaveClass("button", "secondary");
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("keeps a screen's own classes on an admin's link", async () => {
    role = "admin";
    draw({ className: "button secondary" });
    const link = await screen.findByRole("link", { name: "Export CSV" });
    expect(link).toHaveClass("button", "secondary");
  });
});
