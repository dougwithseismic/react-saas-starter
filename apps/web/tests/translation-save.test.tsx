/*
 * A translation's writes from the editor (PRD 54), against a stubbed
 * server that refuses a write whose base isn't its draft: the draft the
 * canvas came from moves on only with this tab's own checked saves, never
 * with a publish or with someone else's draft, so a canvas opened before an
 * agent's save can't publish it unseen or save over it. A draft the canvas
 * loads is noted as it is, even an older one.
 */
import type { PageTranslation } from "@repo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  heldDraft,
  isNewerDraft,
  loadDraft,
  useTranslationSave,
} from "../src/features/editor/translation-save";
import { post } from "../src/lib/api";
import { ApiError } from "../src/lib/auth-client";

vi.mock("../src/lib/api", async (original) => ({
  ...(await original<typeof import("../src/lib/api")>()),
  post: vi.fn(),
}));
const send = vi.mocked(post);

const at = (minute: number) =>
  new Date(Date.UTC(2026, 11, 2, 12, minute)).toISOString();

// The server's draft, and what its publish does to it.
let server: { updatedAt: string; publishMovesTo?: string };
const translation = (updatedAt: string) =>
  ({ updatedAt, title: "Titre" }) as unknown as PageTranslation;
let minute = 10;

beforeEach(() => {
  send.mockReset();
  server = { updatedAt: at(0) };
  send.mockImplementation((async (path: string, _schema: unknown, body) => {
    const base = (body as { baseUpdatedAt?: string }).baseUpdatedAt;
    if (base !== undefined && base !== server.updatedAt)
      throw new ApiError("This translation changed elsewhere", 409, "CONFLICT");
    if (path.endsWith("/publish")) {
      if (server.publishMovesTo) server.updatedAt = server.publishMovesTo;
      return translation(server.updatedAt);
    }
    minute += 1;
    server.updatedAt = at(minute);
    return translation(server.updatedAt);
  }) as typeof post);
});

function hook(pageId: string) {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(() => useTranslationSave(pageId, "fr"), { wrapper }).result
    .current;
}

describe("a translation's writes", () => {
  it("refuses a canvas opened before an agent's save, however it writes", async () => {
    const writes = hook("stale");
    loadDraft("stale", "fr", at(0));
    // The agent saves a full translation.
    server.updatedAt = at(1);
    await expect(writes.publish()).rejects.toMatchObject({ code: "CONFLICT" });
    expect(heldDraft("stale", "fr")).toBe(at(0));
    await expect(writes.save({ title: "Vieux" })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(heldDraft("stale", "fr")).toBe(at(0));
    // The canvas's own save, after both, is refused too.
    await expect(writes.save({ content: { ROOT: {} } })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(isNewerDraft("stale", "fr", at(1))).toBe(true);
    // With the agent's draft loaded, it publishes.
    loadDraft("stale", "fr", at(1));
    await expect(writes.publish()).resolves.toMatchObject({
      updatedAt: at(1),
    });
    expect(send).toHaveBeenLastCalledWith(
      "/api/admin/pages/stale/translations/fr/publish",
      expect.anything(),
      { baseUpdatedAt: at(1) },
    );
  });

  it("moves the canvas's draft on with its own saves, not a publish", async () => {
    const writes = hook("own");
    loadDraft("own", "fr", at(0));
    const saved = await writes.save({ title: "Nouveau" });
    expect(heldDraft("own", "fr")).toBe(saved.updatedAt);
    // A publish that turned a deleted component's instance into layers
    // moved the draft on: the canvas, which still has the instance, didn't.
    server.publishMovesTo = at(59);
    await writes.publish();
    expect(heldDraft("own", "fr")).toBe(saved.updatedAt);
    expect(isNewerDraft("own", "fr", at(59))).toBe(true);
  });

  it("sends a title save and a canvas save one after the other", async () => {
    const writes = hook("both");
    loadDraft("both", "fr", at(0));
    const [title, canvas] = await Promise.all([
      writes.save({ title: "Titre" }),
      writes.save({ content: { ROOT: {} } }),
    ]);
    expect(send.mock.calls.map(([, , body]) => body)).toEqual([
      { title: "Titre", baseUpdatedAt: at(0) },
      { content: { ROOT: {} }, baseUpdatedAt: title.updatedAt },
    ]);
    expect(heldDraft("both", "fr")).toBe(canvas.updatedAt);
  });

  it("holds an older draft the canvas reloads, so its saves go through again", async () => {
    const writes = hook("older");
    loadDraft("older", "fr", at(30));
    // The server's draft went back: a restore, or a replica's clock behind.
    server.updatedAt = at(5);
    await expect(writes.save({ title: "Neuf" })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    // The editor reloads the server's draft onto the canvas.
    loadDraft("older", "fr", at(5));
    expect(heldDraft("older", "fr")).toBe(at(5));
    expect(isNewerDraft("older", "fr", at(5))).toBe(false);
    const saved = await writes.save({ title: "Neuf" });
    expect(send).toHaveBeenLastCalledWith(
      "/api/admin/pages/older/translations/fr",
      expect.anything(),
      { title: "Neuf", baseUpdatedAt: at(5) },
      "PATCH",
    );
    expect(heldDraft("older", "fr")).toBe(saved.updatedAt);
  });
});
