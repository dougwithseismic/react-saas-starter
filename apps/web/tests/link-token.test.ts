import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assignOptions,
  captureLinkToken,
} from "../src/features/experiments/runtime";
import { post } from "../src/lib/api";

vi.mock("../src/lib/api", async (original) => ({
  ...(await original<typeof import("../src/lib/api")>()),
  post: vi.fn(),
}));
const send = vi.mocked(post);

// PRD 149: /go/<key> adds `lt` to a page of the site; the site takes it out
// of the address and hands it to the next assignment, once.
describe("the link token", () => {
  afterEach(() => send.mockReset());

  function capture(href: string) {
    const history = { state: { key: "k" }, replaceState: vi.fn() };
    return {
      token: captureLinkToken({ location: { href }, history }),
      history,
    };
  }
  async function assignBody() {
    send.mockResolvedValueOnce({ assignments: [] });
    await new QueryClient().fetchQuery(assignOptions([crypto.randomUUID()]));
    return send.mock.calls.at(-1)?.[2] as { linkToken?: string };
  }

  it("leaves the address and goes with the next assignment only", async () => {
    const { token, history } = capture(
      "http://localhost:4300/menu?utm_source=link&lt=abc.def#top",
    );
    expect(token).toBe("abc.def");
    expect(history.replaceState).toHaveBeenCalledWith(
      { key: "k" },
      "",
      "/menu?utm_source=link#top",
    );
    expect((await assignBody()).linkToken).toBe("abc.def");
    expect((await assignBody()).linkToken).toBeUndefined();
  });

  it("leaves addresses without one alone, and drops empty or huge ones", async () => {
    const { token, history } = capture("http://localhost:4300/menu?x=1");
    expect(token).toBeNull();
    expect(history.replaceState).not.toHaveBeenCalled();
    expect(capture("http://localhost:4300/menu?lt=").token).toBeNull();
    const huge = capture(`http://localhost:4300/menu?lt=${"a".repeat(501)}`);
    expect(huge.token).toBeNull();
    expect(huge.history.replaceState).toHaveBeenCalledWith(
      { key: "k" },
      "",
      "/menu",
    );
    expect((await assignBody()).linkToken).toBeUndefined();
  });
});
