/*
 * refreshLive (src/lib/refresh-live.ts): what the real-time stream says
 * changed is read again, including a first read already under way, which
 * marking it old would only wait for.
 */
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, describe, expect, it } from "vitest";
import { refreshLive } from "../src/lib/refresh-live";

/** A query whose reads answer only when told, in order. */
function server() {
  const pending: ((value: string) => void)[] = [];
  return {
    pending,
    read: () => new Promise<string>((resolve) => pending.push(resolve)),
    answer: async (value: string) => {
      pending.shift()?.(value);
      await settle();
    },
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const clients: QueryClient[] = [];
function client() {
  const made = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  clients.push(made);
  return made;
}
afterEach(() => {
  for (const made of clients.splice(0)) made.clear();
});

/** On screen: an observer keeps the query active. */
function watch(
  queries: QueryClient,
  key: string[],
  read: () => Promise<string>,
) {
  const observer = new QueryObserver(queries, { queryKey: key, queryFn: read });
  const unsubscribe = observer.subscribe(() => {});
  return { observer, unsubscribe };
}

describe("refreshLive", () => {
  it("reads again a first read still under way", async () => {
    const queries = client();
    const api = server();
    watch(queries, ["list"], api.read);
    await settle();
    expect(api.pending).toHaveLength(1);

    void refreshLive(queries, { queryKey: ["list"] });
    await settle();
    expect(api.pending).toHaveLength(2);
    // The first read's answer, from before the change, is not kept.
    await api.answer("before");
    expect(queries.getQueryData(["list"])).toBeUndefined();
    await api.answer("after");
    expect(queries.getQueryData(["list"])).toBe("after");
  });

  it("is needed: marking a first read under way old only waits for it", async () => {
    const queries = client();
    const api = server();
    watch(queries, ["list"], api.read);
    await settle();

    void queries.invalidateQueries({ queryKey: ["list"] });
    await settle();
    expect(api.pending).toHaveLength(1);
    await api.answer("before");
    expect(queries.getQueryData(["list"])).toBe("before");
  });

  it("reads again what's on screen, keeping what it shows meanwhile", async () => {
    const queries = client();
    const api = server();
    const { observer } = watch(queries, ["list"], api.read);
    await settle();
    await api.answer("before");

    void refreshLive(queries, { queryKey: ["list"] });
    await settle();
    expect(api.pending).toHaveLength(1);
    expect(observer.getCurrentResult().data).toBe("before");
    await api.answer("after");
    expect(queries.getQueryData(["list"])).toBe("after");
  });

  it("restarts a later read under way once, without losing the data", async () => {
    const queries = client();
    const api = server();
    const { observer } = watch(queries, ["list"], api.read);
    await settle();
    await api.answer("one");
    void observer.refetch();
    await settle();
    expect(api.pending).toHaveLength(1);

    void refreshLive(queries, { queryKey: ["list"] });
    await settle();
    expect(api.pending).toHaveLength(2);
    expect(observer.getCurrentResult().data).toBe("one");
    await api.answer("two");
    await api.answer("three");
    expect(queries.getQueryData(["list"])).toBe("three");
  });

  it("only marks old what isn't on screen", async () => {
    const queries = client();
    const api = server();
    queries.setQueryData(["list"], "cached");

    void refreshLive(queries, { queryKey: ["list"] });
    await settle();
    expect(api.pending).toHaveLength(0);
    expect(queries.getQueryData(["list"])).toBe("cached");
    expect(queries.getQueryState(["list"])?.isInvalidated).toBe(true);
  });

  it("leaves alone what the caller's filters leave out", async () => {
    const queries = client();
    const mine = server();
    const theirs = server();
    watch(queries, ["list", "mine"], mine.read);
    watch(queries, ["list", "theirs"], theirs.read);
    await settle();

    void refreshLive(queries, {
      queryKey: ["list"],
      predicate: (query) => query.queryKey[1] === "mine",
    });
    await settle();
    expect(mine.pending).toHaveLength(2);
    expect(theirs.pending).toHaveLength(1);
    await theirs.answer("theirs");
    expect(queries.getQueryState(["list", "theirs"])?.isInvalidated).toBe(
      false,
    );
  });

  it("resolves once everything it started has answered", async () => {
    const queries = client();
    const api = server();
    watch(queries, ["list"], api.read);
    await settle();

    let done = false;
    void refreshLive(queries, { queryKey: ["list"] }).then(() => {
      done = true;
    });
    await settle();
    expect(done).toBe(false);
    await api.answer("before");
    await api.answer("after");
    expect(done).toBe(true);
  });
});
