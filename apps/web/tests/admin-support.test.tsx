import type {
  SupportListItem,
  SupportMessage,
  SupportSavedReply,
} from "@repo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { Composer } from "../src/features/admin/support/composer";
import { ConversationRow } from "../src/features/admin/support/inbox";
import {
  MessageList,
  seenMessageId,
} from "../src/features/admin/support/messages";
import { savedRepliesKey } from "../src/features/admin/support/team-queries";
import { clearTyping, markTyping } from "../src/features/admin/support/typing";

vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  Link: ({
    children,
    to,
    params,
    search: _search,
    ...rest
  }: {
    children: ReactNode;
    to: string;
    params?: { conversationId?: string };
    search?: unknown;
  }) => (
    <a
      href={to.replace("$conversationId", params?.conversationId ?? "")}
      {...rest}
    >
      {children}
    </a>
  ),
}));

const minutesAgo = (minutes: number) =>
  new Date(Date.now() - minutes * 60_000).toISOString();

const ben = { id: "user_ben", name: "Ben Ito", image: null };

const item = (overrides: Partial<SupportListItem> = {}): SupportListItem => ({
  id: "c_nia",
  status: "open",
  subject: "Can I move my plan to annual?",
  customer: {
    contactId: "contact_nia",
    name: "Nia Okafor",
    email: "nia@example.com",
    userId: "user_nia",
    blocked: false,
  },
  assignee: null,
  surface: "app",
  startedPath: "/account/billing",
  preview: "Also, is there a discount?",
  previewKind: "customer",
  unread: false,
  snoozedUntil: null,
  lastMessageAt: minutesAgo(2),
  createdAt: minutesAgo(30),
  ...overrides,
});

describe("a row in the support inbox", () => {
  it("shows who, what and the newest message, and marks it unread", () => {
    render(<ConversationRow item={item({ unread: true })} />);
    const row = screen.getByRole("link");
    expect(row).toHaveAttribute("href", "/admin/support/c_nia");
    expect(row).toHaveAttribute("data-unread", "true");
    expect(row).toHaveTextContent("Nia Okafor");
    expect(row).toHaveTextContent("Can I move my plan to annual?");
    expect(row).toHaveTextContent("Also, is there a discount?");
    expect(row).toHaveTextContent("2m");
    expect(within(row).getByText("App")).toBeInTheDocument();
    expect(within(row).getByText("Unread")).toHaveClass("sr-only");
    expect(row).not.toHaveTextContent("Assigned to");
  });

  it("names a visitor, the team's reply and who it's assigned to", () => {
    render(
      <ConversationRow
        item={item({
          customer: {
            contactId: "contact_visitor",
            name: null,
            email: null,
            userId: null,
            blocked: false,
          },
          surface: "site",
          preview: "Yes, we do: 5 to 7 working days.",
          previewKind: "team",
          assignee: ben,
        })}
      />,
    );
    const row = screen.getByRole("link");
    expect(row).not.toHaveAttribute("data-unread");
    expect(row).toHaveTextContent("Visitor");
    expect(
      within(row).getByText("Team: Yes, we do: 5 to 7 working days."),
    ).toBeInTheDocument();
    expect(within(row).getByText("Site")).toBeInTheDocument();
    expect(within(row).getByText("Assigned to Ben Ito")).toBeInTheDocument();
    expect(within(row).queryByText("Unread")).not.toBeInTheDocument();
  });

  it("falls back to the email, flags a note and a blocked customer", () => {
    render(
      <ConversationRow
        item={item({
          customer: {
            contactId: "contact_lee",
            name: null,
            email: "lee@example.com",
            userId: null,
            blocked: true,
          },
          preview: "Waiting on their bank.",
          previewKind: "note",
        })}
        selected
      />,
    );
    const row = screen.getByRole("link");
    expect(row).toHaveAttribute("aria-current", "page");
    expect(row).toHaveTextContent("lee@example.com");
    expect(within(row).getByText("Blocked")).toBeInTheDocument();
    expect(within(row).getByText("Note: Waiting on their bank.")).toHaveClass(
      "text-warning",
    );
  });
});

const message = (
  id: string,
  kind: SupportMessage["kind"],
  body: string,
  createdAt: string,
  author: SupportMessage["author"] = kind === "customer" ? null : ben,
): SupportMessage => ({
  id,
  kind,
  body,
  event: kind === "event" ? "resolved" : null,
  author: kind === "event" ? null : author,
  attachments: [],
  createdAt,
});

const thread = [
  message("m1", "customer", "Can I move my plan to annual?", minutesAgo(20)),
  message("m2", "team", "Hi Nia, yes you can.", minutesAgo(15)),
  message("m3", "note", "She asked last month too.", minutesAgo(14)),
  message("m4", "event", "Ben resolved this", minutesAgo(10)),
];

describe("the conversation's messages", () => {
  it("sets a note apart from a reply, and says only the team sees it", () => {
    render(
      <MessageList
        messages={thread}
        customer="Nia Okafor"
        customerReadAt={null}
      />,
    );
    const list = screen.getByRole("list", { name: "Messages, oldest first" });
    const items = within(list).getAllByRole("listitem");
    const note = items.find((li) => li.dataset.kind === "note");
    const reply = items.find((li) => li.dataset.kind === "team");
    const customer = items.find((li) => li.dataset.kind === "customer");
    const event = items.find((li) => li.dataset.kind === "event");
    if (!note || !reply || !customer || !event) throw new Error("missing");

    expect(note).toHaveTextContent("Note — only the team sees this");
    expect(note).toHaveTextContent("Note from Ben Ito:");
    expect(
      within(note).getByText("She asked last month too.").closest("div"),
    ).toHaveClass("bg-warning-dimmed");

    expect(reply).not.toHaveTextContent("only the team sees this");
    expect(
      within(reply).getByText("Hi Nia, yes you can.").closest("div"),
    ).toHaveClass("bg-tint");
    expect(reply).toHaveClass("flex-row-reverse");
    expect(customer).not.toHaveClass("flex-row-reverse");
    expect(customer).toHaveTextContent("Nia Okafor:");
    expect(event).toHaveTextContent("Ben resolved this");
  });

  it("shows Seen under the team's last reply once the customer has read it", () => {
    const { rerender } = render(
      <MessageList
        messages={thread}
        customer="Nia Okafor"
        customerReadAt={minutesAgo(12)}
      />,
    );
    const reply = screen
      .getAllByRole("listitem")
      .find((li) => li.dataset.kind === "team");
    expect(reply).toHaveTextContent("Seen");
    expect(screen.getAllByText(/Seen/)).toHaveLength(1);

    rerender(
      <MessageList
        messages={thread}
        customer="Nia Okafor"
        customerReadAt={minutesAgo(18)}
      />,
    );
    expect(screen.queryByText(/Seen/)).not.toBeInTheDocument();
  });

  it("finds the team's last reply, never a note, for Seen", () => {
    expect(seenMessageId(thread, minutesAgo(1))).toBe("m2");
    expect(seenMessageId(thread, null)).toBeNull();
    expect(seenMessageId(thread.slice(0, 1), minutesAgo(1))).toBeNull();
  });
});

function deferred() {
  let resolve: () => void = () => {};
  let reject: (error: unknown) => void = () => {};
  const promise = new Promise<void>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

const saved = (title: string, body: string): SupportSavedReply => ({
  id: `r_${title}`,
  title,
  body,
  updatedBy: ben,
  updatedAt: minutesAgo(60),
});
const savedReplies = [
  saved("Refunds", "{first_name}, refunds take 5 days."),
  saved("Annual plan", "Annual is 2 months free."),
  saved("Password reset", "Use Forgot password on the sign-in page."),
];

let drafts = 0;
const composer = (props: Partial<Parameters<typeof Composer>[0]> = {}) => {
  const onSend = vi.fn<Parameters<typeof Composer>[0]["onSend"]>();
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Number.POSITIVE_INFINITY } },
  });
  client.setQueryData(savedRepliesKey, { replies: savedReplies });
  render(
    <QueryClientProvider client={client}>
      <Composer
        draftKey={`c_test_${++drafts}`}
        customer="Nia Okafor"
        firstName="Nia Okafor"
        canResolve
        onSend={onSend}
        {...props}
      />
    </QueryClientProvider>,
  );
  return {
    onSend: (props.onSend as typeof onSend | undefined) ?? onSend,
    box: screen.getByLabelText("Reply to Nia Okafor"),
  };
};

describe("the composer", () => {
  it("keeps what was typed when a send fails, and says why", async () => {
    const user = userEvent.setup();
    const onSend = vi.fn().mockRejectedValue(new Error("The server is busy."));
    const { box } = composer({ onSend });
    await user.type(box, "Yes: 2 months free on annual.");
    await user.click(screen.getByRole("button", { name: "Send" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Not sent: The server is busy.",
    );
    expect(box).toHaveValue("Yes: 2 months free on annual.");
    expect(onSend).toHaveBeenCalledWith({
      body: "Yes: 2 months free on annual.",
      kind: "team",
    });
  });

  it("never wipes the box while sending, and keeps words typed meanwhile", async () => {
    const user = userEvent.setup();
    const sending = deferred();
    const onSend = vi.fn(() => sending.promise);
    const { box } = composer({ onSend });
    await user.type(box, "First line");
    await user.keyboard("{Control>}{Enter}{/Control}");

    expect(onSend).toHaveBeenCalledTimes(1);
    expect(box).toHaveValue("First line");
    expect(box).toBeEnabled();
    await user.type(box, " and more");
    expect(box).toHaveValue("First line and more");
    // The paperclip waits while it sends.
    expect(
      screen.getByRole("button", { name: "Attach a file" }),
    ).toBeDisabled();

    sending.resolve();
    await vi.waitFor(() =>
      expect(screen.getByRole("button", { name: "Send" })).toBeEnabled(),
    );
    expect(box).toHaveValue("First line and more");
    await vi.waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Attach a file" }),
      ).toBeEnabled(),
    );
  });

  it("clears the words once they've gone", async () => {
    const user = userEvent.setup();
    const onSend = vi.fn().mockResolvedValue(undefined);
    const { box } = composer({ onSend });
    await user.type(box, "Done.");
    await user.click(screen.getByRole("button", { name: "Reply and resolve" }));
    expect(onSend).toHaveBeenCalledWith({
      body: "Done.",
      kind: "team",
      resolve: true,
    });
    await vi.waitFor(() => expect(box).toHaveValue(""));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("adds a note for the team", async () => {
    const user = userEvent.setup();
    const onSend = vi.fn().mockResolvedValue(undefined);
    composer({ onSend });
    await user.click(screen.getByRole("radio", { name: "Note" }));
    expect(
      screen.queryByRole("button", { name: "Reply and resolve" }),
    ).not.toBeInTheDocument();
    await user.type(screen.getByLabelText("Note for the team"), "VIP.");
    await user.click(screen.getByRole("button", { name: "Add note" }));
    expect(onSend).toHaveBeenCalledWith({ body: "VIP.", kind: "note" });
  });

  it("lists saved replies after / and puts one in, the first name filled", async () => {
    const user = userEvent.setup();
    const { box } = composer();
    await user.type(box, "Thanks! /re");
    const list = screen.getByRole("listbox", { name: "Saved replies" });
    // Titles starting with what's typed come first.
    expect(
      within(list)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual([
      "/RefundsNia, refunds take 5 days.",
      "/Password resetUse Forgot password on the sign-in page.",
    ]);
    // The box points at the list and the option ↑↓ is on.
    const options = within(list).getAllByRole("option");
    expect(box).toHaveAttribute("aria-controls", list.id);
    expect(box).toHaveAttribute("aria-activedescendant", options[0]?.id);
    await user.keyboard("{ArrowDown}");
    expect(box).toHaveAttribute("aria-activedescendant", options[1]?.id);
    await user.keyboard("{ArrowUp}{Enter}");
    expect(box).toHaveValue("Thanks! Nia, refunds take 5 days.");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(box).not.toHaveAttribute("aria-activedescendant");
  });

  it("keeps a $ in the customer's name as it is", async () => {
    const user = userEvent.setup();
    const { box } = composer({ firstName: "$'Jo" });
    await user.type(box, "/ref");
    await user.keyboard("{Enter}");
    expect(box).toHaveValue("$'Jo, refunds take 5 days.");
  });

  it("lists nothing for a / inside a word, closes on Escape, and says there", async () => {
    const user = userEvent.setup();
    const { box } = composer({ firstName: null });
    await user.type(box, "and/or");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    await user.type(box, " /");
    expect(screen.getAllByRole("option")).toHaveLength(3);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    await user.type(box, " /ref");
    await user.click(screen.getByRole("option", { name: /Refunds/ }));
    expect(box).toHaveValue("and/or / there, refunds take 5 days.");
  });

  it("says why nothing can be sent in the read-only demo", () => {
    const { box } = composer({ disabled: "The read-only demo can't reply." });
    expect(screen.getByRole("status")).toHaveTextContent(
      "The read-only demo can't reply.",
    );
    expect(box).toBeDisabled();
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
  });
});

describe("the customer typing (part B1)", () => {
  it("shows Typing… in their row and goes when they stop", () => {
    vi.useFakeTimers();
    try {
      render(<ConversationRow item={item()} />);
      const row = screen.getByRole("link");
      expect(row).toHaveTextContent("Also, is there a discount?");
      act(() => markTyping("c_nia"));
      expect(within(row).getByText("Typing…")).toBeInTheDocument();
      expect(row).not.toHaveTextContent("Also, is there a discount?");
      // Another signal keeps it; six seconds after the last, it goes.
      act(() => {
        vi.advanceTimersByTime(4_000);
        markTyping("c_nia");
        vi.advanceTimersByTime(4_000);
      });
      expect(within(row).getByText("Typing…")).toBeInTheDocument();
      act(() => {
        vi.advanceTimersByTime(2_500);
      });
      expect(within(row).queryByText("Typing…")).toBeNull();
      expect(row).toHaveTextContent("Also, is there a discount?");
    } finally {
      vi.useRealTimers();
    }
  });

  it("goes at once when their message lands", () => {
    render(<ConversationRow item={item()} />);
    act(() => markTyping("c_nia"));
    expect(screen.getByText("Typing…")).toBeInTheDocument();
    act(() => clearTyping("c_nia"));
    expect(screen.queryByText("Typing…")).toBeNull();
  });

  it("shows Typing… after the last message in the conversation", () => {
    render(
      <MessageList
        messages={thread}
        customer="Nia Okafor"
        customerReadAt={null}
        typing
      />,
    );
    const items = screen.getAllByRole("listitem");
    const last = items.at(-1);
    expect(last).toHaveAttribute("data-kind", "typing");
    expect(
      within(last as HTMLElement).getByText("Nia Okafor is typing…"),
    ).toHaveClass("sr-only");
  });
});

describe("the composer's typing signal (part B1)", () => {
  it("tells the customer for a reply, never for a note", async () => {
    const user = userEvent.setup();
    const onTyping = vi.fn();
    const { box } = composer({ onTyping });
    await user.type(box, "Hi Nia");
    // Once for the burst: the rest wait their turn.
    expect(onTyping).toHaveBeenCalledTimes(1);

    onTyping.mockClear();
    await user.click(screen.getByRole("radio", { name: "Note" }));
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      vi.advanceTimersByTime(3_000);
      await user.type(screen.getByLabelText("Note for the team"), " VIP");
      expect(onTyping).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
