/*
 * The link tools' APIs as the switching kit's tests see them: a fetch that
 * answers from api.json by address, records every request, and never
 * reaches a network. `status` forces an answer (401 for a bad key, 429 for
 * slow down) for every request.
 */
import { readFileSync } from "node:fs";

export const linkToolAnswers = JSON.parse(
  readFileSync(new URL("./api.json", import.meta.url), "utf8"),
);

export type FakeCall = { url: URL; headers: Record<string, string> };

export function fakeLinkToolFetch({ status }: { status?: number } = {}): {
  fetch: typeof fetch;
  calls: FakeCall[];
} {
  const calls: FakeCall[] = [];
  const answer = (body: unknown, code = 200) =>
    new Response(JSON.stringify(body), {
      status: code,
      headers: { "content-type": "application/json" },
    });
  const fake = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url,
    );
    const headers = Object.fromEntries(
      new Headers(init?.headers).entries(),
    ) as Record<string, string>;
    calls.push({ url, headers });
    if (status) return answer({ message: "refused" }, status);
    const path = url.pathname;
    const { bitly, rebrandly, shortio, dub } = linkToolAnswers;
    if (url.host === "api-ssl.bitly.com") {
      if (path === "/v4/user") return answer(bitly.user);
      if (path === `/v4/groups/${bitly.user.default_group_guid}/bitlinks`)
        return answer(
          bitly.pages[url.searchParams.get("search_after") ? 1 : 0],
        );
    }
    if (url.host === "api.rebrandly.com") {
      if (path === "/v1/links")
        return answer(url.searchParams.get("last") ? [] : rebrandly.pages[0]);
      const tags = /^\/v1\/links\/([^/]+)\/tags$/.exec(path);
      if (tags) return answer(rebrandly.tags[tags[1] ?? ""] ?? []);
    }
    if (url.host === "api.short.io") {
      if (path === "/api/domains") return answer(shortio.domains);
      if (path === "/api/links") {
        const pages = shortio.links[url.searchParams.get("domain_id") ?? ""];
        return answer(pages?.[0] ?? { links: [], nextPageToken: null });
      }
    }
    if (url.host === "api.dub.co" && path === "/links")
      return answer(url.searchParams.get("startingAfter") ? [] : dub.pages[0]);
    return answer({ message: "not found" }, 404);
  };
  return { fetch: fake as typeof fetch, calls };
}
