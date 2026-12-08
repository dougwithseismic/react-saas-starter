/*
 * Your agent answers support (PRD 142), on screen: the draft waiting above
 * the composer (Send, Edit and Send, Discard, nothing at all when none
 * waits or it can't be read), the agent's mark on its replies, the
 * settings card's mode and name, and the chat's "Talk to a person".
 */
import type {
  SupportConversation,
  SupportDraftState,
  SupportMe,
  SupportMessage,
  SupportWidget,
} from "@repo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentSettings } from "../src/features/admin/support/agent-settings";
import { DraftStrip } from "../src/features/admin/support/draft-strip";
import { MessageList } from "../src/features/admin/support/messages";
import { AskForPerson } from "../src/features/support/person";
import { supportMeKey } from "../src/features/support/queries";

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

type Call = { method: string; path: string; body: unknown };
let calls: Call[] = [];
let routes: Record<string, (body: unknown) => Response> = {};

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
const missing = () => json({ error: { message: "Not here" } }, 404);

beforeEach(() => {
  calls = [];
  routes = {};
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ method, path, body });
      return (routes[`${method} ${path}`] ?? missing)(body);
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
});

function withClient(children: ReactNode, client = new QueryClient()) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const at = new Date(Date.now() - 2 * 60_000).toISOString();
const draftState = (
  overrides: Partial<NonNullable<SupportDraftState["draft"]>> = {},
): SupportDraftState => ({
  draft: {
    id: "d1",
    conversationId: "c1",
    body: "Yes: open Billing and pick Yearly.",
    resolve: false,
    createdAt: at,
    ...overrides,
  },
  agentName: "Ada",
  handedOver: false,
});
const draftPath = "/api/admin/support/conversations/c1/draft";

const conversation = (messages: SupportMessage[]): SupportConversation => ({
  conversation: {
    id: "c1",
    status: "waiting",
    subject: "Can I pay yearly?",
    customer: {
      contactId: "k1",
      name: "Nia Okafor",
      email: "nia@example.com",
      userId: null,
      blocked: false,
    },
    assignee: null,
    surface: "app",
    startedPath: null,
    preview: "Yes",
    previewKind: "team",
    unread: false,
    lastMessageAt: at,
    createdAt: at,
    snoozedUntil: null,
  },
  messages,
  customerReadAt: null,
  rating: null,
  panel: {
    customer: {
      contactId: "k1",
      name: "Nia Okafor",
      email: "nia@example.com",
      userId: null,
      blocked: false,
    },
    account: null,
    others: [],
  },
});

const strip = (props: Partial<Parameters<typeof DraftStrip>[0]> = {}) => (
  <DraftStrip conversationId="c1" customer="Nia" readOnly={false} {...props} />
);

const widget: SupportWidget = {
  siteChat: true,
  appChat: true,
  greeting: "",
  replyTime: "hours",
  hours: null,
  pages: { mode: "all", paths: [] },
  teamFaces: false,
  suggestions: false,
  team: [],
};

describe("the agent's draft above the composer", () => {
  it("shows what the agent drafted and that the customer has seen nothing", async () => {
    routes[`GET ${draftPath}`] = () => json(draftState({ resolve: true }));
    render(withClient(strip()));
    const region = await screen.findByRole("region", {
      name: "Ada drafted a reply that resolves it",
    });
    expect(region).toHaveTextContent("Yes: open Billing and pick Yearly.");
    expect(region).toHaveTextContent("Nia sees nothing until you send it.");
    expect(
      within(region).getByRole("button", { name: "Send and resolve" }),
    ).toBeEnabled();
  });

  it("sends it as it is, and goes", async () => {
    const onSent = vi.fn();
    routes[`GET ${draftPath}`] = () => json(draftState());
    routes["POST /api/admin/support/drafts/d1/send"] = () =>
      json(conversation([]));
    render(withClient(strip({ onSent })));
    await userEvent.click(await screen.findByRole("button", { name: "Send" }));
    await waitFor(() => expect(screen.queryByRole("region")).toBeNull());
    expect(calls.at(-1)).toMatchObject({
      method: "POST",
      path: "/api/admin/support/drafts/d1/send",
      body: {},
    });
    expect(onSent).toHaveBeenCalled();
  });

  it("sends the admin's edit", async () => {
    routes[`GET ${draftPath}`] = () => json(draftState());
    routes["POST /api/admin/support/drafts/d1/send"] = () =>
      json(conversation([]));
    render(withClient(strip()));
    await userEvent.click(await screen.findByRole("button", { name: "Edit" }));
    const box = screen.getByRole("textbox", { name: "Edit the reply to Nia" });
    expect(box).toHaveValue("Yes: open Billing and pick Yearly.");
    await userEvent.type(box, " It starts at renewal.");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() =>
      expect(calls.at(-1)?.body).toEqual({
        body: "Yes: open Billing and pick Yearly. It starts at renewal.",
      }),
    );
  });

  it("discards it", async () => {
    routes[`GET ${draftPath}`] = () => json(draftState());
    routes["DELETE /api/admin/support/drafts/d1"] = () =>
      new Response(null, { status: 204 });
    render(withClient(strip()));
    await userEvent.click(
      await screen.findByRole("button", { name: "Discard" }),
    );
    await waitFor(() => expect(screen.queryByRole("region")).toBeNull());
    expect(calls.map((call) => call.method)).toContain("DELETE");
  });

  it("reads again when someone else got there first", async () => {
    let gone = false;
    routes[`GET ${draftPath}`] = () =>
      json(gone ? { ...draftState(), draft: null } : draftState());
    routes["POST /api/admin/support/drafts/d1/send"] = () => {
      gone = true;
      return json(
        { error: { message: "That draft isn't waiting any more" } },
        404,
      );
    };
    render(withClient(strip()));
    await userEvent.click(await screen.findByRole("button", { name: "Send" }));
    await waitFor(() => expect(screen.queryByRole("region")).toBeNull());
  });

  it("says so when the agent writes a newer draft during an edit", async () => {
    let newer = false;
    routes[`GET ${draftPath}`] = () =>
      json(newer ? draftState({ id: "d2", body: "Newer." }) : draftState());
    const client = new QueryClient();
    render(withClient(strip(), client));
    await userEvent.click(await screen.findByRole("button", { name: "Edit" }));
    const box = screen.getByRole("textbox", { name: "Edit the reply to Nia" });
    await userEvent.type(box, " Thanks.");
    newer = true;
    await client.invalidateQueries();
    expect(
      await screen.findByText(/Ada wrote a newer draft while you were editing/),
    ).toBeInTheDocument();
    // The edit stays, and can't go out in the newer one's place.
    expect(box).toHaveValue("Yes: open Billing and pick Yearly. Thanks.");
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByText("Newer.")).toBeInTheDocument();
    expect(calls.some((call) => call.method === "POST")).toBe(false);
  });

  it("goes when a person has the conversation now", async () => {
    let taken = false;
    routes[`GET ${draftPath}`] = () =>
      json(taken ? { ...draftState(), draft: null } : draftState());
    routes["POST /api/admin/support/drafts/d1/send"] = () => {
      taken = true;
      return json(
        {
          error: {
            message:
              "Someone on the team has this conversation, so the agent leaves it to them",
          },
        },
        409,
      );
    };
    render(withClient(strip()));
    await userEvent.click(await screen.findByRole("button", { name: "Send" }));
    await waitFor(() => expect(screen.queryByRole("region")).toBeNull());
  });

  it("shows nothing when no draft waits, or it can't be read", async () => {
    routes[`GET ${draftPath}`] = () => json({ ...draftState(), draft: null });
    const { unmount } = render(withClient(strip()));
    await waitFor(() => expect(calls.length).toBe(1));
    expect(screen.queryByRole("region")).toBeNull();
    unmount();
    routes = {};
    render(withClient(strip()));
    await waitFor(() => expect(calls.length).toBe(2));
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("can't be sent from the read-only demo", async () => {
    routes[`GET ${draftPath}`] = () => json(draftState());
    render(withClient(strip({ readOnly: true })));
    const region = await screen.findByRole("region");
    for (const name of ["Discard", "Edit", "Send"])
      expect(within(region).getByRole("button", { name })).toBeDisabled();
  });
});

describe("the agent's replies in the conversation", () => {
  it("are marked as the agent's", () => {
    render(
      <MessageList
        messages={[
          {
            id: "m1",
            kind: "team",
            body: "Yes: open Billing.",
            event: null,
            author: { id: "agent", name: "Ada", image: null },
            attachments: [],
            createdAt: at,
            byAgent: true,
          },
        ]}
        customer="Nia"
        customerReadAt={null}
      />,
    );
    expect(screen.getByText(/Ada \(agent\)/)).toBeInTheDocument();
  });
});

describe("Support → Settings → Agent", () => {
  it("saves the mode as it's picked, and the name", async () => {
    let saved = { mode: "off", name: "Assistant" };
    routes["GET /api/admin/support/agent"] = () => json(saved);
    routes["PUT /api/admin/support/agent"] = (body) => {
      saved = body as typeof saved;
      return json(saved);
    };
    render(withClient(<AgentSettings readOnly={false} />));
    const off = await screen.findByRole("radio", { name: "Off" });
    expect(off).toHaveAttribute("data-state", "on");
    expect(
      screen.getByText(
        /can read conversations and search your help.*Drafts waiting for your Send are dropped/,
      ),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("radio", { name: "Approval" }));
    await waitFor(() =>
      expect(saved).toEqual({ mode: "approval", name: "Assistant" }),
    );
    expect(
      await screen.findByText(/wait above the composer/),
    ).toBeInTheDocument();
    const name = screen.getByRole("textbox", { name: "Name" });
    await userEvent.clear(name);
    await userEvent.type(name, "Ada, the assistant");
    await userEvent.click(screen.getByRole("button", { name: "Save name" }));
    await waitFor(() =>
      expect(saved).toEqual({ mode: "approval", name: "Ada, the assistant" }),
    );
    // The prompt to paste names the agent and its tools.
    await waitFor(() =>
      expect(
        screen.getAllByText(/as "Ada, the assistant"/).length,
      ).toBeGreaterThan(0),
    );
    expect(
      screen.getAllByText(/list_support_conversations/).length,
    ).toBeGreaterThan(0);
  });

  it("is read-only in the demo", async () => {
    routes["GET /api/admin/support/agent"] = () =>
      json({ mode: "on", name: "Ada" });
    render(withClient(<AgentSettings readOnly />));
    expect(await screen.findByRole("radio", { name: "On" })).toBeDisabled();
    expect(screen.getByRole("textbox", { name: "Name" })).toBeDisabled();
  });
});

describe("Talk to a person, in the chat", () => {
  it("hands the conversation to the team", async () => {
    const client = new QueryClient();
    const handed: SupportMe = {
      widget,
      contact: null,
      thread: {
        id: "c1",
        status: "open",
        messages: [],
        unread: 0,
        createdAt: at,
        agentAnswering: false,
        teamReadAt: null,
        rating: null,
      },
    };
    routes["POST /api/support/person"] = () => json(handed);
    render(withClient(<AskForPerson userId={null} />, client));
    expect(screen.getByText("An assistant is answering.")).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Talk to a person" }),
    );
    await waitFor(() =>
      expect(client.getQueryData(supportMeKey(null))).toEqual(handed),
    );
  });

  it("shows while the agent answers, and not once a person has it", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: false,
      media: query,
      addEventListener() {},
      removeEventListener() {},
    }));
    const { default: Panel } = await import("../src/features/support/panel");
    const withThread = (
      overrides: Partial<NonNullable<SupportMe["thread"]>>,
    ): SupportMe => ({
      widget,
      contact: { email: null, name: null, signedIn: true },
      thread: {
        id: "c1",
        status: "waiting",
        messages: [],
        unread: 0,
        createdAt: at,
        teamReadAt: null,
        rating: null,
        ...overrides,
      },
    });
    const panel = (me: SupportMe) =>
      withClient(
        <Panel
          id="support"
          surface="app"
          userId="u1"
          me={me}
          loading={false}
          failed={false}
          onRetry={() => {}}
          open
          onClose={() => {}}
        />,
      );
    const { rerender } = render(panel(withThread({ agentAnswering: true })));
    expect(
      screen.getByRole("button", { name: "Talk to a person" }),
    ).toBeInTheDocument();
    rerender(panel(withThread({ agentAnswering: false })));
    expect(
      screen.queryByRole("button", { name: "Talk to a person" }),
    ).toBeNull();
    rerender(panel(withThread({ agentAnswering: true, status: "resolved" })));
    expect(
      screen.queryByRole("button", { name: "Talk to a person" }),
    ).toBeNull();
  });

  it("says when it didn't work", async () => {
    routes["POST /api/support/person"] = () =>
      json({ error: { message: "Too many requests" } }, 429);
    render(withClient(<AskForPerson userId={null} />));
    await userEvent.click(
      screen.getByRole("button", { name: "Talk to a person" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Too many requests",
    );
  });
});
