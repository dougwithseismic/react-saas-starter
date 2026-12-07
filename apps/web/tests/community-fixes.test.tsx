import {
  type AdminCommunity,
  type EventRoom,
  type EventRoomMessage,
  spaceTypeHints,
} from "@repo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { JoiningCard } from "../src/features/community/admin/join";
import { unpinned } from "../src/features/community/room";

const saveSettings = vi.hoisted(() => vi.fn());
vi.mock("../src/features/community/queries", async (original) => ({
  ...(await original<typeof import("../src/features/community/queries")>()),
  adminCommunity: { saveSettings },
}));

describe("a space's kind, as Admin → Community describes it", () => {
  it("says what a chat space is, not what a discussion is", () => {
    expect(spaceTypeHints.chat).not.toBe(spaceTypeHints.discussion);
    expect(spaceTypeHints.chat).toMatch(/one running conversation/);
    expect(spaceTypeHints.chat).toMatch(/thread/);
  });
});

describe("the joining questions", () => {
  const data = {
    settings: { join: { on: true, questions: [] }, path: "/community" },
    reports: { joins: 0 },
  } as unknown as AdminCommunity;
  const show = () =>
    render(
      <QueryClientProvider client={new QueryClient()}>
        <JoiningCard data={data} readOnly={false} />
      </QueryClientProvider>,
    );

  it("doesn't complain about a question that was just added", async () => {
    const user = userEvent.setup();
    show();
    await user.click(screen.getByRole("button", { name: "Add a question" }));
    expect(screen.getByLabelText("Question 1")).toHaveValue("");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
  });

  it("says what's missing once Save is pressed, and doesn't save", async () => {
    const user = userEvent.setup();
    show();
    await user.click(screen.getByRole("button", { name: "Add a question" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Question 1: Write the question",
    );
    expect(saveSettings).not.toHaveBeenCalled();
    // Written, it's fine again.
    await user.type(screen.getByLabelText("Question 1"), "What do you sell?");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("waits again for the next question once the first is put right", async () => {
    const user = userEvent.setup();
    show();
    await user.click(screen.getByRole("button", { name: "Add a question" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Question 1: Write the question",
    );
    await user.type(screen.getByLabelText("Question 1"), "What do you sell?");
    await user.click(screen.getByRole("button", { name: "Add a question" }));
    expect(screen.getByLabelText("Question 2")).toHaveValue("");
    expect(screen.queryByRole("alert")).toBeNull();
    // Saved blank, it says so.
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Question 2: Write the question",
    );
    expect(saveSettings).not.toHaveBeenCalled();
  });
});

describe("the live room's pinned message", () => {
  const message = (id: string, pinned = false): EventRoomMessage => ({
    id,
    kind: "chat",
    author: { id: "u", name: "Ana", image: null, role: "member", host: false },
    body: id,
    createdAt: "2026-12-07T12:00:00.000Z",
    pinned,
    hidden: false,
    answered: false,
    votes: 0,
    voted: false,
    can: { vote: false, delete: false, moderate: false },
  });
  const welcome = message("welcome", true);
  const chat = [welcome, message("hello"), message("soon")];
  const room = (pinned: EventRoomMessage | null) =>
    ({ pinned, chat, questions: [] }) as unknown as EventRoom;

  it("shows above the list, so the list leaves it out", () => {
    expect(unpinned(room(welcome), chat).map((each) => each.id)).toEqual([
      "hello",
      "soon",
    ]);
  });

  it("leaves the list whole when nothing's pinned", () => {
    expect(unpinned(room(null), chat)).toBe(chat);
  });
});
