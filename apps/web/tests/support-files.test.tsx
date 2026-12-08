import type { SupportAttachment, SupportThread } from "@repo/contracts";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AttachButton,
  MessageFiles,
  PendingFileList,
} from "../src/features/support/attachments";
import { inTurn, usePendingFiles } from "../src/features/support/files";
import { useReplyNews } from "../src/features/support/news";
import { ReplySoundToggle } from "../src/features/support/reply-alerts";
import { useUiStore } from "../src/stores/ui-store";

// Files in support chat and the reply sound (PRD 140, part B2), on their
// own: what a message's files look like, picking and uploading files for
// the next message, and the sound for a team reply. The server's side is
// apps/server/tests/integration/support-files.test.ts.

const at = "2026-12-08T10:00:00.000Z";
let uploads: { method: string; path: string; search: string }[] = [];

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

async function answer(input: RequestInfo | URL, init?: RequestInit) {
  const url = new URL(String(input), "http://localhost");
  uploads.push({
    method: init?.method ?? "GET",
    path: url.pathname,
    search: url.search,
  });
  if (url.searchParams.get("name") === "broken.png")
    return json({ error: { message: "File storage is busy." } }, 503);
  return json({
    id: uploads.length.toString(16).padStart(32, "0"),
    kind: "image",
    name: url.searchParams.get("name"),
    size: 3,
    width: 10,
    height: 10,
  });
}

beforeEach(() => {
  uploads = [];
  vi.stubGlobal("fetch", vi.fn(answer));
  let made = 0;
  URL.createObjectURL = () => `blob:preview-${++made}`;
  URL.revokeObjectURL = () => {};
});
afterEach(() => {
  vi.unstubAllGlobals();
  useUiStore.setState({ supportSoundMuted: false });
});

describe("a message's files", () => {
  const image: SupportAttachment = {
    id: "a".repeat(32),
    kind: "image",
    name: "screen.png",
    size: 2048,
    width: 1200,
    height: 800,
    url: "/api/support/attachments/aaa",
    thumb: "/api/support/attachments/aaa?size=thumb",
  };
  const pdf: SupportAttachment = {
    id: "b".repeat(32),
    kind: "pdf",
    name: "invoice.pdf",
    size: 1_258_291,
    width: null,
    height: null,
    url: "/api/support/attachments/bbb",
    thumb: null,
  };

  it("shows an image that opens full size, and a PDF as a named card", () => {
    render(<MessageFiles files={[image, pdf]} />);
    const picture = screen.getByRole("img", { name: "screen.png" });
    expect(picture.getAttribute("src")).toBe(image.thumb);
    expect(picture.closest("a")?.getAttribute("href")).toBe(image.url);
    const card = screen.getByRole("link", { name: /invoice\.pdf/ });
    expect(card.getAttribute("href")).toBe(pdf.url);
    expect(card.textContent).toContain("PDF, 1.2 MB");
  });

  it("shows nothing for a message without files", () => {
    const { container } = render(<MessageFiles files={[]} />);
    expect(container.innerHTML).toBe("");
  });
});

function Composer({ team = false }: { team?: boolean }) {
  const pending = usePendingFiles(team);
  const [sending, setSending] = useState<string[]>([]);
  return (
    <>
      <AttachButton pending={pending} />
      <PendingFileList pending={pending} />
      <output data-testid="ids">{pending.ids.join(",")}</output>
      <output data-testid="holding">{String(pending.holding)}</output>
      <button type="button" onClick={() => setSending(pending.ids)}>
        Send
      </button>
      <button type="button" onClick={() => pending.sent(sending)}>
        Sent
      </button>
    </>
  );
}

const pick = (container: HTMLElement, files: File[]) => {
  const input = container.querySelector('input[type="file"]');
  if (!input) throw new Error("No file input");
  fireEvent.change(input, { target: { files } });
};
const file = (name: string, type: string, size = 3) =>
  new File([new Uint8Array(size)], name, { type });

describe("files for the next message", () => {
  it("uploads a picked image to the customer's route and holds its id", async () => {
    const { container } = render(<Composer />);
    pick(container, [file("screen shot.png", "image/png")]);
    expect(screen.getByText("Uploading…")).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByTestId("ids").textContent).toMatch(/^[0-9a-f]{32}$/),
    );
    expect(uploads).toEqual([
      {
        method: "POST",
        path: "/api/support/attachments",
        search: "?name=screen%20shot.png",
      },
    ]);
    expect(screen.getByTestId("holding").textContent).toBe("false");
    fireEvent.click(
      screen.getByRole("button", { name: "Remove screen shot.png" }),
    );
    expect(screen.getByTestId("ids").textContent).toBe("");
  });

  it("holds the message while a file that failed is still on it", async () => {
    const { container } = render(<Composer />);
    pick(container, [file("broken.png", "image/png")]);
    await waitFor(() =>
      expect(screen.getByText("File storage is busy.")).toBeTruthy(),
    );
    expect(screen.getByTestId("holding").textContent).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Remove broken.png" }));
    expect(screen.getByTestId("holding").textContent).toBe("false");
  });

  it("uploads a teammate's file to the team's route", async () => {
    const { container } = render(<Composer team />);
    pick(container, [file("notes.pdf", "application/pdf")]);
    await waitFor(() => expect(uploads).toHaveLength(1));
    expect(uploads[0]?.path).toBe("/api/admin/support/attachments");
  });

  it("refuses another type, and more than four files, before uploading", async () => {
    const { container } = render(<Composer />);
    pick(container, [file("notes.txt", "text/plain")]);
    expect(screen.getByRole("alert").textContent).toContain(
      "Attach an image (JPEG, PNG, WebP, GIF or AVIF) or a PDF.",
    );
    pick(
      container,
      Array.from({ length: 5 }, (_, index) =>
        file(`${index}.png`, "image/png"),
      ),
    );
    expect(screen.getByRole("alert").textContent).toContain(
      "Send up to 4 files with a message.",
    );
    await waitFor(() => expect(uploads).toHaveLength(4));
    expect(
      screen.getByRole("button", { name: "Up to 4 files a message" }),
    ).toHaveProperty("disabled", true);
  });

  it("takes off only the files a message sent, not ones picked while it went", async () => {
    const { container } = render(<Composer />);
    pick(container, [file("first.png", "image/png")]);
    await waitFor(() =>
      expect(screen.getByTestId("ids").textContent).toMatch(/^[0-9a-f]{32}$/),
    );
    const first = screen.getByTestId("ids").textContent;
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    pick(container, [file("second.png", "image/png")]);
    await waitFor(() =>
      expect(screen.getByTestId("ids").textContent?.split(",")).toHaveLength(2),
    );
    fireEvent.click(screen.getByRole("button", { name: "Sent" }));
    const left = screen.getByTestId("ids").textContent;
    expect(left).toMatch(/^[0-9a-f]{32}$/);
    expect(left).not.toBe(first);
    expect(screen.getByText("second.png")).toBeTruthy();
    expect(screen.queryByText("first.png")).toBeNull();
  });

  it("uploads two files at a time, the rest in turn", async () => {
    const turn = inTurn(2);
    const started: number[] = [];
    const finish: (() => void)[] = [];
    const jobs = [0, 1, 2, 3].map((n) =>
      turn(
        () =>
          new Promise<number>((done) => {
            started.push(n);
            finish[n] = () => done(n);
          }),
      ),
    );
    await act(async () => {});
    expect(started).toEqual([0, 1]);
    finish[1]?.();
    await act(async () => {});
    expect(started).toEqual([0, 1, 2]);
    // A new one waits behind those already waiting.
    const late = turn(async () => {
      started.push(4);
      return 4;
    });
    finish[0]?.();
    await act(async () => {});
    expect(started).toEqual([0, 1, 2, 3]);
    finish[2]?.();
    finish[3]?.();
    expect(await Promise.all([...jobs, late])).toEqual([0, 1, 2, 3, 4]);
    expect(started).toEqual([0, 1, 2, 3, 4]);
  });

  it("refuses a file over 10 MB", () => {
    const { container } = render(<Composer />);
    pick(container, [file("big.png", "image/png", 10 * 1024 * 1024 + 1)]);
    expect(screen.getByRole("alert").textContent).toContain(
      "Files can be up to 10 MB",
    );
    expect(uploads).toHaveLength(0);
  });
});

const thread = (replies: string[]): SupportThread => ({
  id: "conv_1",
  status: "open",
  unread: 0,
  teamReadAt: null,
  rating: null,
  createdAt: at,
  messages: [
    {
      id: "m_0",
      kind: "customer",
      body: "Hello",
      event: null,
      author: null,
      attachments: [],
      createdAt: at,
    },
    ...replies.map((id) => ({
      id,
      kind: "team" as const,
      body: "Hi",
      event: null,
      author: { id: "u_1", name: "Ana", image: null },
      attachments: [],
      createdAt: at,
    })),
  ],
});

function Listener({
  of,
  signedIn = true,
}: {
  of: SupportThread | null;
  signedIn?: boolean;
}) {
  const [news] = useReplyNews(of?.messages ?? null, { chime: signedIn });
  return <output data-testid="news">{news}</output>;
}

describe("the reply sound", () => {
  let played = 0;
  beforeEach(() => {
    played = 0;
    class Context {
      state = "running";
      currentTime = 0;
      destination = {};
      resume() {
        return Promise.resolve();
      }
      createOscillator() {
        played++;
        return {
          type: "sine",
          frequency: { value: 0 },
          connect: (next: unknown) => next,
          start() {},
          stop() {},
        };
      }
      createGain() {
        return {
          gain: {
            setValueAtTime() {},
            exponentialRampToValueAtTime() {},
          },
          connect: (next: unknown) => next,
        };
      }
    }
    vi.stubGlobal("AudioContext", Context);
  });

  it("plays for a new team reply, not for the ones already there", () => {
    const view = render(<Listener of={null} />);
    view.rerender(<Listener of={thread(["m_1"])} />);
    expect(played).toBe(0);
    view.rerender(<Listener of={thread(["m_1", "m_2"])} />);
    expect(played).toBeGreaterThan(0);
    expect(screen.getByTestId("news").textContent).toBe(
      "New reply from Ana: Hi",
    );
  });

  it("plays for the first reply to a new conversation", () => {
    const view = render(<Listener of={thread([])} />);
    view.rerender(<Listener of={thread(["m_1"])} />);
    expect(played).toBeGreaterThan(0);
  });

  it("says a reply of files only by its files", () => {
    const view = render(<Listener of={thread([])} signedIn={false} />);
    const next = thread(["m_1"]);
    const reply = next.messages[1];
    if (!reply) throw new Error("No reply");
    next.messages[1] = { ...reply, body: "", attachments: [] };
    view.rerender(<Listener of={next} signedIn={false} />);
    expect(screen.getByTestId("news").textContent).toBe(
      "New reply from Ana: Sent a file",
    );
  });

  it("stays quiet when muted, and for a visitor", () => {
    const muted = render(<Listener of={thread([])} />);
    render(<ReplySoundToggle />);
    const toggle = screen.getByRole("button", { name: "Mute the reply sound" });
    fireEvent.click(toggle);
    expect(useUiStore.getState().supportSoundMuted).toBe(true);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    muted.rerender(<Listener of={thread(["m_1"])} />);
    act(() => useUiStore.setState({ supportSoundMuted: false }));
    const visitor = render(<Listener of={thread([])} signedIn={false} />);
    visitor.rerender(<Listener of={thread(["m_1"])} signedIn={false} />);
    expect(played).toBe(0);
  });
});
