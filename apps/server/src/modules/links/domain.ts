/*
 * Your own short domain (PRD 148, part C): one host of the buyer's, such as
 * go.example.com, that serves the same links at /<key>. Adding it at the
 * host is behind an adapter (`DomainHost`): Railway's API when a token is
 * set, else the buyer adds it by hand from the record shown. Either way the
 * domain goes live only once https://<host> answers as this site (`probe`),
 * and only then do short links and QR codes use it. Tests give fakes for
 * both: nothing here is called against Railway, DNS or the domain itself in
 * a test.
 *
 * On the short domain, `/<key>` is sent on to `/go/<key>` (or `/r/<key>`
 * for an affiliate's key) on the site itself, so the visit is counted,
 * attributed and given its cookies on the site's own domain, where the rest
 * of the visit reads them.
 */
import { createHmac } from "node:crypto";
import { resolveCname } from "node:dns/promises";
import { request as httpsRequest } from "node:https";
import type { LookupFunction } from "node:net";
import {
  type DnsRecord,
  dnsRecordTypes,
  recordName,
  type ShortDomain,
  type ShortDomainStatus,
  sameHost,
  shortDomainProbePath,
} from "@repo/contracts";
import { type Database, eq, schema, sql } from "@repo/db";
import type { MiddlewareHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import type { AppEnv } from "../../lib/context.js";
import { type AddressPolicy, resolveTarget } from "../webhooks/address.js";
import { affiliateRow } from "./service.js";

const table = schema.shortLinkDomains;
type Row = typeof table.$inferSelect;

/** Where a host adds the domain, and the DNS records it asks for. */
export type DomainHost = {
  kind: "railway" | "manual";
  /** Adds the domain at the host: the records to add, and the host's id for it. */
  add(host: string): Promise<{ records: DnsRecord[]; ref: string | null }>;
  /** The records as the host sees them now. */
  records(host: string, ref: string | null): Promise<DnsRecord[]>;
  /** Takes the domain off the host. */
  remove(host: string, ref: string | null): Promise<void>;
};

/** Whether https://<host> answers as this site: it must echo `token`. */
export type DomainProbe = (
  host: string,
  token: string,
) => Promise<{ ok: true } | { ok: false; reason: string }>;

export type ShortDomainAdapters = { host: DomainHost; probe: DomainProbe };

/** A host refused the domain, in words an admin can act on. */
export class DomainHostError extends Error {
  override name = "DomainHostError";
}

/** What a short domain answers at the probe path: proof it reaches this site. */
export const probeToken = (secret: string, host: string) =>
  createHmac("sha256", secret)
    .update(`short-link-domain:${host.toLowerCase()}`)
    .digest("base64url")
    .slice(0, 32);

/* Hosts ---------------------------------------------------------------- */

/**
 * The buyer adds the domain at their host by hand. The record shown is a
 * CNAME to the site's own host, which most hosts take; one that gives its
 * own target (Railway does) is followed instead, and the probe decides.
 * DNS is read to mark the record found; `resolve` is replaceable in tests.
 */
export function manualDomainHost(
  siteHost: string,
  resolve: (host: string) => Promise<string[]> = resolveCname,
): DomainHost {
  const record = (host: string, state: DnsRecord["state"]): DnsRecord => ({
    type: "CNAME",
    name: recordName(host),
    host,
    value: siteHost,
    state,
  });
  return {
    kind: "manual",
    async add(host) {
      return { records: [record(host, "unknown")], ref: null };
    },
    async records(host) {
      const seen = await resolve(host).catch(() => [] as string[]);
      return [
        record(
          host,
          seen.some((value) => sameHost(value, siteHost)) ? "ok" : "unknown",
        ),
      ];
    },
    async remove() {},
  };
}

const railwayApi = "https://backboard.railway.com/graphql/v2";

type RailwayDomain = {
  id: string;
  domain: string;
  status?: {
    dnsRecords?: {
      hostlabel?: string | null;
      fqdn?: string | null;
      recordType?: string | null;
      requiredValue?: string | null;
      status?: string | null;
    }[];
  } | null;
};

const domainFields =
  "id domain status { dnsRecords { hostlabel fqdn recordType requiredValue status } }";

/** Railway's records in the shape Admin → Links shows. */
export function railwayRecords(host: string, domain: RailwayDomain) {
  const records: DnsRecord[] = [];
  for (const record of domain.status?.dnsRecords ?? []) {
    const type = (record.recordType ?? "").replace(/^DNS_RECORD_TYPE_/, "");
    if (!(dnsRecordTypes as readonly string[]).includes(type)) continue;
    if (!record.requiredValue) continue;
    const status = record.status ?? "";
    records.push({
      type: type as DnsRecord["type"],
      name: record.hostlabel || "@",
      host: record.fqdn || host,
      value: record.requiredValue,
      state: status.includes("PROPAGATED")
        ? "ok"
        : status.includes("REQUIRES_UPDATE")
          ? "waiting"
          : "unknown",
    });
  }
  return records;
}

/**
 * Railway adds the domain to the web service (the one running Caddy) with
 * its public API, and says which records it waits for. Needs an account or
 * team token and the web service's id; the project and environment are the
 * server's own (Railway sets them on every service).
 */
export function railwayDomainHost({
  token,
  projectId,
  environmentId,
  serviceId,
  fetch: send = globalThis.fetch,
}: {
  token: string;
  projectId: string;
  environmentId: string;
  serviceId: string;
  fetch?: typeof globalThis.fetch;
}): DomainHost {
  async function call<T>(query: string, variables: Record<string, unknown>) {
    let response: Response;
    try {
      response = await send(railwayApi, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ query, variables }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new DomainHostError("Railway didn't answer. Try again shortly.");
    }
    const body = (await response.json().catch(() => null)) as {
      data?: T;
      errors?: { message?: string }[];
    } | null;
    const problem = body?.errors?.[0]?.message;
    if (!response.ok || problem || !body?.data)
      throw new DomainHostError(
        response.status === 401 || response.status === 403
          ? "Railway refused the token. Check RAILWAY_API_TOKEN."
          : `Railway said: ${problem ?? `status ${response.status}`}`,
      );
    return body.data;
  }
  async function find(host: string) {
    const data = await call<{
      domains: { customDomains: RailwayDomain[] };
    }>(
      `query domains($projectId: String!, $environmentId: String!, $serviceId: String!) { domains(projectId: $projectId, environmentId: $environmentId, serviceId: $serviceId) { customDomains { ${domainFields} } } }`,
      { projectId, environmentId, serviceId },
    );
    return (
      data.domains.customDomains.find((each) => sameHost(each.domain, host)) ??
      null
    );
  }
  return {
    kind: "railway",
    async add(host) {
      // Already on the web service (added by hand, a save that didn't
      // finish, or a host the site already uses): use its records, but keep
      // no id, so removing the short domain never deletes a domain this
      // didn't create.
      const existing = await find(host);
      if (existing)
        return { records: railwayRecords(host, existing), ref: null };
      const data = await call<{ customDomainCreate: RailwayDomain }>(
        `mutation add($input: CustomDomainCreateInput!) { customDomainCreate(input: $input) { ${domainFields} } }`,
        { input: { domain: host, projectId, environmentId, serviceId } },
      );
      return {
        records: railwayRecords(host, data.customDomainCreate),
        ref: data.customDomainCreate.id,
      };
    },
    async records(host) {
      const found = await find(host);
      if (!found)
        throw new DomainHostError(
          "Railway doesn't have this domain on the web service any more. Save it again.",
        );
      return railwayRecords(host, found);
    },
    async remove(_host, ref) {
      // Only a domain this added (it kept the id); never one found there.
      const id = ref;
      if (!id) return;
      await call(
        `mutation remove($id: String!) { customDomainDelete(id: $id) }`,
        {
          id,
        },
      );
    },
  };
}

/**
 * The real probe: GET https://<host>/.well-known/short-link-domain through
 * the webhooks' address guard (public addresses only, the connection pinned
 * to the address checked, no redirects followed), reading at most 1 KB.
 */
export function httpsDomainProbe(
  policy: AddressPolicy = {},
  timeoutMs = 8_000,
): DomainProbe {
  return async (host, token) => {
    let target: Awaited<ReturnType<typeof resolveTarget>>;
    try {
      target = await resolveTarget(`https://${host}${shortDomainProbePath}`, {
        ...policy,
        timeoutMs: Math.min(timeoutMs, 5_000),
      });
    } catch {
      return {
        ok: false,
        reason:
          "It doesn't lead anywhere yet. DNS records can take a few minutes, sometimes hours, to reach everyone.",
      };
    }
    const [pinned] = target.addresses;
    if (!pinned)
      return {
        ok: false,
        reason: "It doesn't lead anywhere yet: no DNS record answers for it.",
      };
    const lookup = ((_hostname, options, callback) => {
      if (options.all) callback(null, [pinned]);
      else callback(null, pinned.address, pinned.family);
    }) as LookupFunction;
    return new Promise((resolve) => {
      const done = (answer: { ok: true } | { ok: false; reason: string }) => {
        clearTimeout(timer);
        resolve(answer);
      };
      const request = httpsRequest(
        target.url,
        {
          method: "GET",
          lookup,
          agent: false,
          headers: { accept: "text/plain" },
        },
        (response) => {
          let body = "";
          response.setEncoding("utf8");
          response.on("data", (chunk: string) => {
            body += chunk;
            if (body.length > 1024) response.destroy();
          });
          response.on("close", () => {
            if (response.statusCode === 200 && body.trim() === token)
              done({ ok: true });
            else
              done({
                ok: false,
                reason:
                  "It answers, but not as this site yet. Check the record points at this site and that the host has the domain on the web service.",
              });
          });
        },
      );
      const timer = setTimeout(
        () => request.destroy(new Error("timeout")),
        timeoutMs,
      );
      request.on("error", (error) => {
        const code =
          error instanceof Error && "code" in error ? String(error.code) : "";
        done({
          ok: false,
          reason:
            code.startsWith("ERR_TLS") || code.includes("CERT")
              ? "It reaches a server, but its HTTPS certificate isn't ready yet. Hosts issue one within minutes of the record being found."
              : "It doesn't answer over HTTPS yet. DNS records can take a few minutes, sometimes hours, to reach everyone.",
        });
      });
      request.end();
    });
  };
}

/** The adapters from the server's settings: Railway's API when set, else by hand. */
export function shortDomainAdaptersFromEnv(env: {
  APP_ORIGIN: string;
  RAILWAY_API_TOKEN?: string;
  RAILWAY_WEB_SERVICE_ID?: string;
  RAILWAY_PROJECT_ID?: string;
  RAILWAY_ENVIRONMENT_ID?: string;
}): ShortDomainAdapters {
  const siteHost = new URL(env.APP_ORIGIN).hostname;
  const host =
    env.RAILWAY_API_TOKEN &&
    env.RAILWAY_WEB_SERVICE_ID &&
    env.RAILWAY_PROJECT_ID &&
    env.RAILWAY_ENVIRONMENT_ID
      ? railwayDomainHost({
          token: env.RAILWAY_API_TOKEN,
          serviceId: env.RAILWAY_WEB_SERVICE_ID,
          projectId: env.RAILWAY_PROJECT_ID,
          environmentId: env.RAILWAY_ENVIRONMENT_ID,
        })
      : manualDomainHost(siteHost);
  return { host, probe: httpsDomainProbe() };
}

/* The setting ---------------------------------------------------------- */

/** How long the request router keeps the setting before reading it again. */
const cacheMs = 10_000;

const recordsOf = (value: unknown): DnsRecord[] =>
  Array.isArray(value) ? (value as DnsRecord[]) : [];

const shapeOf = (row: Row): ShortDomain => ({
  host: row.host,
  state: row.state,
  records: recordsOf(row.records),
  reason: row.reason,
  checkedAt: row.checkedAt?.toISOString() ?? null,
  liveAt: row.liveAt?.toISOString() ?? null,
  createdAt: row.createdAt.toISOString(),
});

export function createShortDomain(
  db: Database,
  {
    origin,
    secret,
    adapters,
    reserved = [],
  }: {
    origin: string;
    secret: string;
    adapters: ShortDomainAdapters;
    /** Other hosts this app answers on (the MCP host): never a short domain. */
    reserved?: string[];
  },
) {
  const siteHost = new URL(origin).hostname.toLowerCase();
  const apex = siteHost.replace(/^www\./, "");
  // The site's own addresses, its apex or www twin, the usual API and MCP
  // hosts and any given: the router would take them over, and removing
  // the short domain could remove them at the host.
  const ownHosts = [
    siteHost,
    apex,
    `www.${apex}`,
    `api.${apex}`,
    `mcp.${apex}`,
    ...reserved,
  ];
  let cache: { at: number; row: Promise<Row | null> } | null = null;

  const read = async () => (await db.select().from(table).limit(1))[0] ?? null;
  /** The setting, read at most every ten seconds; none when the read fails. */
  function cached() {
    if (!cache || Date.now() - cache.at > cacheMs)
      cache = { at: Date.now(), row: read().catch(() => null) };
    return cache.row;
  }
  const forget = () => {
    cache = null;
  };
  const hostError = (error: unknown) =>
    error instanceof DomainHostError
      ? new HTTPException(502, { message: error.message })
      : error;

  async function status(): Promise<ShortDomainStatus> {
    const row = await read();
    return {
      domain: row ? shapeOf(row) : null,
      host: adapters.host.kind,
      siteHost,
    };
  }

  /** Reads the records again and asks the domain whether it's this site. */
  async function check(now = new Date()): Promise<ShortDomainStatus> {
    const row = await read();
    if (!row)
      throw new HTTPException(404, { message: "No short domain is set" });
    let records = recordsOf(row.records);
    let hostProblem: string | null = null;
    try {
      records = await adapters.host.records(row.host, row.providerRef);
    } catch (error) {
      hostProblem =
        error instanceof DomainHostError
          ? error.message
          : "The host didn't answer.";
    }
    const reached = await adapters.probe(
      row.host,
      probeToken(secret, row.host),
    );
    const live = reached.ok;
    await db
      .update(table)
      .set({
        state: live ? "live" : "waiting",
        records,
        reason: live ? null : (hostProblem ?? reached.reason),
        checkedAt: now,
        liveAt: live ? (row.liveAt ?? now) : null,
      })
      .where(eq(table.host, row.host));
    forget();
    return status();
  }

  return {
    siteHost,
    kind: adapters.host.kind,
    /** What the probe path answers on a host. */
    token: (host: string) => probeToken(secret, host),
    /** The live short domain links use; null for /go/ on the site. */
    async live(): Promise<string | null> {
      const row = await cached();
      return row?.state === "live" ? row.host : null;
    },
    status,
    check,
    /**
     * Sets the short domain (replacing any other): added at the host, saved
     * as waiting, then checked once straight away.
     */
    async set(host: string, by: string | null): Promise<ShortDomainStatus> {
      if (ownHosts.some((own) => sameHost(host, own)))
        throw new HTTPException(422, {
          message: `That's one of this site's own addresses. Use a host of its own, like go.${apex}.`,
        });
      const current = await read();
      if (current && sameHost(current.host, host)) return check();
      let added: Awaited<ReturnType<DomainHost["add"]>>;
      try {
        added = await adapters.host.add(host);
      } catch (error) {
        throw hostError(error);
      }
      if (current)
        await adapters.host
          .remove(current.host, current.providerRef)
          .catch(() => undefined);
      await db.transaction(async (tx) => {
        await tx.delete(table);
        await tx.insert(table).values({
          host,
          state: "waiting",
          records: added.records,
          providerRef: added.ref,
          createdBy: by,
        });
      });
      forget();
      return check();
    },
    /**
     * Stops using the short domain: links and codes go back to /go/ on the
     * site. Codes already printed with it stop working once its DNS goes.
     */
    async remove(): Promise<ShortDomainStatus> {
      const row = await read();
      if (row) {
        // Stopped here even when the host refuses (a revoked token, a domain
        // already deleted there): the domain may then need removing at the
        // host by hand, but Admin → Links is never stuck with it.
        await adapters.host
          .remove(row.host, row.providerRef)
          .catch(() => undefined);
        await db.delete(table);
      }
      forget();
      return status();
    },
    /** Whether a key is a short link's, an affiliate's or nobody's. */
    async keyKind(key: string): Promise<"link" | "affiliate" | null> {
      // An affiliate's link kept with the short links (part C2) is the
      // affiliate's: it answers at /r/.
      const result = await db.execute<{ kind: "link" | "affiliate" }>(sql`
        select 'link' as kind from short_links l
          where l.key = ${key} and not ${affiliateRow}
        union all
        select 'affiliate' from affiliate_links
          where key = ${key} and deleted_at is null
        union all
        select 'affiliate' from affiliates where code = ${key}
        limit 1`);
      return result.rows[0]?.kind ?? null;
    },
  };
}
export type ShortDomainService = ReturnType<typeof createShortDomain>;

/* The request router --------------------------------------------------- */

const missingPage = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Link not found</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,-apple-system,sans-serif;color:#141b33;background:#fff}main{padding:24px;text-align:center;max-width:32rem}h1{font-size:1.5rem;margin:0 0 .5rem}</style></head><body><main><h1>This link doesn't go anywhere</h1><p>Check the address and try again.</p></main></body></html>`;

/** A key's path on the short domain: /<key>, or /go/<key> and /r/<key> as on the site. */
const keyPath = /^\/(?:(go|r)\/)?([^/]{1,200})\/?$/;

/**
 * Before every route: on the short domain, the probe path answers with its
 * token, `/` goes to the site's home page and `/<key>` to `/go/<key>` (or
 * `/r/<key>` for an affiliate's) on the site, with the query kept (a QR
 * code's `?qr`). Anything else there is a 404. Other hosts go on as before.
 * Every answer is marked for Caddy (`X-Render: on`), never kept, and keeps
 * the visitor's referrer for the next hop.
 */
export function shortDomainRouter(
  domain: Pick<ShortDomainService, "live" | "token" | "keyKind">,
  origin: string,
): MiddlewareHandler<AppEnv> {
  const site = new URL(origin);
  const own = site.hostname.toLowerCase().replace(/^www\./, "");
  const headers = {
    "Cache-Control": "no-store",
    "X-Render": "on",
    "Referrer-Policy": "no-referrer-when-downgrade",
  };
  return async (c, next) => {
    const url = new URL(c.req.url);
    const host = url.hostname.toLowerCase();
    if (host.replace(/^www\./, "") === own) return next();
    // Any other host may be a short domain being checked: the token proves
    // it reaches this site, and gives nothing away.
    if (url.pathname === shortDomainProbePath)
      return c.text(domain.token(host), 200, headers);
    // Only once it's live: a domain still waiting (or a mistyped one) takes
    // nothing over, and the probe above needs no setting.
    const short = await domain.live();
    if (!short || !sameHost(short, host)) return next();
    const method = c.req.method;
    if (method !== "GET" && method !== "HEAD")
      return c.html(missingPage, 404, headers);
    const to = (path: string) =>
      c.body(null, 302, {
        ...headers,
        Location: `${site.origin}${path}${url.search}`,
      });
    if (url.pathname === "/") return to("/");
    const match = keyPath.exec(url.pathname);
    if (!match) return c.html(missingPage, 404, headers);
    let key = match[2] ?? "";
    try {
      key = decodeURIComponent(key);
    } catch {
      return c.html(missingPage, 404, headers);
    }
    key = key.toLowerCase();
    const kind = await domain.keyKind(key).catch(() => null);
    if (!kind) return c.html(missingPage, 404, headers);
    const prefix = kind === "affiliate" ? "/r/" : "/go/";
    return to(`${prefix}${encodeURIComponent(key)}`);
  };
}
