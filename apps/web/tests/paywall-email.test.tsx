/*
 * "Free with your email" on a paywall (PRD 94, part B), in the browser:
 * only an address the audience took in counts as a signup; what the page
 * says after depends on what the server did (sent a confirmation, or a
 * link that opens this device for an address confirmed before); signed
 * in, it promises an email only when one will come. And a sealed lock's
 * notes ask for the page again when early access ends within a day. The
 * API and the session are stubbed.
 */
import type { PaywallEmail } from "@repo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  PaywallEmailForm,
  type PaywallOpened,
  paywallOpenedEvent,
} from "../src/features/site/paywall/email";
import { LockNotes } from "../src/features/site/paywall/notes";
import { analytics } from "../src/lib/analytics";
import { post } from "../src/lib/api";

vi.mock("../src/lib/api", async (original) => ({
  ...(await original<typeof import("../src/lib/api")>()),
  post: vi.fn(),
}));
let signedIn: { email: string; emailVerified: boolean } | null = null;
vi.mock("../src/features/auth/queries", () => ({
  sessionOptions: {
    queryKey: ["test-session"],
    queryFn: async () =>
      signedIn
        ? { session: { id: "s" }, user: { id: "u", ...signedIn } }
        : null,
  },
}));
const send = vi.mocked(post);

const lock = {
  rule: { email: true as const },
  paywall: "pw_email",
  lock: "page" as const,
  pageTitle: "Guide",
  path: "/guide",
};

function draw() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <PaywallEmailForm lock={lock} preview={false} label="Read on free" />
    </QueryClientProvider>,
  );
}

/** Gives an address as a person would, and returns what the page said. */
async function give(answer: PaywallEmail) {
  send.mockResolvedValueOnce(answer);
  const said: string[] = [];
  const listener = (event: Event) =>
    said.push((event as CustomEvent<PaywallOpened>).detail.text);
  window.addEventListener(paywallOpenedEvent, listener);
  draw();
  const user = userEvent.setup();
  const field = screen.queryByRole("textbox", { name: "Your email" });
  if (field) await user.type(field, "reader@example.com");
  await user.click(screen.getByRole("checkbox"));
  await user.click(screen.getByRole("button", { name: "Read on free" }));
  await waitFor(() => expect(said).toHaveLength(1));
  window.removeEventListener(paywallOpenedEvent, listener);
  return said[0];
}

beforeEach(() => {
  signedIn = null;
  send.mockReset();
  // A paywall's click says which screen it was on.
  vi.stubGlobal("matchMedia", (media: string) => ({
    matches: false,
    media,
    addEventListener() {},
    removeEventListener() {},
  }));
});

describe("Free with your email", () => {
  it("counts a signup only when the address joined", async () => {
    const track = vi.spyOn(analytics, "track");
    expect(
      await give({
        state: "open",
        confirmed: false,
        result: "sent",
        joined: true,
      }),
    ).toBe("You're in. Confirm your email from your inbox to keep it open.");
    expect(track).toHaveBeenCalledWith("subscribed", { source: "paywall" });
  });

  it("says a link is on its way for an address confirmed before, and counts no signup", async () => {
    const track = vi.spyOn(analytics, "track");
    expect(
      await give({
        state: "open",
        confirmed: false,
        result: "already",
        joined: false,
      }),
    ).toBe("You're in. We've sent a link to open this device for good.");
    expect(track).not.toHaveBeenCalledWith("subscribed", expect.anything());
    // Its click on the paywall still counts.
    expect(track).toHaveBeenCalledWith(
      "paywall_clicked",
      expect.objectContaining({ target: "email" }),
    );
  });

  it("counts nothing for a sender the server took for a bot", async () => {
    const track = vi.spyOn(analytics, "track");
    await give({
      state: "open",
      confirmed: false,
      result: "sent",
      joined: false,
    });
    expect(track).not.toHaveBeenCalledWith("subscribed", expect.anything());
  });

  it("promises no email to a verified account, and opens at once when it's confirmed", async () => {
    signedIn = { email: "ada@example.com", emailVerified: true };
    draw();
    expect(await screen.findByText("With ada@example.com.")).toBeVisible();
    expect(screen.queryByText(/send a link/)).toBeNull();
    send.mockResolvedValueOnce({
      state: "open",
      confirmed: true,
      result: "already",
      joined: false,
    });
    const said: string[] = [];
    window.addEventListener(paywallOpenedEvent, (event) =>
      said.push((event as CustomEvent<PaywallOpened>).detail.text),
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Read on free" }));
    await waitFor(() => expect(said).toEqual(["You're in. Enjoy the rest."]));
    expect(send.mock.calls[0]?.[2]).not.toHaveProperty("email");
  });

  it("tells an account that hasn't verified its address what comes first", async () => {
    signedIn = { email: "ada@example.com", emailVerified: false };
    draw();
    expect(
      await screen.findByText(
        "With ada@example.com. We'll ask you to confirm it first.",
      ),
    ).toBeVisible();
  });
});

describe("a sealed lock's early access", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("asks for the page again just after it opens, when that's within a day", async () => {
    vi.useFakeTimers();
    const reopen = vi.fn(async () => undefined);
    const opensAt = new Date(Date.now() + 60_000).toISOString();
    render(<LockNotes opensAt={opensAt} zone="UTC" reopen={reopen} />);
    expect(screen.getByText(/^Members first\./)).toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(59_000);
    });
    expect(reopen).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(3_000);
    });
    expect(reopen).toHaveBeenCalledTimes(1);
    // Once more, in case the clocks were apart.
    await act(async () => {
      vi.advanceTimersByTime(30_000);
    });
    expect(reopen).toHaveBeenCalledTimes(2);
  });

  it("leaves a date more than a day away to the next visit", async () => {
    vi.useFakeTimers();
    const reopen = vi.fn(async () => undefined);
    const opensAt = new Date(Date.now() + 2 * 86_400_000).toISOString();
    const { unmount } = render(
      <LockNotes opensAt={opensAt} zone="UTC" reopen={reopen} />,
    );
    await act(async () => {
      vi.advanceTimersByTime(2 * 86_400_000 + 60_000);
    });
    expect(reopen).not.toHaveBeenCalled();
    unmount();
  });
});
