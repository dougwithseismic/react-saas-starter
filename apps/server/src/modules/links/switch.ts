/*
 * The switching kit's API side (PRD 148, part C): an admin pastes a key from
 * Bitly, Rebrandly, Short.io or Dub, and their links are read page by page
 * into the CSV the import reads (Old short link, Destination, Title, Tags).
 * Nothing is made here: the dialog shows what came and the import makes it,
 * as with a file. The key is used for these requests only, never stored or
 * logged. `fetch` is replaceable, and the tests answer with recorded
 * responses: nothing here calls a tool's API in a test.
 */
import {
  type LinkTool,
  type LinkToolFetchResult,
  linkImportLimits,
  linkToolCsvHeader,
  linkToolLabels,
  toCsv,
} from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";

/** A link as a tool has it. */
export type ToolLink = {
  /** Its short link, with or without https:// ("bit.ly/AbC12"). */
  short: string;
  destination: string;
  title: string;
  tags: string[];
};

type Read = { links: ToolLink[]; more: boolean; note?: string };

const text = z.string().nullish();

const bitlyUser = z.object({ default_group_guid: z.string().min(1) });
const bitlyPage = z.object({
  links: z.array(
    z.object({
      id: z.string(),
      link: text,
      long_url: z.string(),
      title: text,
      tags: z.array(z.string()).nullish(),
      custom_bitlinks: z.array(z.string()).nullish(),
    }),
  ),
  pagination: z.object({ search_after: text }).nullish(),
});

const rebrandlyPage = z.array(
  z.object({
    id: z.string(),
    title: text,
    destination: z.string(),
    shortUrl: z.string(),
    status: text,
  }),
);
const rebrandlyTags = z.array(z.object({ name: z.string() }));

const shortioDomains = z.array(
  z.object({ id: z.union([z.number(), z.string()]), hostname: z.string() }),
);
const shortioPage = z.object({
  links: z.array(
    z.object({
      path: text,
      originalURL: z.string(),
      title: text,
      tags: z.array(z.string()).nullish(),
      shortURL: text,
      secureShortURL: text,
    }),
  ),
  nextPageToken: text,
});

const dubPage = z.array(
  z.object({
    id: z.string(),
    domain: z.string(),
    key: z.string(),
    url: z.string(),
    shortLink: text,
    title: text,
    tags: z.array(z.object({ name: z.string() })).nullish(),
  }),
);

/** Tags in one cell, the way the import splits them. */
const tagsCell = (tags: string[]) =>
  tags
    .map((tag) => tag.replace(/[,;|]/g, " ").trim())
    .filter(Boolean)
    .join(", ");

export function createLinkSwitch({
  fetch: send = globalThis.fetch,
  limit = linkImportLimits.rows,
  concurrency = 2,
}: {
  fetch?: typeof globalThis.fetch;
  /** Links one import takes; reading stops one past it. */
  limit?: number;
  /** Requests at once where a tool needs one per link (Rebrandly's tags). */
  concurrency?: number;
} = {}) {
  /** One GET to a tool, its answer read as `schema`, or a refusal in words. */
  async function get<T>(
    tool: LinkTool,
    url: string,
    headers: Record<string, string>,
    schema: z.ZodType<T>,
  ): Promise<T> {
    const name = linkToolLabels[tool];
    let response: Response;
    try {
      response = await send(url, {
        headers: { accept: "application/json", ...headers },
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new HTTPException(502, {
        message: `Couldn't reach ${name}. Try again, or import their CSV export instead.`,
      });
    }
    if (response.status === 401 || response.status === 403)
      throw new HTTPException(400, {
        message: `${name} didn't accept that key. Check you pasted all of it, and that it can read your links.`,
      });
    if (response.status === 429)
      throw new HTTPException(502, {
        message: `${name} asked us to slow down. Wait a minute and try again.`,
      });
    if (!response.ok)
      throw new HTTPException(502, {
        message: `${name} answered ${response.status}. Try again, or import their CSV export instead.`,
      });
    const parsed = schema.safeParse(await response.json().catch(() => null));
    if (!parsed.success)
      throw new HTTPException(502, {
        message: `${name} answered in a way this import doesn't read. Import their CSV export instead.`,
      });
    return parsed.data;
  }

  /** Pages a reader may ask for: enough for the limit, and a stop. */
  const pagesFor = (size: number) => Math.ceil((limit + 1) / size) + 1;

  const readers: Record<LinkTool, (key: string) => Promise<Read>> = {
    async bitly(key) {
      const headers = { authorization: `Bearer ${key}` };
      const api = "https://api-ssl.bitly.com/v4";
      const user = await get("bitly", `${api}/user`, headers, bitlyUser);
      const links: ToolLink[] = [];
      let after = "";
      for (let page = 0; page < pagesFor(50) && links.length <= limit; page++) {
        const url = new URL(
          `${api}/groups/${encodeURIComponent(user.default_group_guid)}/bitlinks`,
        );
        url.searchParams.set("size", "50");
        url.searchParams.set("archived", "both");
        if (after) url.searchParams.set("search_after", after);
        const answer = await get("bitly", url.toString(), headers, bitlyPage);
        for (const link of answer.links)
          links.push({
            // A branded back-half before the bit.ly one.
            short: link.custom_bitlinks?.[0] || link.link || link.id,
            destination: link.long_url,
            title: link.title ?? "",
            tags: link.tags ?? [],
          });
        after = answer.pagination?.search_after ?? "";
        if (!after || answer.links.length === 0) break;
      }
      return { links, more: false };
    },

    async rebrandly(key) {
      const headers = { apikey: key };
      const api = "https://api.rebrandly.com/v1";
      const found: { id: string; link: ToolLink }[] = [];
      let last = "";
      for (let page = 0; page < pagesFor(25) && found.length <= limit; page++) {
        const url = new URL(`${api}/links`);
        url.searchParams.set("limit", "25");
        url.searchParams.set("orderBy", "createdAt");
        url.searchParams.set("orderDir", "desc");
        if (last) url.searchParams.set("last", last);
        const answer = await get(
          "rebrandly",
          url.toString(),
          headers,
          rebrandlyPage,
        );
        for (const link of answer)
          if (!link.status || link.status === "active")
            found.push({
              id: link.id,
              link: {
                short: link.shortUrl,
                destination: link.destination,
                title: link.title ?? "",
                tags: [],
              },
            });
        last = answer.at(-1)?.id ?? "";
        if (answer.length < 25) break;
      }
      // Rebrandly gives a link's tags one link at a time.
      const wanted = found.slice(0, limit + 1);
      let missed = 0;
      for (let at = 0; at < wanted.length; at += concurrency)
        await Promise.all(
          wanted.slice(at, at + concurrency).map(async (each) => {
            try {
              const tags = await get(
                "rebrandly",
                `${api}/links/${encodeURIComponent(each.id)}/tags`,
                headers,
                rebrandlyTags,
              );
              each.link.tags = tags.map((tag) => tag.name);
            } catch {
              missed++;
            }
          }),
        );
      return {
        links: wanted.map((each) => each.link),
        more: false,
        note:
          missed > 0
            ? `Rebrandly didn't give the tags of ${missed} link${missed === 1 ? "" : "s"}; they come in without them.`
            : undefined,
      };
    },

    async shortio(key) {
      const headers = { authorization: key };
      const api = "https://api.short.io/api";
      const domains = await get(
        "shortio",
        `${api}/domains?limit=300`,
        headers,
        shortioDomains,
      );
      const links: ToolLink[] = [];
      for (const domain of domains) {
        let token = "";
        for (
          let page = 0;
          page < pagesFor(150) && links.length <= limit;
          page++
        ) {
          const url = new URL(`${api}/links`);
          url.searchParams.set("domain_id", String(domain.id));
          url.searchParams.set("limit", "150");
          if (token) url.searchParams.set("pageToken", token);
          const answer = await get(
            "shortio",
            url.toString(),
            headers,
            shortioPage,
          );
          for (const link of answer.links)
            links.push({
              short:
                link.secureShortURL ||
                link.shortURL ||
                `${domain.hostname}/${link.path ?? ""}`,
              destination: link.originalURL,
              title: link.title ?? "",
              tags: link.tags ?? [],
            });
          token = answer.nextPageToken ?? "";
          if (!token || answer.links.length === 0) break;
        }
        if (links.length > limit) break;
      }
      return { links, more: false };
    },

    async dub(key) {
      const headers = { authorization: `Bearer ${key}` };
      const links: ToolLink[] = [];
      let after = "";
      for (
        let page = 0;
        page < pagesFor(100) && links.length <= limit;
        page++
      ) {
        const url = new URL("https://api.dub.co/links");
        url.searchParams.set("pageSize", "100");
        url.searchParams.set("showArchived", "true");
        if (after) url.searchParams.set("startingAfter", after);
        const answer = await get("dub", url.toString(), headers, dubPage);
        for (const link of answer)
          links.push({
            short: link.shortLink || `${link.domain}/${link.key}`,
            destination: link.url,
            title: link.title ?? "",
            tags: (link.tags ?? []).map((tag) => tag.name),
          });
        after = answer.at(-1)?.id ?? "";
        if (answer.length < 100) break;
      }
      return { links, more: false };
    },
  };

  return {
    /**
     * An account's links from a tool, as the import's CSV: at most one
     * import's worth, saying when there were more.
     */
    async read(
      tool: LinkTool,
      apiKey: string,
    ): Promise<LinkToolFetchResult & { note?: string }> {
      const read = await readers[tool](apiKey);
      const more = read.more || read.links.length > limit;
      const links = read.links.slice(0, limit);
      const csv = `${toCsv([
        linkToolCsvHeader,
        ...links.map((link) => [
          link.short,
          link.destination,
          link.title,
          tagsCell(link.tags),
        ]),
      ])}\r\n`;
      return { tool, csv, links: links.length, more, note: read.note };
    },
  };
}
export type LinkSwitch = ReturnType<typeof createLinkSwitch>;
